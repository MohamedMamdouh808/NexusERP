import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AUDIT_ACTIONS,
  ERROR_CODES,
  type CreateCreditNoteInput,
  type CreditNoteDto,
  type CreditNoteStatus,
  type ListCreditNotesInput,
} from '@nexuserp/shared';

import { AppException } from '../../common/errors/all-exceptions.filter';
import { computePricedLine, sumDocumentTotals } from '../../common/money/line-pricing';
import { PrismaService } from '../../platform/prisma/prisma.service';
import {
  TransactionService,
  type TransactionClient,
} from '../../platform/transaction/transaction.service';
import { AuditService } from '../audit/audit.service';

async function allocateCreditNoteNumber(
  tx: TransactionClient,
  organizationId: string,
): Promise<string> {
  const rows = await tx.$queryRaw<{ currentValue: number }[]>(Prisma.sql`
    INSERT INTO "document_sequences" ("id", "organizationId", "name", "currentValue")
    VALUES (gen_random_uuid(), ${organizationId}::uuid, 'credit_note', 1)
    ON CONFLICT ("organizationId", "name")
    DO UPDATE SET "currentValue" = "document_sequences"."currentValue" + 1
    RETURNING "currentValue"
  `);
  const val = rows[0]?.currentValue ?? 1;
  return `CN-${String(val).padStart(6, '0')}`;
}

