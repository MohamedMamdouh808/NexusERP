import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AUDIT_ACTIONS,
  ERROR_CODES,
  type CreateSalesReturnInput,
  type ListSalesReturnsInput,
  type SalesReturnActionInput,
  type SalesReturnDto,
  type SalesReturnStatus,
} from '@nexuserp/shared';

import { AppException } from '../../common/errors/all-exceptions.filter';
import { PrismaService } from '../../platform/prisma/prisma.service';
import {
  TransactionService,
  type TransactionClient,
} from '../../platform/transaction/transaction.service';
import { AuditService } from '../audit/audit.service';
import { StockTransfersService } from '../inventory/stock-transfers.service';
import { CreditNotesService } from '../invoicing/credit-notes.service';

async function allocateReturnNumber(
  tx: TransactionClient,
  organizationId: string,
): Promise<string> {
  const rows = await tx.$queryRaw<{ currentValue: number }[]>(Prisma.sql`
    INSERT INTO "document_sequences" ("id", "organizationId", "name", "currentValue")
    VALUES (gen_random_uuid(), ${organizationId}::uuid, 'sales_return', 1)
    ON CONFLICT ("organizationId", "name")
    DO UPDATE SET "currentValue" = "document_sequences"."currentValue" + 1
    RETURNING "currentValue"
  `);
  const val = rows[0]?.currentValue ?? 1;
  return `RMA-${String(val).padStart(6, '0')}`;
}

