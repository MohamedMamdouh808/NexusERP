import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AUDIT_ACTIONS,
  ERROR_CODES,
  type CreateQuotationInput,
  type ListQuotationsInput,
  type QuotationDetailDto,
  type QuotationRowDto,
  type QuotationStatus,
  type QuotationStatusActionInput,
  type QuotationVersionActionInput,
  type UpdateQuotationInput,
} from '@nexuserp/shared';

import { AppException } from '../../common/errors/all-exceptions.filter';
import { computePricedLine, sumDocumentTotals } from '../../common/money/line-pricing';
import { PrismaService } from '../../platform/prisma/prisma.service';
import {
  TransactionService,
  type TransactionClient,
} from '../../platform/transaction/transaction.service';
import { AuditService } from '../audit/audit.service';
import { ContactsService } from '../contacts/contacts.service';
import { InventoryService } from '../inventory/inventory.service';
import { ProductsService } from '../products/products.service';
import { OrganizationLockService } from '../organizations/organization-lock.service';
import { TaxesService } from '../taxes/taxes.service';
import { SalesService } from '../sales/sales.service';

async function allocateQuoteNumber(tx: TransactionClient, organizationId: string): Promise<string> {
  const rows = await tx.$queryRaw<{ currentValue: number }[]>(Prisma.sql`
    INSERT INTO "document_sequences" ("id", "organizationId", "name", "currentValue")
    VALUES (gen_random_uuid(), ${organizationId}::uuid, 'quotation', 1)
    ON CONFLICT ("organizationId", "name")
    DO UPDATE SET "currentValue" = "document_sequences"."currentValue" + 1
    RETURNING "currentValue"
  `);
  const val = rows[0]?.currentValue ?? 1;
  return `QT-${String(val).padStart(6, '0')}`;
}

