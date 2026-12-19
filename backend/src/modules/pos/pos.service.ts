import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AUDIT_ACTIONS,
  ERROR_CODES,
  type CreatePosSaleInput,
  type PosPaymentMethod,
  type PosSaleDto,
} from '@nexuserp/shared';

import { AppException } from '../../common/errors/all-exceptions.filter';
import { computePricedLine, sumDocumentTotals } from '../../common/money/line-pricing';
import { PrismaService } from '../../platform/prisma/prisma.service';
import {
  TransactionService,
  type TransactionClient,
} from '../../platform/transaction/transaction.service';
import { AuditService } from '../audit/audit.service';
import { TaxesService } from '../taxes/taxes.service';

async function allocatePosNumber(tx: TransactionClient, organizationId: string): Promise<string> {
  const rows = await tx.$queryRaw<{ currentValue: number }[]>(Prisma.sql`
    INSERT INTO "document_sequences" ("id", "organizationId", "name", "currentValue")
    VALUES (gen_random_uuid(), ${organizationId}::uuid, 'pos_sale', 1)
    ON CONFLICT ("organizationId", "name")
    DO UPDATE SET "currentValue" = "document_sequences"."currentValue" + 1
    RETURNING "currentValue"
  `);
  const val = rows[0]?.currentValue ?? 1;
  return `POS-${String(val).padStart(6, '0')}`;
}

