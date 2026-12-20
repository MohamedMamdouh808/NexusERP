import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AUDIT_ACTIONS,
  ERROR_CODES,
  type ConsumeLotInput,
  type CreateLotInput,
  type InventoryLotDto,
  type LotStatus,
  type ToggleLotRecallInput,
} from '@nexuserp/shared';

import { AppException } from '../../common/errors/all-exceptions.filter';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { TransactionService } from '../../platform/transaction/transaction.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class LotsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transaction: TransactionService,
    private readonly audit: AuditService,
  ) {}

  /** FEFO ordered: earliest expiryDate first, nulls last. */
  async list(organizationId: string, filter?: 'all' | 'expiring' | 'recalled'): Promise<InventoryLotDto[]> {
    const today = new Date();
    today.setUTCHours(0, 0, 0, 0);
    const in30Days = new Date(today.getTime() + 30 * 24 * 60 * 60 * 1000);

    const where: Prisma.InventoryLotWhereInput = {
      organizationId,
      ...(filter === 'recalled'
        ? { status: 'RECALLED' }
        : filter === 'expiring'
          ? { status: 'AVAILABLE', expiryDate: { not: null, lte: in30Days } }
          : {}),
    };

    const rows = await this.prisma.inventoryLot.findMany({
      where,
      orderBy: [{ expiryDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }],
      include: {
        warehouse: { select: { name: true } },
        product: { select: { sku: true, name: true } },
      },
      take: 200,
    });
    return rows.map((r) => this.toDto(r));
  }

  async create(organizationId: string, userId: string, input: CreateLotInput): Promise<InventoryLotDto> {
    const lotNumber = input.lotNumber.trim();
    return this.transaction.runInTransaction(async (tx) => {
      const [wh, prod] = await Promise.all([
        tx.warehouse.findFirst({ where: { organizationId, id: input.warehouseId, isActive: true }, select: { id: true } }),
        tx.product.findFirst({ where: { organizationId, id: input.productId }, select: { id: true } }),
      ]);
      if (!wh) throw new NotFoundException('Warehouse not found or inactive.');
      if (!prod) throw new NotFoundException('Product not found.');

      const dup = await tx.inventoryLot.findFirst({
        where: { organizationId, warehouseId: input.warehouseId, productId: input.productId, lotNumber },
        select: { id: true },
      });
      if (dup) {
        throw new AppException(
          ERROR_CODES.DUPLICATE_RECORD,
          [{ field: 'lotNumber', code: 'DUPLICATE', message: `Lot "${lotNumber}" already exists for this product and warehouse.` }],
          `Lot "${lotNumber}" already exists.`,
        );
      }

      const expiry = input.expiryDate ? new Date(`${input.expiryDate}T00:00:00.000Z`) : null;
      const mfg = input.manufactureDate ? new Date(`${input.manufactureDate}T00:00:00.000Z`) : null;
      const today = new Date();
      today.setUTCHours(0, 0, 0, 0);
      const status: LotStatus = expiry && expiry < today ? 'EXPIRED' : 'AVAILABLE';

      const created = await tx.inventoryLot.create({
        data: {
          organizationId,
          warehouseId: input.warehouseId,
          productId: input.productId,
          lotNumber,
          quantity: new Prisma.Decimal(input.quantity),
          isSerial: input.isSerial,
          status,
          manufactureDate: mfg,
          expiryDate: expiry,
          notes: input.notes.trim(),
          version: 1,
        },
        include: {
          warehouse: { select: { name: true } },
          product: { select: { sku: true, name: true } },
        },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.lotSaved,
        recordType: 'inventory_lot',
        recordId: created.id,
        after: { lotNumber: created.lotNumber, quantity: created.quantity.toFixed(3), status: created.status },
      });

      return this.toDto(created);
    });
  }

  async consume(
    organizationId: string,
    userId: string,
    id: string,
    input: ConsumeLotInput,
  ): Promise<InventoryLotDto> {
    const qty = new Prisma.Decimal(input.quantity);
    return this.transaction.runInTransaction(async (tx) => {
      const lot = await tx.inventoryLot.findFirst({ where: { organizationId, id } });
      if (!lot) throw new NotFoundException('Lot not found.');
      if (lot.version !== input.version) {
        throw new AppException(
          ERROR_CODES.STALE_VERSION,
          [{ field: 'version', code: 'STALE_VERSION', message: 'Lot was modified by another user.' }],
          'This lot has changed. Refresh and try again.',
        );
      }
      if (lot.status === 'RECALLED') {
        throw new AppException(
          ERROR_CODES.INVALID_STATE_TRANSITION,
          [{ field: 'status', code: 'RECALLED', message: 'Cannot consume a recalled lot.' }],
          'Cannot consume stock from a recalled lot.',
        );
      }
      if (lot.quantity.lt(qty)) {
        throw new AppException(
          ERROR_CODES.INSUFFICIENT_STOCK,
          [{ field: 'quantity', code: 'INSUFFICIENT_LOT_STOCK', message: `Only ${lot.quantity.toFixed(3)} remaining in lot.` }],
          'Requested quantity exceeds remaining lot quantity.',
        );
      }

      const nextQty = lot.quantity.sub(qty);
      const nextStatus: LotStatus = nextQty.isZero() ? 'DEPLETED' : (lot.status as LotStatus);

      const updated = await tx.inventoryLot.update({
        where: { id: lot.id },
        data: { quantity: nextQty, status: nextStatus, version: { increment: 1 } },
        include: {
          warehouse: { select: { name: true } },
          product: { select: { sku: true, name: true } },
        },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.lotSaved,
        recordType: 'inventory_lot',
        recordId: updated.id,
        after: { lotNumber: updated.lotNumber, consumed: qty.toFixed(3), remaining: nextQty.toFixed(3), status: nextStatus },
      });

      return this.toDto(updated);
    });
  }

  async toggleRecall(
    organizationId: string,
    userId: string,
    id: string,
    input: ToggleLotRecallInput,
  ): Promise<InventoryLotDto> {
    return this.transaction.runInTransaction(async (tx) => {
      const lot = await tx.inventoryLot.findFirst({ where: { organizationId, id } });
      if (!lot) throw new NotFoundException('Lot not found.');
      if (lot.version !== input.version) {
        throw new AppException(
          ERROR_CODES.STALE_VERSION,
          [{ field: 'version', code: 'STALE_VERSION', message: 'Lot was modified by another user.' }],
          'This lot has changed. Refresh and try again.',
        );
      }

      const nextStatus: LotStatus = input.recalled
        ? 'RECALLED'
        : lot.quantity.isZero()
          ? 'DEPLETED'
          : 'AVAILABLE';

      const updated = await tx.inventoryLot.update({
        where: { id: lot.id },
        data: { status: nextStatus, version: { increment: 1 } },
        include: {
          warehouse: { select: { name: true } },
          product: { select: { sku: true, name: true } },
        },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.lotSaved,
        recordType: 'inventory_lot',
        recordId: updated.id,
        after: { lotNumber: updated.lotNumber, status: nextStatus },
      });

      return this.toDto(updated);
    });
  }

  private toDto(row: {
    id: string;
    warehouseId: string;
    warehouse: { name: string };
    productId: string;
    product: { sku: string; name: string };
    lotNumber: string;
    quantity: Prisma.Decimal;
    isSerial: boolean;
    status: string;
    manufactureDate: Date | null;
    expiryDate: Date | null;
    notes: string;
    version: number;
    createdAt: Date;
  }): InventoryLotDto {
    return {
      id: row.id,
      warehouseId: row.warehouseId,
      warehouseName: row.warehouse.name,
      productId: row.productId,
      productSku: row.product.sku,
      productName: row.product.name,
      lotNumber: row.lotNumber,
      quantity: row.quantity.toFixed(3).replace(/\.?0+$/, '') || '0',
      isSerial: row.isSerial,
      status: row.status as LotStatus,
      manufactureDate: row.manufactureDate ? row.manufactureDate.toISOString().slice(0, 10) : null,
      expiryDate: row.expiryDate ? row.expiryDate.toISOString().slice(0, 10) : null,
      notes: row.notes,
      version: row.version,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