@Injectable()
export class QuotesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transaction: TransactionService,
    private readonly audit: AuditService,
    private readonly contacts: ContactsService,
    private readonly inventory: InventoryService,
    private readonly products: ProductsService,
    private readonly taxes: TaxesService,
    private readonly sales: SalesService,
    private readonly organizationLock: OrganizationLockService,
  ) {}

  async list(
    organizationId: string,
    query: ListQuotationsInput,
  ): Promise<{ items: QuotationRowDto[]; total: number; page: number; pageSize: number }> {
    const search = query.search?.trim();
    const where: Prisma.QuotationWhereInput = {
      organizationId,
      ...(query.status ? { status: query.status } : {}),
      ...(query.customerId ? { customerId: query.customerId } : {}),
      ...(search
        ? {
            OR: [
              { number: { contains: search, mode: 'insensitive' } },
              { customer: { name: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.quotation.findMany({
        where,
        include: {
          customer: { select: { name: true } },
          warehouse: { select: { name: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.quotation.count({ where }),
    ]);

    return {
      items: rows.map((row) => this.toRowDto(row)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async getById(organizationId: string, id: string): Promise<QuotationDetailDto> {
    const row = await this.prisma.quotation.findFirst({
      where: { organizationId, id },
      include: {
        customer: { select: { name: true } },
        warehouse: { select: { name: true } },
        lines: {
          orderBy: { createdAt: 'asc' },
          include: {
            product: {
              select: {
                sku: true,
                name: true,
                unit: { select: { abbreviation: true } },
              },
            },
          },
        },
      },
    });
    if (!row) {
      throw new NotFoundException('Quotation not found.');
    }
    return this.toDetailDto(row);
  }

  async create(
    organizationId: string,
    userId: string,
    input: CreateQuotationInput,
  ): Promise<QuotationDetailDto> {
    return this.transaction.runInTransaction(async (tx) => {
      await this.organizationLock.lockOrganization(tx, organizationId);
      await this.organizationLock.assertModuleEnabled(tx, organizationId, 'sales');

      const customer = await this.contacts.assertCustomerSelectableForOrder(
        tx,
        organizationId,
        input.customerId,
      );
      const warehouse = await this.inventory.assertActiveWarehouseForOrder(
        tx,
        organizationId,
        input.warehouseId,
      );

      const built = await this.buildLines(tx, organizationId, input.lines);
      const totals = sumDocumentTotals(built.map((b) => b.priced));
      const number = await allocateQuoteNumber(tx, organizationId);

      const created = await tx.quotation.create({
        data: {
          organizationId,
          number,
          customerId: customer.id,
          warehouseId: warehouse.id,
          status: 'DRAFT',
          quoteDate: new Date(`${input.quoteDate}T00:00:00.000Z`),
          validUntil: input.validUntil ? new Date(`${input.validUntil}T00:00:00.000Z`) : null,
          notes: input.notes ?? '',
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxAmount: totals.taxAmount,
          total: totals.total,
          version: 1,
          createdById: userId,
        },
      });

      if (built.length > 0) {
        await tx.quotationLine.createMany({
          data: built.map((b) => ({
            organizationId,
            quotationId: created.id,
            productId: b.productId,
            quantity: b.priced.quantity,
            unitPrice: b.priced.unitPrice,
            discountPercent: b.priced.discountPercent,
            taxRateId: b.taxRateId,
            taxRateSnapshot: b.priced.taxRatePercent,
            taxAmount: b.priced.taxAmount,
            lineTotal: b.priced.lineTotal,
          })),
        });
      }

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.quotesCreated,
        recordType: 'quotation',
        recordId: created.id,
        after: { number: created.number, status: created.status, total: created.total.toFixed(2) },
      });

      const full = await tx.quotation.findFirstOrThrow({
        where: { organizationId, id: created.id },
        include: {
          customer: { select: { name: true } },
          warehouse: { select: { name: true } },
          lines: {
            orderBy: { createdAt: 'asc' },
            include: {
              product: { select: { sku: true, name: true, unit: { select: { abbreviation: true } } } },
            },
          },
        },
      });
      return this.toDetailDto(full);
    });
  }

  async update(
    organizationId: string,
    userId: string,
    id: string,
    input: UpdateQuotationInput,
  ): Promise<QuotationDetailDto> {
    return this.transaction.runInTransaction(async (tx) => {
      const existing = await tx.quotation.findFirst({ where: { organizationId, id } });
      if (!existing) throw new NotFoundException('Quotation not found.');
      if (existing.version !== input.version) {
        throw new AppException(
          ERROR_CODES.STALE_VERSION,
          [{ field: 'version', code: 'STALE_VERSION', message: 'Quotation changed. Refresh and retry.' }],
          'This quotation has been modified. Refresh and try again.',
        );
      }
      if (existing.status !== 'DRAFT') {
        throw new AppException(
          ERROR_CODES.INVALID_STATE_TRANSITION,
          [{ field: 'status', code: 'INVALID_STATE', message: 'Only draft quotations can be edited.' }],
          'Only draft quotations can be edited.',
        );
      }

      const customer = await this.contacts.assertCustomerSelectableForOrder(tx, organizationId, input.customerId);
      const warehouse = await this.inventory.assertActiveWarehouseForOrder(tx, organizationId, input.warehouseId);
      const built = await this.buildLines(tx, organizationId, input.lines);
      const totals = sumDocumentTotals(built.map((b) => b.priced));

      await tx.quotationLine.deleteMany({ where: { organizationId, quotationId: id } });
      if (built.length > 0) {
        await tx.quotationLine.createMany({
          data: built.map((b) => ({
            organizationId,
            quotationId: id,
            productId: b.productId,
            quantity: b.priced.quantity,
            unitPrice: b.priced.unitPrice,
            discountPercent: b.priced.discountPercent,
            taxRateId: b.taxRateId,
            taxRateSnapshot: b.priced.taxRatePercent,
            taxAmount: b.priced.taxAmount,
            lineTotal: b.priced.lineTotal,
          })),
        });
      }

      await tx.quotation.update({
        where: { id },
        data: {
          customerId: customer.id,
          warehouseId: warehouse.id,
          quoteDate: new Date(`${input.quoteDate}T00:00:00.000Z`),
          validUntil: input.validUntil ? new Date(`${input.validUntil}T00:00:00.000Z`) : null,
          notes: input.notes ?? '',
          subtotal: totals.subtotal,
          discountAmount: totals.discountAmount,
          taxAmount: totals.taxAmount,
          total: totals.total,
          version: { increment: 1 },
        },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.quotesUpdated,
        recordType: 'quotation',
        recordId: id,
        after: { total: totals.total.toFixed(2), version: existing.version + 1 },
      });

      const full = await tx.quotation.findFirstOrThrow({
        where: { organizationId, id },
        include: {
          customer: { select: { name: true } },
          warehouse: { select: { name: true } },
          lines: {
            orderBy: { createdAt: 'asc' },
            include: {
              product: { select: { sku: true, name: true, unit: { select: { abbreviation: true } } } },
            },
          },
        },
      });
      return this.toDetailDto(full);
    });
  }

  async changeStatus(
    organizationId: string,
    userId: string,
    id: string,
    input: QuotationStatusActionInput,
  ): Promise<QuotationRowDto> {
    return this.transaction.runInTransaction(async (tx) => {
      const existing = await tx.quotation.findFirst({
        where: { organizationId, id },
        include: { lines: { select: { id: true } } },
      });
      if (!existing) throw new NotFoundException('Quotation not found.');
      if (existing.version !== input.version) {
        throw new AppException(
          ERROR_CODES.STALE_VERSION,
          [{ field: 'version', code: 'STALE_VERSION', message: 'Quotation changed. Refresh and retry.' }],
          'This quotation has been modified. Refresh and try again.',
        );
      }

      const allowed: Record<string, string[]> = {
        DRAFT: ['SENT', 'ACCEPTED', 'REJECTED'],
        SENT: ['ACCEPTED', 'REJECTED'],
      };
      if (!(allowed[existing.status] ?? []).includes(input.status)) {
        throw new AppException(
          ERROR_CODES.INVALID_STATE_TRANSITION,
          [{ field: 'status', code: 'INVALID_TRANSITION', message: `Cannot change ${existing.status} to ${input.status}.` }],
          `Cannot move quotation from ${existing.status} to ${input.status}.`,
        );
      }
      if (input.status !== 'REJECTED' && existing.lines.length === 0) {
        throw new AppException(
          ERROR_CODES.VALIDATION_ERROR,
          [{ field: 'lines', code: 'REQUIRED', message: 'Add at least one line before sending or accepting.' }],
          'A quotation needs at least one line item.',
        );
      }

      const updated = await tx.quotation.update({
        where: { id },
        data: { status: input.status, version: { increment: 1 } },
        include: { customer: { select: { name: true } }, warehouse: { select: { name: true } } },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.quotesStatusChanged,
        recordType: 'quotation',
        recordId: id,
        before: { status: existing.status },
        after: { status: updated.status },
      });

      return this.toRowDto(updated);
    });
  }

  async convertToSalesOrder(
    organizationId: string,
    userId: string,
    id: string,
    input: QuotationVersionActionInput,
  ): Promise<{ quotation: QuotationRowDto; salesOrderId: string; salesOrderNumber: string }> {
    const quote = await this.prisma.quotation.findFirst({
      where: { organizationId, id },
      include: { lines: { orderBy: { createdAt: 'asc' } } },
    });
    if (!quote) throw new NotFoundException('Quotation not found.');
    if (quote.version !== input.version) {
      throw new AppException(
        ERROR_CODES.STALE_VERSION,
        [{ field: 'version', code: 'STALE_VERSION', message: 'Quotation changed. Refresh and retry.' }],
        'This quotation has been modified. Refresh and try again.',
      );
    }
    if (quote.status === 'CONVERTED' && quote.convertedSalesOrderId) {
      throw new AppException(
        ERROR_CODES.INVALID_STATE_TRANSITION,
        [{ field: 'status', code: 'ALREADY_CONVERTED', message: 'This quotation is already converted.' }],
        'This quotation has already been converted to a sales order.',
      );
    }
    if (!['DRAFT', 'SENT', 'ACCEPTED'].includes(quote.status)) {
      throw new AppException(
        ERROR_CODES.INVALID_STATE_TRANSITION,
        [{ field: 'status', code: 'INVALID_STATE', message: `Cannot convert a ${quote.status} quotation.` }],
        `Cannot convert a ${quote.status} quotation.`,
      );
    }
    if (quote.lines.length === 0) {
      throw new AppException(
        ERROR_CODES.VALIDATION_ERROR,
        [{ field: 'lines', code: 'REQUIRED', message: 'Add at least one line before converting.' }],
        'A quotation needs at least one line item before converting.',
      );
    }

    const orderDate = new Date().toISOString().slice(0, 10);
    const createdOrder = await this.sales.createOrder(organizationId, userId, {
      customerId: quote.customerId,
      warehouseId: quote.warehouseId,
      orderDate,
      notes: quote.notes ? `Converted from ${quote.number}. ${quote.notes}`.slice(0, 1000) : `Converted from ${quote.number}.`,
      lines: quote.lines.map((line) => ({
        productId: line.productId,
        quantity: line.quantity.toFixed(3).replace(/\.?0+$/, ''),
        unitPrice: line.unitPrice.toFixed(4).replace(/\.?0+$/, ''),
        discountPercent: line.discountPercent.toFixed(2),
        taxRateId: line.taxRateId,
      })),
    });

    const updated = await this.prisma.quotation.update({
      where: { id: quote.id },
      data: {
        status: 'CONVERTED',
        convertedSalesOrderId: createdOrder.id,
        version: { increment: 1 },
      },
      include: { customer: { select: { name: true } }, warehouse: { select: { name: true } } },
    });

    await this.audit.record({
      organizationId,
      userId,
      action: AUDIT_ACTIONS.quotesConverted,
      recordType: 'quotation',
      recordId: quote.id,
      after: { salesOrderId: createdOrder.id, salesOrderNumber: createdOrder.number },
    });

    return {
      quotation: this.toRowDto(updated),
      salesOrderId: createdOrder.id,
      salesOrderNumber: createdOrder.number,
    };
  }

  private async buildLines(
    tx: TransactionClient,
    organizationId: string,
    inputs: CreateQuotationInput['lines'],
  ) {
    const seen = new Set<string>();
    for (const item of inputs) {
      if (seen.has(item.productId)) {
        throw new AppException(
          ERROR_CODES.DUPLICATE_RECORD,
          [{ field: 'lines', code: 'DUPLICATE', message: 'A product appears at most once per quotation.' }],
          'A product appears at most once per quotation.',
        );
      }
      seen.add(item.productId);
    }

    await this.products.assertSelectableForSale(
      tx,
      organizationId,
      inputs.map((i) => i.productId),
    );
    const rateMap = await this.taxes.resolveRatesMap(
      tx,
      organizationId,
      inputs.map((i) => i.taxRateId),
    );

    return inputs.map((item) => {
      const taxRatePercent = item.taxRateId ? rateMap.get(item.taxRateId) ?? null : null;
      return {
        productId: item.productId,
        taxRateId: item.taxRateId ?? null,
        priced: computePricedLine({
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          discountPercent: item.discountPercent ?? '0',
          taxRatePercent,
        }),
      };
    });
  }

  private toRowDto(row: {
    id: string;
    number: string;
    customerId: string;
    customer: { name: string };
    warehouseId: string;
    warehouse: { name: string };
    status: string;
    quoteDate: Date;
    validUntil: Date | null;
    subtotal: Prisma.Decimal;
    discountAmount: Prisma.Decimal;
    taxAmount: Prisma.Decimal;
    total: Prisma.Decimal;
    convertedSalesOrderId: string | null;
    version: number;
    createdAt: Date;
  }): QuotationRowDto {
    const today = new Date().toISOString().slice(0, 10);
    const validUntilStr = row.validUntil ? row.validUntil.toISOString().slice(0, 10) : null;
    const effectiveStatus =
      (row.status === 'DRAFT' || row.status === 'SENT') && validUntilStr && validUntilStr < today
        ? 'EXPIRED'
        : row.status;

    return {
      id: row.id,
      number: row.number,
      customerId: row.customerId,
      customerName: row.customer.name,
      warehouseId: row.warehouseId,
      warehouseName: row.warehouse.name,
      status: effectiveStatus as QuotationStatus,
      quoteDate: row.quoteDate.toISOString().slice(0, 10),
      validUntil: validUntilStr,
      subtotal: row.subtotal.toFixed(2),
      discountAmount: row.discountAmount.toFixed(2),
      taxAmount: row.taxAmount.toFixed(2),
      total: row.total.toFixed(2),
      convertedSalesOrderId: row.convertedSalesOrderId,
      version: row.version,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private toDetailDto(row: {
    id: string;
    number: string;
    customerId: string;
    customer: { name: string };
    warehouseId: string;
    warehouse: { name: string };
    status: string;
    quoteDate: Date;
    validUntil: Date | null;
    notes: string;
    subtotal: Prisma.Decimal;
    discountAmount: Prisma.Decimal;
    taxAmount: Prisma.Decimal;
    total: Prisma.Decimal;
    convertedSalesOrderId: string | null;
    version: number;
    createdAt: Date;
    lines: Array<{
      id: string;
      productId: string;
      quantity: Prisma.Decimal;
      unitPrice: Prisma.Decimal;
      discountPercent: Prisma.Decimal;
      taxRateId: string | null;
      taxRateSnapshot: Prisma.Decimal;
      taxAmount: Prisma.Decimal;
      lineTotal: Prisma.Decimal;
      product: { sku: string; name: string; unit: { abbreviation: string } };
    }>;
  }): QuotationDetailDto {
    return {
      ...this.toRowDto(row),
      notes: row.notes,
      lines: row.lines.map((line) => ({
        id: line.id,
        productId: line.productId,
        productSku: line.product.sku,
        productName: line.product.name,
        unitAbbreviation: line.product.unit.abbreviation,
        quantity: line.quantity.toFixed(3),
        unitPrice: line.unitPrice.toFixed(4),
        discountPercent: line.discountPercent.toFixed(2),
        taxRateId: line.taxRateId,
        taxRateSnapshot: line.taxRateSnapshot.toFixed(2).replace(/\.00$/, ''),
        taxAmount: line.taxAmount.toFixed(2),
        lineTotal: line.lineTotal.toFixed(2),
      })),
    };
  }
}