@Injectable()
export class ReturnsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transaction: TransactionService,
    private readonly audit: AuditService,
    private readonly stockTransfers: StockTransfersService,
    private readonly creditNotes: CreditNotesService,
  ) {}

  async list(
    organizationId: string,
    query: ListSalesReturnsInput,
  ): Promise<{ items: SalesReturnDto[]; total: number; page: number; pageSize: number }> {
    const search = query.search?.trim();
    const where: Prisma.SalesReturnWhereInput = {
      organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(search
        ? {
            OR: [
              { number: { contains: search, mode: 'insensitive' } },
              { customer: { name: { contains: search, mode: 'insensitive' } } },
              { salesOrder: { number: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.salesReturn.findMany({
        where,
        include: {
          salesOrder: { select: { number: true } },
          customer: { select: { name: true } },
          warehouse: { select: { name: true } },
          creditNotes: { select: { id: true }, take: 1 },
          lines: { include: { product: { select: { sku: true, name: true } } } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.salesReturn.count({ where }),
    ]);

    return {
      items: rows.map((r) => this.toDto(r)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async create(
    organizationId: string,
    userId: string,
    input: CreateSalesReturnInput,
  ): Promise<SalesReturnDto> {
    return this.transaction.runInTransaction(async (tx) => {
      const order = await tx.salesOrder.findFirst({
        where: { organizationId, id: input.salesOrderId },
        include: {
          lines: true,
          invoices: {
            where: { status: { in: ['ISSUED', 'PARTIALLY_PAID', 'PAID'] } },
            orderBy: { createdAt: 'desc' },
            take: 1,
          },
        },
      });
      if (!order) throw new NotFoundException('Sales order not found.');
      if (order.status !== 'SHIPPED' && order.status !== 'CONFIRMED') {
        throw new AppException(
          ERROR_CODES.INVALID_STATE_TRANSITION,
          [{ field: 'salesOrderId', code: 'INVALID_STATE', message: 'Returns require a shipped sales order.' }],
          'Sales returns can only be created for shipped sales orders.',
        );
      }

      const warehouseId = input.warehouseId ?? order.warehouseId;
      const warehouse = await tx.warehouse.findFirst({
        where: { organizationId, id: warehouseId, isActive: true },
        select: { id: true, name: true },
      });
      if (!warehouse) throw new NotFoundException('Active warehouse not found.');

      const orderLineByProduct = new Map(order.lines.map((l) => [l.productId, l]));
      for (const line of input.lines) {
        const orderLine = orderLineByProduct.get(line.productId);
        if (!orderLine) {
          throw new AppException(
            ERROR_CODES.VALIDATION_ERROR,
            [{ field: 'lines', code: 'PRODUCT_NOT_ON_ORDER', message: 'Returned product must belong to the sales order.' }],
            'Returned product does not belong to the selected sales order.',
          );
        }
        if (new Prisma.Decimal(line.quantity).gt(orderLine.quantity)) {
          throw new AppException(
            ERROR_CODES.VALIDATION_ERROR,
            [{ field: 'lines', code: 'EXCEEDS_ORDERED_QTY', message: 'Return quantity cannot exceed ordered quantity.' }],
            'Return quantity cannot exceed the ordered quantity.',
          );
        }
      }

      const linkedInvoice = order.invoices[0] ?? null;
      const number = await allocateReturnNumber(tx, organizationId);
      const receiveNow = input.receiveImmediately === true;
      const now = new Date();

      const created = await tx.salesReturn.create({
        data: {
          organizationId,
          number,
          salesOrderId: order.id,
          invoiceId: linkedInvoice?.id ?? null,
          customerId: order.customerId,
          warehouseId: warehouse.id,
          status: receiveNow ? 'RECEIVED' : 'DRAFT',
          reason: input.reason.trim(),
          notes: input.notes ?? '',
          receivedAt: receiveNow ? now : null,
          receivedById: receiveNow ? userId : null,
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
          salesOrder: { select: { number: true } },
          customer: { select: { name: true } },
          warehouse: { select: { name: true } },
          creditNotes: { select: { id: true }, take: 1 },
          lines: { include: { product: { select: { sku: true, name: true } } } },
        },
      });

      if (receiveNow) {
        await this.stockTransfers.postReturnReceipt(tx, {
          organizationId,
          userId,
          warehouseId: warehouse.id,
          returnId: created.id,
          returnNumber: created.number,
          lines: created.lines.map((l) => ({ productId: l.productId, quantity: l.quantity })),
        });

        if (input.issueCreditNote && linkedInvoice) {
          await this.creditNotes.createInTransaction(
            tx,
            organizationId,
            userId,
            {
              invoiceId: linkedInvoice.id,
              reason: `Return ${created.number}: ${created.reason}`,
              issueImmediately: true,
              lines: created.lines.map((l) => {
                const ol = orderLineByProduct.get(l.productId)!;
                return {
                  productId: l.productId,
                  quantity: l.quantity.toFixed(3).replace(/\.?0+$/, ''),
                  unitPrice: ol.unitPrice.toFixed(4).replace(/\.?0+$/, ''),
                  taxRateSnapshot: ol.taxRateSnapshot.toFixed(4).replace(/\.?0+$/, ''),
                };
              }),
            },
            created.id,
          );
        }
      }

      await this.audit.record({
        organizationId,
        userId,
        action: receiveNow ? AUDIT_ACTIONS.salesReturnsReceived : AUDIT_ACTIONS.salesReturnsCreated,
        recordType: 'sales_return',
        recordId: created.id,
        after: { number: created.number, status: created.status, salesOrderNumber: order.number },
      });

      const refreshed = await tx.salesReturn.findFirstOrThrow({
        where: { organizationId, id: created.id },
        include: {
          salesOrder: { select: { number: true } },
          customer: { select: { name: true } },
          warehouse: { select: { name: true } },
          creditNotes: { select: { id: true }, take: 1 },
          lines: { include: { product: { select: { sku: true, name: true } } } },
        },
      });
      return this.toDto(refreshed);
    });
  }

  async receive(
    organizationId: string,
    userId: string,
    id: string,
    input: SalesReturnActionInput,
  ): Promise<SalesReturnDto> {
    return this.transaction.runInTransaction(async (tx) => {
      const existing = await tx.salesReturn.findFirst({
        where: { organizationId, id },
        include: {
          lines: true,
          salesOrder: { include: { lines: true } },
        },
      });
      if (!existing) throw new NotFoundException('Sales return not found.');
      if (existing.version !== input.version) {
        throw new AppException(
          ERROR_CODES.STALE_VERSION,
          [{ field: 'version', code: 'STALE_VERSION', message: 'Return changed. Refresh and retry.' }],
          'This return has been modified. Refresh and try again.',
        );
      }
      if (existing.status !== 'DRAFT') {
        throw new AppException(
          ERROR_CODES.INVALID_STATE_TRANSITION,
          [{ field: 'status', code: 'INVALID_STATE', message: 'Only draft returns can be received.' }],
          'Only draft returns can be received.',
        );
      }

      await this.stockTransfers.postReturnReceipt(tx, {
        organizationId,
        userId,
        warehouseId: existing.warehouseId,
        returnId: existing.id,
        returnNumber: existing.number,
        lines: existing.lines.map((l) => ({ productId: l.productId, quantity: l.quantity })),
      });

      if (input.issueCreditNote && existing.invoiceId) {
        const orderLineByProduct = new Map(existing.salesOrder.lines.map((l) => [l.productId, l]));
        await this.creditNotes.createInTransaction(
          tx,
          organizationId,
          userId,
          {
            invoiceId: existing.invoiceId,
            reason: `Return ${existing.number}: ${existing.reason}`,
            issueImmediately: true,
            lines: existing.lines.map((l) => {
              const ol = orderLineByProduct.get(l.productId);
              return {
                productId: l.productId,
                quantity: l.quantity.toFixed(3).replace(/\.?0+$/, ''),
                unitPrice: ol ? ol.unitPrice.toFixed(4).replace(/\.?0+$/, '') : '0',
                taxRateSnapshot: ol ? ol.taxRateSnapshot.toFixed(4).replace(/\.?0+$/, '') : '0',
              };
            }),
          },
          existing.id,
        );
      }

      const updated = await tx.salesReturn.update({
        where: { id: existing.id },
        data: {
          status: 'RECEIVED',
          receivedAt: new Date(),
          receivedById: userId,
          version: { increment: 1 },
        },
        include: {
          salesOrder: { select: { number: true } },
          customer: { select: { name: true } },
          warehouse: { select: { name: true } },
          creditNotes: { select: { id: true }, take: 1 },
          lines: { include: { product: { select: { sku: true, name: true } } } },
        },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.salesReturnsReceived,
        recordType: 'sales_return',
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
    input: SalesReturnActionInput,
  ): Promise<SalesReturnDto> {
    return this.transaction.runInTransaction(async (tx) => {
      const existing = await tx.salesReturn.findFirst({ where: { organizationId, id } });
      if (!existing) throw new NotFoundException('Sales return not found.');
      if (existing.version !== input.version) {
        throw new AppException(
          ERROR_CODES.STALE_VERSION,
          [{ field: 'version', code: 'STALE_VERSION', message: 'Return changed. Refresh and retry.' }],
          'This return has been modified. Refresh and try again.',
        );
      }
      if (existing.status !== 'DRAFT') {
        throw new AppException(
          ERROR_CODES.INVALID_STATE_TRANSITION,
          [{ field: 'status', code: 'INVALID_STATE', message: 'Only draft returns can be cancelled.' }],
          'Only draft returns can be cancelled.',
        );
      }

      const updated = await tx.salesReturn.update({
        where: { id: existing.id },
        data: { status: 'CANCELLED', version: { increment: 1 } },
        include: {
          salesOrder: { select: { number: true } },
          customer: { select: { name: true } },
          warehouse: { select: { name: true } },
          creditNotes: { select: { id: true }, take: 1 },
          lines: { include: { product: { select: { sku: true, name: true } } } },
        },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.salesReturnsCancelled,
        recordType: 'sales_return',
        recordId: updated.id,
        after: { number: updated.number, status: updated.status },
      });

      return this.toDto(updated);
    });
  }

  private toDto(row: {
    id: string;
    number: string;
    salesOrderId: string;
    salesOrder: { number: string };
    invoiceId: string | null;
    creditNotes: Array<{ id: string }>;
    customerId: string;
    customer: { name: string };
    warehouseId: string;
    warehouse: { name: string };
    status: string;
    reason: string;
    notes: string;
    receivedAt: Date | null;
    version: number;
    createdAt: Date;
    lines: Array<{
      id: string;
      productId: string;
      quantity: Prisma.Decimal;
      product: { sku: string; name: string };
    }>;
  }): SalesReturnDto {
    return {
      id: row.id,
      number: row.number,
      salesOrderId: row.salesOrderId,
      salesOrderNumber: row.salesOrder.number,
      invoiceId: row.invoiceId,
      creditNoteId: row.creditNotes[0]?.id ?? null,
      customerId: row.customerId,
      customerName: row.customer.name,
      warehouseId: row.warehouseId,
      warehouseName: row.warehouse.name,
      status: row.status as SalesReturnStatus,
      reason: row.reason,
      notes: row.notes,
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
