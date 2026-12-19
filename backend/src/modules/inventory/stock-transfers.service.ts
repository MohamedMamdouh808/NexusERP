import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AUDIT_ACTIONS,
  ERROR_CODES,
  type CreateStockTransferInput,
  type ListStockTransfersInput,
  type StockTransferDto,
  type StockTransferStatus,
  type TransferVersionActionInput,
} from '@nexuserp/shared';

import { AppException } from '../../common/errors/all-exceptions.filter';
import { PrismaService } from '../../platform/prisma/prisma.service';
import {
  TransactionService,
  type TransactionClient,
} from '../../platform/transaction/transaction.service';
import { AuditService } from '../audit/audit.service';
import { OrganizationLockService } from '../organizations/organization-lock.service';

async function allocateTransferNumber(
  tx: TransactionClient,
  organizationId: string,
): Promise<string> {
  const rows = await tx.$queryRaw<{ currentValue: number }[]>(Prisma.sql`
    INSERT INTO "document_sequences" ("id", "organizationId", "name", "currentValue")
    VALUES (gen_random_uuid(), ${organizationId}::uuid, 'stock_transfer', 1)
    ON CONFLICT ("organizationId", "name")
    DO UPDATE SET "currentValue" = "document_sequences"."currentValue" + 1
    RETURNING "currentValue"
  `);
  const val = rows[0]?.currentValue ?? 1;
  return `TR-${String(val).padStart(6, '0')}`;
}

