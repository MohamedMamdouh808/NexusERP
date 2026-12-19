import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AUDIT_ACTIONS,
  ERROR_CODES,
  type CreateExpenseCategoryInput,
  type CreateExpenseInput,
  type ExpenseCategoryDto,
  type ExpenseDto,
  type ExpensePaymentMethod,
  type ListExpensesInput,
  type PnlQueryInput,
  type PnlReportDto,
} from '@nexuserp/shared';

import { AppException } from '../../common/errors/all-exceptions.filter';
import { roundMoney } from '../../common/money/line-pricing';
import { PrismaService } from '../../platform/prisma/prisma.service';
import {
  TransactionService,
  type TransactionClient,
} from '../../platform/transaction/transaction.service';
import { ApprovalsService } from '../approvals/approvals.service';
import { AuditService } from '../audit/audit.service';

const DEFAULT_CATEGORIES = ['Rent', 'Utilities', 'Salaries', 'Shipping', 'Marketing', 'Other'];

async function allocateExpenseNumber(
  tx: TransactionClient,
  organizationId: string,
): Promise<string> {
  const rows = await tx.$queryRaw<{ currentValue: number }[]>(Prisma.sql`
    INSERT INTO "document_sequences" ("id", "organizationId", "name", "currentValue")
    VALUES (gen_random_uuid(), ${organizationId}::uuid, 'expense', 1)
    ON CONFLICT ("organizationId", "name")
    DO UPDATE SET "currentValue" = "document_sequences"."currentValue" + 1
    RETURNING "currentValue"
  `);
  return `EXP-${String(rows[0]?.currentValue ?? 1).padStart(6, '0')}`;
}