@Injectable()
export class PosService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transaction: TransactionService,
    private readonly audit: AuditService,
    private readonly taxes: TaxesService,
  ) {}

  async list(organizationId: string): Promise<PosSaleDto[]> {
    const rows = await this.prisma.posSale.findMany({
      where: { organizationId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: {
        warehouse: { select: { name: true } },
        customer: { select: { name: true } },
        lines: {
          orderBy: { createdAt: 'asc' },
          include: {
            product: { select: { sku: true, name: true } },
          },
        },
      },
    });
    return rows.map((row) => this.toDto(row));
  }

  /**
   * Completes a barcode-first counter checkout atomically:
   *  - Locks stock balances in ascending productId order (deadlock-free)
   *  - Verifies available (on_hand - reserved) >= requested quantity
   *  - Deducts on_hand and writes immutable SHIPMENT stock movements
   *  - Computes exact HALF_UP totals & change due
   */
  async checkout(
    organizationId: string,
    userId: string,
    input: CreatePosSaleInput,
  ): Promise<PosSaleDto> {
    return this.transaction.runInTransaction(async (tx) => {
      const warehouse = await tx.warehouse.findFirst({
        where: { organizationId, id: input.warehouseId, isActive: true },
        select: { id: true, name: true },
      });
      if (!warehouse) {
        throw new NotFoundException('Warehouse not found or inactive.');
      }

      if (input.customerId) {
        const customer = await tx.contact.findFirst({
          where: { organizationId, id: input.customerId, isCustomer: true },
          select: { id: true },
        });
        if (!customer) {
          throw new NotFoundException('Customer not found.');
        }
      }

      const uniqueProductIds = [...new Set(input.lines.map((l) => l.productId))].sort();
      const products = await tx.product.findMany({
        where: { organizationId, id: { in: uniqueProductIds } },
        select: { id: true, sku: true, name: true },
      });
      if (products.length !== uniqueProductIds.length) {
        throw new NotFoundException('One or more products were not found in this organization.');
      }
      const productMap = new Map(products.map((p) => [p.id, p]));

      const taxRates = await this.taxes.resolveRatesMap(
        tx,
        organizationId,
        input.lines.map((l) => l.taxRateId),
      );

      // Aggregate quantities per productId sorted ascending for lock ordering
      const requiredByProduct = new Map<string, Prisma.Decimal>();
      for (const line of input.lines) {
        const prev = requiredByProduct.get(line.productId) ?? new Prisma.Decimal(0);
        requiredByProduct.set(line.productId, prev.add(new Prisma.Decimal(line.quantity)));
      }

      for (const productId of uniqueProductIds) {
        const required = requiredByProduct.get(productId)!;
        const locked = await tx.$queryRaw<
          Array<{ on_hand: Prisma.Decimal; reserved: Prisma.Decimal }>
        >(Prisma.sql`
          SELECT "on_hand", "reserved"
          FROM "stock_balances"
          WHERE "organization_id" = ${organizationId}::uuid
            AND "warehouse_id" = ${warehouse.id}::uuid
            AND "product_id" = ${productId}::uuid
          FOR UPDATE
        `);

        const onHand = locked[0] ? new Prisma.Decimal(locked[0].on_hand) : new Prisma.Decimal(0);
        const reserved = locked[0] ? new Prisma.Decimal(locked[0].reserved) : new Prisma.Decimal(0);
        const available = onHand.sub(reserved);

        if (!locked[0] || available.lt(required)) {
          const product = productMap.get(productId);
          throw new AppException(
            ERROR_CODES.INSUFFICIENT_STOCK,
            [
              {
                field: 'lines',
                code: 'INSUFFICIENT_STOCK',
                message: `${product?.sku ?? productId}: available ${available.toFixed(3)}, needed ${required.toFixed(3)}.`,
              },
            ],
            `Insufficient stock for ${product?.name ?? 'product'} in ${warehouse.name}.`,
          );
        }

        await tx.$executeRaw(Prisma.sql`
          UPDATE "stock_balances"
          SET "on_hand" = "on_hand" - ${required},
              "version" = "version" + 1,
              "updated_at" = CURRENT_TIMESTAMP
          WHERE "organization_id" = ${organizationId}::uuid
            AND "warehouse_id" = ${warehouse.id}::uuid
            AND "product_id" = ${productId}::uuid
        `);
      }

      const pricedLines = input.lines.map((line) => {
        const taxRatePercent = line.taxRateId ? taxRates.get(line.taxRateId) ?? new Prisma.Decimal(0) : new Prisma.Decimal(0);
        const priced = computePricedLine({
          quantity: line.quantity,
          unitPrice: line.unitPrice,
          discountPercent: line.discountPercent,
          taxRatePercent,
        });
        return { productId: line.productId, priced };
      });

      const totals = sumDocumentTotals(pricedLines.map((p) => p.priced));
      let cashTendered = new Prisma.Decimal(input.cashTendered || '0');
      if (input.paymentMethod === 'CASH') {
        if (cashTendered.isZero()) {
          cashTendered = totals.total;
        } else if (cashTendered.lt(totals.total)) {
          throw new AppException(
            ERROR_CODES.VALIDATION_ERROR,
            [
              {
                field: 'cashTendered',
                code: 'INSUFFICIENT_CASH',
                message: `Cash tendered (${cashTendered.toFixed(2)}) is less than total (${totals.total.toFixed(2)}).`,
              },
            ],
            'Cash tendered must cover the total amount.',
          );
        }
      } else {
        cashTendered = totals.total;
      }
      const changeDue = cashTendered.sub(totals.total).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

      const number = await allocatePosNumber(tx, organizationId);
      const created = await tx.posSale.create({
        data: {
          organizationId,
          number,
          warehouseId: warehouse.id,
          customerId: input.customerId ?? null,
          paymentMethod: input.paymentMethod,
          cashTendered,
          changeDue,
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxAmount: totals.taxAmount,
          total: totals.total,
          notes: input.notes.trim(),
          createdById: userId,
          lines: {
            create: pricedLines.map(({ productId, priced }) => ({
              organizationId,
              productId,
              quantity: priced.quantity,
              unitPrice: priced.unitPrice,
              discountPercent: priced.discountPercent,
              taxRateSnapshot: priced.taxRatePercent,
              taxAmount: priced.taxAmount,
              lineTotal: priced.lineTotal,
            })),
          },
        },
        include: {
          warehouse: { select: { name: true } },
          customer: { select: { name: true } },
          lines: {
            orderBy: { createdAt: 'asc' },
            include: { product: { select: { sku: true, name: true } } },
          },
        },
      });

      // Immutable stock movements compatible with stock_movements_type_known CHECK constraint
      for (const productId of uniqueProductIds) {
        const qty = requiredByProduct.get(productId)!;
        await tx.stockMovement.create({
          data: {
            organizationId,
            warehouseId: warehouse.id,
            productId,
            type: 'SHIPMENT',
            quantityDelta: qty.neg(),
            note: `POS counter sale ${created.number}`,
            sourceType: 'POS_SALE',
            sourceId: created.id,
            sourceNumber: created.number,
            userId,
          },
        });
      }

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.posSaleCompleted,
        recordType: 'pos_sale',
        recordId: created.id,
        after: {
          number: created.number,
          total: created.total.toFixed(2),
          paymentMethod: created.paymentMethod,
          lineCount: created.lines.length,
        },
      });

      return this.toDto(created);
    });
  }

  private toDto(row: {
    id: string;
    number: string;
    warehouseId: string;
    warehouse: { name: string };
    customerId: string | null;
    customer: { name: string } | null;
    paymentMethod: string;
    cashTendered: Prisma.Decimal;
    changeDue: Prisma.Decimal;
    subtotal: Prisma.Decimal;
    discountAmount: Prisma.Decimal;
    taxAmount: Prisma.Decimal;
    total: Prisma.Decimal;
    notes: string;
    createdAt: Date;
    lines: Array<{
      id: string;
      productId: string;
      product: { sku: string; name: string };
      quantity: Prisma.Decimal;
      unitPrice: Prisma.Decimal;
      discountPercent: Prisma.Decimal;
      taxRateSnapshot: Prisma.Decimal;
      taxAmount: Prisma.Decimal;
      lineTotal: Prisma.Decimal;
    }>;
  }): PosSaleDto {
    return {
      id: row.id,
      number: row.number,
      warehouseId: row.warehouseId,
      warehouseName: row.warehouse.name,
      customerId: row.customerId,
      customerName: row.customer?.name ?? null,
      paymentMethod: row.paymentMethod as PosPaymentMethod,
      cashTendered: row.cashTendered.toFixed(2),
      changeDue: row.changeDue.toFixed(2),
      subtotal: row.subtotal.toFixed(2),
      discountAmount: row.discountAmount.toFixed(2),
      taxAmount: row.taxAmount.toFixed(2),
      total: row.total.toFixed(2),
      notes: row.notes,
      createdAt: row.createdAt.toISOString(),
      lines: row.lines.map((line) => ({
        id: line.id,
        productId: line.productId,
        productSku: line.product.sku,
        productName: line.product.name,
        quantity: line.quantity.toFixed(3).replace(/\.?0+$/, '') || '0',
        unitPrice: line.unitPrice.toFixed(4).replace(/(\.\d{2})00$/, '$1'),
        discountPercent: line.discountPercent.toFixed(2).replace(/\.00$/, ''),
        taxRateSnapshot: line.taxRateSnapshot.toFixed(2).replace(/\.00$/, ''),
        taxAmount: line.taxAmount.toFixed(2),
        lineTotal: line.lineTotal.toFixed(2),
      })),
    };
  }
}