@Injectable()
export class StockTransfersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transaction: TransactionService,
    private readonly audit: AuditService,
    private readonly organizationLock: OrganizationLockService,
  ) {}

  async list(
    organizationId: string,
    query: ListStockTransfersInput,
  ): Promise<{ items: StockTransferDto[]; total: number; page: number; pageSize: number }> {
    const search = query.search?.trim();
    const where: Prisma.StockTransferWhereInput = {
      organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(search
        ? {
            OR: [
              { number: { contains: search, mode: 'insensitive' } },
              { sourceWarehouse: { name: { contains: search, mode: 'insensitive' } } },
              { destinationWarehouse: { name: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.stockTransfer.findMany({
        where,
        include: {
          sourceWarehouse: { select: { name: true } },
          destinationWarehouse: { select: { name: true } },
          lines: { include: { product: { select: { sku: true, name: true } } } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.stockTransfer.count({ where }),
    ]);

    return {
      items: rows.map((row) => this.toDto(row)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async getById(organizationId: string, id: string): Promise<StockTransferDto> {
    const row = await this.prisma.stockTransfer.findFirst({
      where: { organizationId, id },
      include: {
        sourceWarehouse: { select: { name: true } },
        destinationWarehouse: { select: { name: true } },
        lines: { include: { product: { select: { sku: true, name: true } } } },
      },
    });
    if (!row) throw new NotFoundException('Stock transfer not found.');
    return this.toDto(row);
  }

  async create(
    organizationId: string,
    userId: string,
    input: CreateStockTransferInput,
  ): Promise<StockTransferDto> {
    const seen = new Set<string>();
    for (const line of input.lines) {
      if (seen.has(line.productId)) {
        throw new AppException(
          ERROR_CODES.DUPLICATE_RECORD,
          [{ field: 'lines', code: 'DUPLICATE', message: 'A product appears at most once per transfer.' }],
          'A product appears at most once per transfer.',
        );
      }
      seen.add(line.productId);
    }

    return this.transaction.runInTransaction(async (tx) => {
      await this.organizationLock.lockOrganization(tx, organizationId);
      await this.organizationLock.assertModuleEnabled(tx, organizationId, 'inventory');

      const [src, dst, products] = await Promise.all([
        tx.warehouse.findFirst({
          where: { organizationId, id: input.sourceWarehouseId, isActive: true },
          select: { id: true, name: true },
        }),
        tx.warehouse.findFirst({
          where: { organizationId, id: input.destinationWarehouseId, isActive: true },
          select: { id: true, name: true },
        }),
        tx.product.findMany({
          where: { organizationId, id: { in: input.lines.map((l) => l.productId) } },
          select: { id: true },
        }),
      ]);

      if (!src) throw new NotFoundException('Active source warehouse not found.');
      if (!dst) throw new NotFoundException('Active destination warehouse not found.');
      if (products.length !== input.lines.length) {
        throw new NotFoundException('One or more products were not found in this organization.');
      }

      const number = await allocateTransferNumber(tx, organizationId);
      const created = await tx.stockTransfer.create({
        data: {
          organizationId,
          number,
          sourceWarehouseId: src.id,
          destinationWarehouseId: dst.id,
          status: 'DRAFT',
          notes: input.notes ?? '',
          version: 1,
          createdById: userId,
          lines: {
            create: input.lines.map((l) => ({
              organizationId,
              productId: l.productId,
              quantity: new Prisma.Decimal(l.quantity),
            })),
          },
        },
        include: {
          sourceWarehouse: { select: { name: true } },
          destinationWarehouse: { select: { name: true } },
          lines: { include: { product: { select: { sku: true, name: true } } } },
        },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.transfersCreated,
        recordType: 'stock_transfer',
        recordId: created.id,
        after: {
          number: created.number,
          sourceWarehouse: src.name,
          destinationWarehouse: dst.name,
          lines: created.lines.length,
        },
      });

      return this.toDto(created);
    });
  }

  /**
   * Dispatches a DRAFT transfer: locks source stock balances in ascending
   * productId order, enforces available >= quantity, deducts source on_hand,
   * writes immutable TRANSFER_OUT movements, and marks transfer IN_TRANSIT.
   */
  async dispatch(
    organizationId: string,
    userId: string,
    id: string,
    input: TransferVersionActionInput,
  ): Promise<StockTransferDto> {
    return this.transaction.runInTransaction(async (tx) => {
      const transfer = await tx.stockTransfer.findFirst({
        where: { organizationId, id },
        include: {
          lines: {
            orderBy: { productId: 'asc' },
            include: { product: { select: { sku: true, name: true } } },
          },
        },
      });
      if (!transfer) throw new NotFoundException('Stock transfer not found.');
      if (transfer.version !== input.version) {
        throw new AppException(
          ERROR_CODES.STALE_VERSION,
          [{ field: 'version', code: 'STALE_VERSION', message: 'Transfer changed. Refresh and retry.' }],
          'This stock transfer has been modified. Refresh and try again.',
        );
      }
      if (transfer.status !== 'DRAFT') {
        throw new AppException(
          ERROR_CODES.INVALID_STATE_TRANSITION,
          [{ field: 'status', code: 'INVALID_STATE', message: 'Only draft transfers can be dispatched.' }],
          'Only draft transfers can be dispatched.',
        );
      }

      for (const line of transfer.lines) {
        const updatedRows = await tx.$queryRaw<{ on_hand: string }[]>(Prisma.sql`
          UPDATE "stock_balances"
          SET "on_hand" = "on_hand" - ${line.quantity.toFixed(3)}::numeric(14,3),
              "version" = "version" + 1,
              "updated_at" = CURRENT_TIMESTAMP
          WHERE "organization_id" = ${organizationId}::uuid
            AND "warehouse_id" = ${transfer.sourceWarehouseId}::uuid
            AND "product_id" = ${line.productId}::uuid
            AND ("on_hand" - "reserved") >= ${line.quantity.toFixed(3)}::numeric(14,3)
          RETURNING "on_hand"::text AS "on_hand"
        `);

        if (updatedRows.length === 0) {
          throw new AppException(
            ERROR_CODES.INSUFFICIENT_STOCK,
            [
              {
                field: 'lines',
                code: 'INSUFFICIENT_STOCK',
                message: `Insufficient available stock for ${line.product.sku} in source warehouse.`,
              },
            ],
            `Insufficient available stock for ${line.product.sku} (${line.product.name}).`,
          );
        }

        await tx.stockMovement.create({
          data: {
            organizationId,
            warehouseId: transfer.sourceWarehouseId,
            productId: line.productId,
            type: 'TRANSFER_OUT',
            quantityDelta: line.quantity.neg(),
            note: `Dispatched transfer ${transfer.number}`,
            sourceType: 'TRANSFER',
            sourceId: transfer.id,
            sourceNumber: transfer.number,
            userId,
          },
        });
      }

      const updated = await tx.stockTransfer.update({
        where: { id: transfer.id },
        data: {
          status: 'IN_TRANSIT',
          dispatchedAt: new Date(),
          dispatchedById: userId,
          version: { increment: 1 },
        },
        include: {
          sourceWarehouse: { select: { name: true } },
          destinationWarehouse: { select: { name: true } },
          lines: { include: { product: { select: { sku: true, name: true } } } },
        },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.transfersDispatched,
        recordType: 'stock_transfer',
        recordId: updated.id,
        after: { number: updated.number, status: updated.status },
      });

      return this.toDto(updated);
    });
  }

  /**
   * Receives an IN_TRANSIT transfer into the destination warehouse, upserting
   * destination balances in ascending productId order and writing TRANSFER_IN movements.
   */
  async receive(
    organizationId: string,
    userId: string,
    id: string,
    input: TransferVersionActionInput,
  ): Promise<StockTransferDto> {
    return this.transaction.runInTransaction(async (tx) => {
      const transfer = await tx.stockTransfer.findFirst({
        where: { organizationId, id },
        include: { lines: { orderBy: { productId: 'asc' } } },
      });
      if (!transfer) throw new NotFoundException('Stock transfer not found.');
      if (transfer.version !== input.version) {
        throw new AppException(
          ERROR_CODES.STALE_VERSION,
          [{ field: 'version', code: 'STALE_VERSION', message: 'Transfer changed. Refresh and retry.' }],
          'This stock transfer has been modified. Refresh and try again.',
        );
      }
      if (transfer.status !== 'IN_TRANSIT') {
        throw new AppException(
          ERROR_CODES.INVALID_STATE_TRANSITION,
          [{ field: 'status', code: 'INVALID_STATE', message: 'Only in-transit transfers can be received.' }],
          'Only in-transit transfers can be received.',
        );
      }

      for (const line of transfer.lines) {
        await tx.$executeRaw(Prisma.sql`
          INSERT INTO "stock_balances" ("organization_id", "warehouse_id", "product_id", "on_hand", "reserved", "version", "created_at", "updated_at")
          VALUES (${organizationId}::uuid, ${transfer.destinationWarehouseId}::uuid, ${line.productId}::uuid, ${line.quantity.toFixed(3)}::numeric(14,3), 0, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
          ON CONFLICT ("organization_id", "warehouse_id", "product_id")
          DO UPDATE SET
            "on_hand" = "stock_balances"."on_hand" + ${line.quantity.toFixed(3)}::numeric(14,3),
            "version" = "stock_balances"."version" + 1,
            "updated_at" = CURRENT_TIMESTAMP
        `);

        await tx.stockMovement.create({
          data: {
            organizationId,
            warehouseId: transfer.destinationWarehouseId,
            productId: line.productId,
            type: 'TRANSFER_IN',
            quantityDelta: line.quantity,
            note: `Received transfer ${transfer.number}`,
            sourceType: 'TRANSFER',
            sourceId: transfer.id,
            sourceNumber: transfer.number,
            userId,
          },
        });
      }

      const updated = await tx.stockTransfer.update({
        where: { id: transfer.id },
        data: {
          status: 'RECEIVED',
          receivedAt: new Date(),
          receivedById: userId,
          version: { increment: 1 },
        },
        include: {
          sourceWarehouse: { select: { name: true } },
          destinationWarehouse: { select: { name: true } },
          lines: { include: { product: { select: { sku: true, name: true } } } },
        },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.transfersReceived,
        recordType: 'stock_transfer',
        recordId: updated.id,
        after: { number: updated.number, status: updated.status },
      });

      return this.toDto(updated);
    });
  }

  async cancel(
    organizationId: string,
    userId: string,
    id: string,
    input: TransferVersionActionInput,
  ): Promise<StockTransferDto> {
    return this.transaction.runInTransaction(async (tx) => {
      const transfer = await tx.stockTransfer.findFirst({ where: { organizationId, id } });
      if (!transfer) throw new NotFoundException('Stock transfer not found.');
      if (transfer.version !== input.version) {
        throw new AppException(
          ERROR_CODES.STALE_VERSION,
          [{ field: 'version', code: 'STALE_VERSION', message: 'Transfer changed. Refresh and retry.' }],
          'This stock transfer has been modified. Refresh and try again.',
        );
      }
      if (transfer.status !== 'DRAFT') {
        throw new AppException(
          ERROR_CODES.INVALID_STATE_TRANSITION,
          [{ field: 'status', code: 'INVALID_STATE', message: 'Only draft transfers can be cancelled.' }],
          'Only draft transfers can be cancelled.',
        );
      }

      const updated = await tx.stockTransfer.update({
        where: { id: transfer.id },
        data: { status: 'CANCELLED', version: { increment: 1 } },
        include: {
          sourceWarehouse: { select: { name: true } },
          destinationWarehouse: { select: { name: true } },
          lines: { include: { product: { select: { sku: true, name: true } } } },
        },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.transfersCancelled,
        recordType: 'stock_transfer',
        recordId: updated.id,
        after: { number: updated.number, status: updated.status },
      });

      return this.toDto(updated);
    });
  }

  /**
   * Restocks returned items into a warehouse inside the caller's transaction
   * (used by SalesReturn receipt — Constitution Principle VI).
   */
  async postReturnReceipt(
    tx: TransactionClient,
    params: {
      readonly organizationId: string;
      readonly userId: string;
      readonly warehouseId: string;
      readonly returnId: string;
      readonly returnNumber: string;
      readonly lines: readonly { productId: string; quantity: Prisma.Decimal }[];
    },
  ): Promise<void> {
    const sorted = [...params.lines].sort((a, b) => a.productId.localeCompare(b.productId));
    for (const line of sorted) {
      await tx.$executeRaw(Prisma.sql`
        INSERT INTO "stock_balances" ("organization_id", "warehouse_id", "product_id", "on_hand", "reserved", "version", "created_at", "updated_at")
        VALUES (${params.organizationId}::uuid, ${params.warehouseId}::uuid, ${line.productId}::uuid, ${line.quantity.toFixed(3)}::numeric(14,3), 0, 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
        ON CONFLICT ("organization_id", "warehouse_id", "product_id")
        DO UPDATE SET
          "on_hand" = "stock_balances"."on_hand" + ${line.quantity.toFixed(3)}::numeric(14,3),
          "version" = "stock_balances"."version" + 1,
          "updated_at" = CURRENT_TIMESTAMP
      `);

      await tx.stockMovement.create({
        data: {
          organizationId: params.organizationId,
          warehouseId: params.warehouseId,
          productId: line.productId,
          type: 'RETURN_IN',
          quantityDelta: line.quantity,
          note: `Customer return ${params.returnNumber}`,
          sourceType: 'RETURN',
          sourceId: params.returnId,
          sourceNumber: params.returnNumber,
          userId: params.userId,
        },
      });
    }
  }

  private toDto(row: {
    id: string;
    number: string;
    sourceWarehouseId: string;
    sourceWarehouse: { name: string };
    destinationWarehouseId: string;
    destinationWarehouse: { name: string };
    status: string;
    notes: string;
    dispatchedAt: Date | null;
    receivedAt: Date | null;
    version: number;
    createdAt: Date;
    lines: Array<{
      id: string;
      productId: string;
      quantity: Prisma.Decimal;
      product: { sku: string; name: string };
    }>;
  }): StockTransferDto {
    return {
      id: row.id,
      number: row.number,
      sourceWarehouseId: row.sourceWarehouseId,
      sourceWarehouseName: row.sourceWarehouse.name,
      destinationWarehouseId: row.destinationWarehouseId,
      destinationWarehouseName: row.destinationWarehouse.name,
      status: row.status as StockTransferStatus,
      notes: row.notes,
      dispatchedAt: row.dispatchedAt ? row.dispatchedAt.toISOString() : null,
      receivedAt: row.receivedAt ? row.receivedAt.toISOString() : null,
      version: row.version,
      createdAt: row.createdAt.toISOString(),
      lines: row.lines.map((l) => ({
        id: l.id,
        productId: l.productId,
        productSku: l.product.sku,
        productName: l.product.name,
        quantity: l.quantity.toFixed(3),
      })),
    };
  }
}