@Injectable()
export class ExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transaction: TransactionService,
    private readonly audit: AuditService,
    private readonly approvals: ApprovalsService,
  ) {}

  async listCategories(organizationId: string): Promise<ExpenseCategoryDto[]> {
    let rows = await this.prisma.expenseCategory.findMany({
      where: { organizationId },
      orderBy: { name: 'asc' },
    });
    if (rows.length === 0) {
      await this.prisma.expenseCategory.createMany({
        data: DEFAULT_CATEGORIES.map((name) => ({ organizationId, name })),
        skipDuplicates: true,
      });
      rows = await this.prisma.expenseCategory.findMany({
        where: { organizationId },
        orderBy: { name: 'asc' },
      });
    }
    return rows.map((r) => ({ id: r.id, name: r.name, isActive: r.isActive }));
  }

  async createCategory(
    organizationId: string,
    input: CreateExpenseCategoryInput,
  ): Promise<ExpenseCategoryDto> {
    const name = input.name.trim();
    const existing = await this.prisma.expenseCategory.findFirst({
      where: { organizationId, name: { equals: name, mode: 'insensitive' } },
    });
    if (existing) {
      throw new AppException(
        ERROR_CODES.DUPLICATE_RECORD,
        [{ field: 'name', code: 'DUPLICATE', message: `Expense category "${name}" already exists.` }],
        `Expense category "${name}" already exists.`,
      );
    }
    const created = await this.prisma.expenseCategory.create({
      data: { organizationId, name },
    });
    return { id: created.id, name: created.name, isActive: created.isActive };
  }

  async list(
    organizationId: string,
    query: ListExpensesInput,
  ): Promise<{ items: ExpenseDto[]; total: number; page: number; pageSize: number }> {
    const search = query.search?.trim();
    const where: Prisma.ExpenseWhereInput = {
      organizationId,
      ...(query.categoryId ? { categoryId: query.categoryId } : {}),
      ...(query.from || query.to
        ? {
            expenseDate: {
              ...(query.from ? { gte: new Date(`${query.from}T00:00:00.000Z`) } : {}),
              ...(query.to ? { lte: new Date(`${query.to}T00:00:00.000Z`) } : {}),
            },
          }
        : {}),
      ...(search
        ? {
            OR: [
              { number: { contains: search, mode: 'insensitive' } },
              { vendorName: { contains: search, mode: 'insensitive' } },
              { reference: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.expense.findMany({
        where,
        include: { category: { select: { name: true } } },
        orderBy: { expenseDate: 'desc' },
        skip: (query.page - 1) * query.pageSize,
        take: query.pageSize,
      }),
      this.prisma.expense.count({ where }),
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
    input: CreateExpenseInput,
  ): Promise<ExpenseDto> {
    return this.transaction.runInTransaction(async (tx) => {
      const cat = await tx.expenseCategory.findFirst({
        where: { organizationId, id: input.categoryId },
      });
      if (!cat) throw new NotFoundException('Expense category not found.');

      const amount = new Prisma.Decimal(input.amount).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const taxAmount = new Prisma.Decimal(input.taxAmount ?? '0').toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
      const total = amount.add(taxAmount);
      const number = await allocateExpenseNumber(tx, organizationId);

      const created = await tx.expense.create({
        data: {
          organizationId,
          number,
          categoryId: cat.id,
          vendorName: input.vendorName.trim(),
          expenseDate: new Date(`${input.expenseDate}T00:00:00.000Z`),
          amount,
          taxAmount,
          total,
          paymentMethod: input.paymentMethod,
          reference: input.reference ?? '',
          notes: input.notes ?? '',
          createdById: userId,
        },
        include: { category: { select: { name: true } } },
      });

      await this.approvals.evaluateAndRequestApprovals(tx, {
        organizationId,
        requestedById: userId,
        entityType: 'EXPENSE',
        entityId: created.id,
        entityNumber: created.number,
        metric: 'TOTAL_AMOUNT',
        value: created.total,
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.expensesCreated,
        recordType: 'expense',
        recordId: created.id,
        after: {
          number: created.number,
          category: cat.name,
          vendorName: created.vendorName,
          total: created.total.toFixed(2),
        },
      });

      return this.toDto(created);
    });
  }

  async remove(organizationId: string, userId: string, id: string): Promise<{ deleted: true }> {
    return this.transaction.runInTransaction(async (tx) => {
      const existing = await tx.expense.findFirst({ where: { organizationId, id } });
      if (!existing) throw new NotFoundException('Expense not found.');
      await tx.expense.delete({ where: { id: existing.id } });
      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.expensesDeleted,
        recordType: 'expense',
        recordId: existing.id,
        after: { number: existing.number, total: existing.total.toFixed(2) },
      });
      return { deleted: true };
    });
  }

  async getPnlReport(organizationId: string, query: PnlQueryInput): Promise<PnlReportDto> {
    const fromDate = new Date(`${query.from}T00:00:00.000Z`);
    const toDate = new Date(`${query.to}T00:00:00.000Z`);

    const [invoices, creditNotes, expenses] = await Promise.all([
      this.prisma.invoice.findMany({
        where: {
          organizationId,
          status: { in: ['ISSUED', 'PARTIALLY_PAID', 'PAID'] },
          issueDate: { gte: fromDate, lte: toDate },
        },
        select: {
          total: true,
          lines: {
            select: {
              quantity: true,
              product: { select: { purchasePrice: true } },
            },
          },
        },
      }),
      this.prisma.creditNote.findMany({
        where: {
          organizationId,
          status: 'ISSUED',
          issueDate: { gte: fromDate, lte: toDate },
        },
        select: { total: true },
      }),
      this.prisma.expense.findMany({
        where: {
          organizationId,
          expenseDate: { gte: fromDate, lte: toDate },
        },
        include: { category: { select: { name: true } } },
      }),
    ]);

    let grossRevenue = new Prisma.Decimal(0);
    let estimatedCogs = new Prisma.Decimal(0);
    for (const inv of invoices) {
      grossRevenue = grossRevenue.add(inv.total);
      for (const line of inv.lines) {
        estimatedCogs = estimatedCogs.add(roundMoney(line.quantity.mul(line.product.purchasePrice)));
      }
    }

    const totalCredits = creditNotes.reduce(
      (sum, cn) => sum.add(cn.total),
      new Prisma.Decimal(0),
    );
    const netRevenue = grossRevenue.sub(totalCredits);
    const grossProfit = netRevenue.sub(estimatedCogs);

    const byCat = new Map<string, { categoryId: string; categoryName: string; total: Prisma.Decimal }>();
    let operatingExpenses = new Prisma.Decimal(0);
    for (const exp of expenses) {
      operatingExpenses = operatingExpenses.add(exp.total);
      const entry = byCat.get(exp.categoryId);
      if (entry) entry.total = entry.total.add(exp.total);
      else byCat.set(exp.categoryId, { categoryId: exp.categoryId, categoryName: exp.category.name, total: exp.total });
    }

    const netProfit = grossProfit.sub(operatingExpenses);
    const HUNDRED = new Prisma.Decimal(100);
    const grossMarginPercent = netRevenue.gt(0)
      ? grossProfit.mul(HUNDRED).div(netRevenue).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
      : new Prisma.Decimal('0.00');
    const netMarginPercent = netRevenue.gt(0)
      ? netProfit.mul(HUNDRED).div(netRevenue).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
      : new Prisma.Decimal('0.00');

    return {
      from: query.from,
      to: query.to,
      grossRevenue: grossRevenue.toFixed(2),
      creditNotes: totalCredits.toFixed(2),
      netRevenue: netRevenue.toFixed(2),
      estimatedCogs: estimatedCogs.toFixed(2),
      grossProfit: grossProfit.toFixed(2),
      grossMarginPercent: grossMarginPercent.toFixed(2),
      operatingExpenses: operatingExpenses.toFixed(2),
      expensesByCategory: [...byCat.values()]
        .sort((a, b) => b.total.cmp(a.total))
        .map((c) => ({
          categoryId: c.categoryId,
          categoryName: c.categoryName,
          total: c.total.toFixed(2),
        })),
      netProfit: netProfit.toFixed(2),
      netMarginPercent: netMarginPercent.toFixed(2),
    };
  }

  private toDto(row: {
    id: string;
    number: string;
    categoryId: string;
    category: { name: string };
    vendorName: string;
    expenseDate: Date;
    amount: Prisma.Decimal;
    taxAmount: Prisma.Decimal;
    total: Prisma.Decimal;
    paymentMethod: string;
    reference: string;
    notes: string;
    createdAt: Date;
  }): ExpenseDto {
    return {
      id: row.id,
      number: row.number,
      categoryId: row.categoryId,
      categoryName: row.category.name,
      vendorName: row.vendorName,
      expenseDate: row.expenseDate.toISOString().slice(0, 10),
      amount: row.amount.toFixed(2),
      taxAmount: row.taxAmount.toFixed(2),
      total: row.total.toFixed(2),
      paymentMethod: row.paymentMethod as ExpensePaymentMethod,
      reference: row.reference,
      notes: row.notes,
      createdAt: row.createdAt.toISOString(),
    };
  }
}