@Injectable()
export class CreditNotesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transaction: TransactionService,
    private readonly audit: AuditService,
  ) {}

  async list(
    organizationId: string,
    query: ListCreditNotesInput,
  ): Promise<{ items: CreditNoteDto[]; total: number; page: number; pageSize: number }> {
    const search = query.search?.trim();
    const where: Prisma.CreditNoteWhereInput = {
      organizationId,
      ...(query.invoiceId ? { invoiceId: query.invoiceId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(search
        ? {
            OR: [
              { number: { contains: search, mode: 'insensitive' } },
              { customer: { name: { contains: search, mode: 'insensitive' } } },
              { invoice: { number: { contains: search, mode: 'insensitive' } } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.creditNote.findMany({
        where,
        include: {
          invoice: { select: { number: true } },
          customer: { select: { name: true } },
          lines: { include: { product: { select: { sku: true, name: true } } } },
        },
        orderBy: { createdAt: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.creditNote.count({ where }),
    ]);

    return {
      items: rows.map((r) => this.toDto(r)),
      total,
      page: query.page,
      pageSize: query.pageSize,
    };
  }

  async getById(organizationId: string, id: string): Promise<CreditNoteDto> {
    const row = await this.prisma.creditNote.findFirst({
      where: { organizationId, id },
      include: {
        invoice: { select: { number: true } },
        customer: { select: { name: true } },
        lines: { include: { product: { select: { sku: true, name: true } } } },
      },
    });
    if (!row) throw new NotFoundException('Credit note not found.');
    return this.toDto(row);
  }

  async create(
    organizationId: string,
    userId: string,
    input: CreateCreditNoteInput,
    salesReturnId?: string,
  ): Promise<CreditNoteDto> {
    return this.transaction.runInTransaction(async (tx) =>
      this.createInTransaction(tx, organizationId, userId, input, salesReturnId),
    );
  }

  async createInTransaction(
    tx: TransactionClient,
    organizationId: string,
    userId: string,
    input: CreateCreditNoteInput,
    salesReturnId?: string,
  ): Promise<CreditNoteDto> {
    const invoice = await tx.invoice.findFirst({
      where: { organizationId, id: input.invoiceId },
      select: { id: true, number: true, customerId: true, status: true, total: true },
    });
    if (!invoice) {
      throw new NotFoundException('Invoice not found.');
    }
    if (!['ISSUED', 'PARTIALLY_PAID', 'PAID'].includes(invoice.status)) {
      throw new AppException(
        ERROR_CODES.INVALID_STATE_TRANSITION,
        [{ field: 'invoiceId', code: 'INVALID_STATE', message: 'Credit notes can only target issued or paid invoices.' }],
        'Credit notes can only be issued against issued or paid invoices.',
      );
    }

    const seen = new Set<string>();
    for (const l of input.lines) {
      if (seen.has(l.productId)) {
        throw new AppException(
          ERROR_CODES.DUPLICATE_RECORD,
          [{ field: 'lines', code: 'DUPLICATE', message: 'A product appears at most once per credit note.' }],
          'A product appears at most once per credit note.',
        );
      }
      seen.add(l.productId);
    }

    const pricedLines = input.lines.map((line) => ({
      productId: line.productId,
      priced: computePricedLine({
        quantity: line.quantity,
        unitPrice: line.unitPrice,
        taxRatePercent: line.taxRateSnapshot ?? '0',
      }),
    }));
    const totals = sumDocumentTotals(pricedLines.map((p) => p.priced));

    // Ensure issued credit notes never exceed the invoice total.
    const existingCredited = await tx.creditNote.aggregate({
      where: { organizationId, invoiceId: invoice.id, status: 'ISSUED' },
      _sum: { total: true },
    });
    const alreadyCredited = existingCredited._sum.total ?? new Prisma.Decimal('0.00');
    if (alreadyCredited.add(totals.total).gt(invoice.total)) {
      throw new AppException(
        ERROR_CODES.VALIDATION_ERROR,
        [
          {
            field: 'lines',
            code: 'EXCEEDS_INVOICE_TOTAL',
            message: `Credit total (${totals.total.toFixed(2)}) exceeds remaining creditable amount (${invoice.total.sub(alreadyCredited).toFixed(2)}).`,
          },
        ],
        `Credit note total exceeds remaining creditable amount (${invoice.total.sub(alreadyCredited).toFixed(2)}).`,
      );
    }

    const number = await allocateCreditNoteNumber(tx, organizationId);
    const issueNow = input.issueImmediately !== false;
    const now = new Date();

    const created = await tx.creditNote.create({
      data: {
        organizationId,
        number,
        invoiceId: invoice.id,
        customerId: invoice.customerId,
        salesReturnId: salesReturnId ?? null,
        status: issueNow ? 'ISSUED' : 'DRAFT',
        reason: input.reason.trim(),
        issueDate: issueNow ? now : null,
        subtotal: totals.subtotal,
        taxAmount: totals.taxAmount,
        total: totals.total,
        version: 1,
        createdById: userId,
        issuedById: issueNow ? userId : null,
        issuedAt: issueNow ? now : null,
        lines: {
          create: pricedLines.map((pl) => ({
            organizationId,
            productId: pl.productId,
            quantity: pl.priced.quantity,
            unitPrice: pl.priced.unitPrice,
            taxRateSnapshot: pl.priced.taxRatePercent,
            taxAmount: pl.priced.taxAmount,
            lineTotal: pl.priced.lineTotal,
          })),
        },
      },
      include: {
        invoice: { select: { number: true } },
        customer: { select: { name: true } },
        lines: { include: { product: { select: { sku: true, name: true } } } },
      },
    });

    await this.audit.record({
      organizationId,
      userId,
      action: issueNow ? AUDIT_ACTIONS.creditNotesIssued : AUDIT_ACTIONS.creditNotesCreated,
      recordType: 'credit_note',
      recordId: created.id,
      after: {
        number: created.number,
        invoiceNumber: invoice.number,
        status: created.status,
        total: created.total.toFixed(2),
      },
    });

    return this.toDto(created);
  }

  private toDto(row: {
    id: string;
    number: string;
    invoiceId: string;
    invoice: { number: string | null };
    customerId: string;
    customer: { name: string };
    salesReturnId: string | null;
    status: string;
    reason: string;
    issueDate: Date | null;
    subtotal: Prisma.Decimal;
    taxAmount: Prisma.Decimal;
    total: Prisma.Decimal;
    version: number;
    createdAt: Date;
    lines: Array<{
      id: string;
      productId: string;
      quantity: Prisma.Decimal;
      unitPrice: Prisma.Decimal;
      taxRateSnapshot: Prisma.Decimal;
      taxAmount: Prisma.Decimal;
      lineTotal: Prisma.Decimal;
      product: { sku: string; name: string };
    }>;
  }): CreditNoteDto {
    return {
      id: row.id,
      number: row.number,
      invoiceId: row.invoiceId,
      invoiceNumber: row.invoice.number,
      customerId: row.customerId,
      customerName: row.customer.name,
      salesReturnId: row.salesReturnId,
      status: row.status as CreditNoteStatus,
      reason: row.reason,
      issueDate: row.issueDate ? row.issueDate.toISOString().slice(0, 10) : null,
      subtotal: row.subtotal.toFixed(2),
      taxAmount: row.taxAmount.toFixed(2),
      total: row.total.toFixed(2),
      version: row.version,
      createdAt: row.createdAt.toISOString(),
      lines: row.lines.map((l) => ({
        id: l.id,
        productId: l.productId,
        productSku: l.product.sku,
        productName: l.product.name,
        quantity: l.quantity.toFixed(3),
        unitPrice: l.unitPrice.toFixed(4),
        taxRateSnapshot: l.taxRateSnapshot.toFixed(2).replace(/\.00$/, ''),
        taxAmount: l.taxAmount.toFixed(2),
        lineTotal: l.lineTotal.toFixed(2),
      })),
    };
  }
}
