import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AUDIT_ACTIONS,
  ERROR_CODES,
  type BomDto,
  type CreateBomInput,
  type CreateWorkOrderInput,
  type WorkOrderDto,
  type WorkOrderStatus,
  type WorkOrderVersionInput,
} from '@nexuserp/shared';

import { AppException } from '../../common/errors/all-exceptions.filter';
import { PrismaService } from '../../platform/prisma/prisma.service';
import {
  TransactionService,
  type TransactionClient,
} from '../../platform/transaction/transaction.service';
import { AuditService } from '../audit/audit.service';

async function allocateWoNumber(tx: TransactionClient, organizationId: string): Promise<string> {
  const rows = await tx.$queryRaw<{ currentValue: number }[]>(Prisma.sql`
    INSERT INTO "document_sequences" ("id", "organizationId", "name", "currentValue")
    VALUES (gen_random_uuid(), ${organizationId}::uuid, 'work_order', 1)
    ON CONFLICT ("organizationId", "name")
    DO UPDATE SET "currentValue" = "document_sequences"."currentValue" + 1
    RETURNING "currentValue"
  `);
  const val = rows[0]?.currentValue ?? 1;
  return `WO-${String(val).padStart(6, '0')}`;
}

@Injectable()
export class ManufacturingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transaction: TransactionService,
    private readonly audit: AuditService,
  ) {}

  async listBoms(organizationId: string): Promise<BomDto[]> {
    const rows = await this.prisma.billOfMaterial.findMany({
      where: { organizationId },
      orderBy: { name: 'asc' },
      include: {
        finishedProduct: { select: { sku: true, name: true } },
        components: {
          orderBy: { createdAt: 'asc' },
          include: { componentProduct: { select: { sku: true, name: true } } },
        },
      },
    });
    return rows.map((r) => this.toBomDto(r));
  }

  async createBom(organizationId: string, input: CreateBomInput): Promise<BomDto> {
    const name = input.name.trim();
    return this.transaction.runInTransaction(async (tx) => {
      const dup = await tx.billOfMaterial.findFirst({
        where: { organizationId, name: { equals: name, mode: 'insensitive' } },
        select: { id: true },
      });
      if (dup) {
        throw new AppException(
          ERROR_CODES.DUPLICATE_RECORD,
          [{ field: 'name', code: 'DUPLICATE', message: `BOM "${name}" already exists.` }],
          `A bill of materials named "${name}" already exists.`,
        );
      }

      const productIds = [
        ...new Set([input.finishedProductId, ...input.components.map((c) => c.componentProductId)]),
      ];
      const count = await tx.product.count({ where: { organizationId, id: { in: productIds } } });
      if (count !== productIds.length) {
        throw new NotFoundException('One or more products were not found in this organization.');
      }

      const uniqueCompIds = new Set(input.components.map((c) => c.componentProductId));
      if (uniqueCompIds.size !== input.components.length) {
        throw new AppException(
          ERROR_CODES.VALIDATION_ERROR,
          [{ field: 'components', code: 'DUPLICATE_COMPONENT', message: 'Each component product may appear only once.' }],
          'Duplicate component product in BOM.',
        );
      }

      const created = await tx.billOfMaterial.create({
        data: {
          organizationId,
          name,
          finishedProductId: input.finishedProductId,
          yieldQuantity: new Prisma.Decimal(input.yieldQuantity),
          notes: input.notes.trim(),
          components: {
            create: input.components.map((c) => ({
              organizationId,
              componentProductId: c.componentProductId,
              quantity: new Prisma.Decimal(c.quantity),
            })),
          },
        },
        include: {
          finishedProduct: { select: { sku: true, name: true } },
          components: {
            orderBy: { createdAt: 'asc' },
            include: { componentProduct: { select: { sku: true, name: true } } },
          },
        },
      });

      return this.toBomDto(created);
    });
  }

  async listWorkOrders(organizationId: string): Promise<WorkOrderDto[]> {
    const rows = await this.prisma.workOrder.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        bom: {
          select: {
            name: true,
            finishedProductId: true,
            finishedProduct: { select: { sku: true, name: true } },
          },
        },
        warehouse: { select: { name: true } },
      },
    });
    return rows.map((r) => this.toWoDto(r));
  }

  async createWorkOrder(
    organizationId: string,
    userId: string,
    input: CreateWorkOrderInput,
  ): Promise<WorkOrderDto> {
    return this.transaction.runInTransaction(async (tx) => {
      const [bom, wh] = await Promise.all([
        tx.billOfMaterial.findFirst({ where: { organizationId, id: input.bomId, isActive: true }, select: { id: true } }),
        tx.warehouse.findFirst({ where: { organizationId, id: input.warehouseId, isActive: true }, select: { id: true } }),
      ]);
      if (!bom) throw new NotFoundException('BOM not found.');
      if (!wh) throw new NotFoundException('Warehouse not found or inactive.');

      const number = await allocateWoNumber(tx, organizationId);
      const created = await tx.workOrder.create({
        data: {
          organizationId,
          number,
          bomId: bom.id,
          warehouseId: wh.id,
          targetQuantity: new Prisma.Decimal(input.targetQuantity),
          status: 'DRAFT',
          notes: input.notes.trim(),
          createdById: userId,
          version: 1,
        },
        include: {
          bom: {
            select: {
              name: true,
              finishedProductId: true,
              finishedProduct: { select: { sku: true, name: true } },
            },
          },
          warehouse: { select: { name: true } },
        },
      });
      return this.toWoDto(created);
    });
  }

  /**
   * Completes a Work Order atomically:
   *  - Locks component balances in ascending productId order
   *  - Verifies available >= required raw quantity (component.qty * target / yield)
   *  - Deducts components via immutable SHIPMENT movements (sourceType: WORK_ORDER)
   *  - Adds finished product stock via immutable RECEIPT movement (sourceType: WORK_ORDER)
   */
  async completeWorkOrder(
    organizationId: string,
    userId: string,
    id: string,
    input: WorkOrderVersionInput,
  ): Promise<WorkOrderDto> {
    return this.transaction.runInTransaction(async (tx) => {
      const wo = await tx.workOrder.findFirst({
        where: { organizationId, id },
        include: {
          bom: {
            include: {
              finishedProduct: { select: { sku: true, name: true } },
              components: {
                include: { componentProduct: { select: { sku: true, name: true } } },
              },
            },
          },
          warehouse: { select: { name: true } },
        },
      });
      if (!wo) throw new NotFoundException('Work order not found.');
      if (wo.version !== input.version) {
        throw new AppException(
          ERROR_CODES.STALE_VERSION,
          [{ field: 'version', code: 'STALE_VERSION', message: 'Work order was modified.' }],
          'This work order has changed. Refresh and try again.',
        );
      }
      if (wo.status !== 'DRAFT') {
        throw new AppException(
          ERROR_CODES.INVALID_STATE_TRANSITION,
          [{ field: 'status', code: 'INVALID_STATUS', message: 'Only draft work orders can be completed.' }],
          'Only draft work orders can be completed.',
        );
      }

      const ratio = wo.targetQuantity.div(wo.bom.yieldQuantity);
      const sortedComponents = [...wo.bom.components].sort((a, b) =>
        a.componentProductId.localeCompare(b.componentProductId),
      );

      for (const comp of sortedComponents) {
        const required = comp.quantity.mul(ratio).toDecimalPlaces(3, Prisma.Decimal.ROUND_HALF_UP);
        const locked = await tx.$queryRaw<Array<{ on_hand: Prisma.Decimal; reserved: Prisma.Decimal }>>(Prisma.sql`
          SELECT "on_hand", "reserved"
          FROM "stock_balances"
          WHERE "organization_id" = ${organizationId}::uuid
            AND "warehouse_id" = ${wo.warehouseId}::uuid
            AND "product_id" = ${comp.componentProductId}::uuid
          FOR UPDATE
        `);
        const onHand = locked[0] ? new Prisma.Decimal(locked[0].on_hand) : new Prisma.Decimal(0);
        const reserved = locked[0] ? new Prisma.Decimal(locked[0].reserved) : new Prisma.Decimal(0);
        const available = onHand.sub(reserved);
        if (!locked[0] || available.lt(required)) {
          throw new AppException(
            ERROR_CODES.INSUFFICIENT_STOCK,
            [
              {
                field: 'components',
                code: 'INSUFFICIENT_COMPONENT',
                message: `${comp.componentProduct.sku}: available ${available.toFixed(3)}, needed ${required.toFixed(3)}.`,
              },
            ],
            `Insufficient stock for component ${comp.componentProduct.name}.`,
          );
        }

        await tx.$executeRaw(Prisma.sql`
          UPDATE "stock_balances"
          SET "on_hand" = "on_hand" - ${required},
              "version" = "version" + 1,
              "updated_at" = CURRENT_TIMESTAMP
          WHERE "organization_id" = ${organizationId}::uuid
            AND "warehouse_id" = ${wo.warehouseId}::uuid
            AND "product_id" = ${comp.componentProductId}::uuid
        `);

        await tx.stockMovement.create({
          data: {
            organizationId,
            warehouseId: wo.warehouseId,
            productId: comp.componentProductId,
            type: 'SHIPMENT',
            quantityDelta: required.neg(),
            note: `Consumed by work order ${wo.number}`,
            sourceType: 'WORK_ORDER',
            sourceId: wo.id,
            sourceNumber: wo.number,
            userId,
          },
        });
      }

      // Upsert finished product stock balance & write RECEIPT movement
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "stock_balances" ("organization_id", "warehouse_id", "product_id", "on_hand", "reserved", "version", "created_at", "updated_at")
        VALUES (${organizationId}::uuid, ${wo.warehouseId}::uuid, ${wo.bom.finishedProductId}::uuid, ${wo.targetQuantity}, 0, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        ON CONFLICT ("organization_id", "warehouse_id", "product_id")
        DO UPDATE SET
          "on_hand" = "stock_balances"."on_hand" + ${wo.targetQuantity},
          "version" = "stock_balances"."version" + 1,
          "updated_at" = CURRENT_TIMESTAMP
      `);

      await tx.stockMovement.create({
        data: {
          organizationId,
          warehouseId: wo.warehouseId,
          productId: wo.bom.finishedProductId,
          type: 'RECEIPT',
          quantityDelta: wo.targetQuantity,
          note: `Produced by work order ${wo.number}`,
          sourceType: 'WORK_ORDER',
          sourceId: wo.id,
          sourceNumber: wo.number,
          userId,
        },
      });

      const updated = await tx.workOrder.update({
        where: { id: wo.id },
        data: { status: 'COMPLETED', completedAt: new Date(), version: { increment: 1 } },
        include: {
          bom: {
            select: {
              name: true,
              finishedProductId: true,
              finishedProduct: { select: { sku: true, name: true } },
            },
          },
          warehouse: { select: { name: true } },
        },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.workOrderCompleted,
        recordType: 'work_order',
        recordId: updated.id,
        after: { number: updated.number, produced: updated.targetQuantity.toFixed(3), bom: wo.bom.name },
      });

      return this.toWoDto(updated);
    });
  }

  private toBomDto(row: {
    id: string;
    name: string;
    finishedProductId: string;
    finishedProduct: { sku: string; name: string };
    yieldQuantity: Prisma.Decimal;
    notes: string;
    isActive: boolean;
    createdAt: Date;
    components: Array<{
      id: string;
      componentProductId: string;
      componentProduct: { sku: string; name: string };
      quantity: Prisma.Decimal;
    }>;
  }): BomDto {
    return {
      id: row.id,
      name: row.name,
      finishedProductId: row.finishedProductId,
      finishedSku: row.finishedProduct.sku,
      finishedName: row.finishedProduct.name,
      yieldQuantity: row.yieldQuantity.toFixed(3).replace(/\.?0+$/, '') || '1',
      notes: row.notes,
      isActive: row.isActive,
      createdAt: row.createdAt.toISOString(),
      components: row.components.map((c) => ({
        id: c.id,
        componentProductId: c.componentProductId,
        componentSku: c.componentProduct.sku,
        componentName: c.componentProduct.name,
        quantity: c.quantity.toFixed(3).replace(/\.?0+$/, '') || '0',
      })),
    };
  }

  private toWoDto(row: {
    id: string;
    number: string;
    bomId: string;
    bom: {
      name: string;
      finishedProductId: string;
      finishedProduct: { sku: string; name: string };
    };
    warehouseId: string;
    warehouse: { name: string };
    targetQuantity: Prisma.Decimal;
    status: string;
    notes: string;
    version: number;
    completedAt: Date | null;
    createdAt: Date;
  }): WorkOrderDto {
    return {
      id: row.id,
      number: row.number,
      bomId: row.bomId,
      bomName: row.bom.name,
      finishedProductId: row.bom.finishedProductId,
      finishedSku: row.bom.finishedProduct.sku,
      finishedName: row.bom.finishedProduct.name,
      warehouseId: row.warehouseId,
      warehouseName: row.warehouse.name,
      targetQuantity: row.targetQuantity.toFixed(3).replace(/\.?0+$/, '') || '0',
      status: row.status as WorkOrderStatus,
      notes: row.notes,
      version: row.version,
      completedAt: row.completedAt ? row.completedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
