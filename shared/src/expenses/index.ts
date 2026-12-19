import { z } from 'zod';

export const EXPENSE_PERMISSIONS = {
  read: 'expenses.read',
  write: 'expenses.write',
} as const;

export const EXPENSE_PAYMENT_METHODS = ['CASH', 'BANK_TRANSFER', 'CARD', 'OTHER'] as const;
export type ExpensePaymentMethod = (typeof EXPENSE_PAYMENT_METHODS)[number];

export const createExpenseCategorySchema = z
  .object({
    name: z.string().trim().min(1, 'Category name is required.').max(80),
  })
  .strict();

export type CreateExpenseCategoryInput = z.infer<typeof createExpenseCategorySchema>;

export const createExpenseSchema = z
  .object({
    categoryId: z.string().uuid('Invalid category id.'),
    vendorName: z.string().trim().min(1, 'Vendor or payee is required.').max(160),
    expenseDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD.'),
    amount: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,2})?$/, 'Amount must be a decimal with at most 2 decimal places.')
      .refine((v) => Number(v) > 0, 'Amount must be greater than zero.'),
    taxAmount: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,2})?$/, 'Tax amount must be a decimal with at most 2 decimal places.')
      .optional()
      .default('0.00'),
    paymentMethod: z.enum(EXPENSE_PAYMENT_METHODS).default('BANK_TRANSFER'),
    reference: z.string().trim().max(120).optional().default(''),
    notes: z.string().trim().max(1000).optional().default(''),
  })
  .strict();

export type CreateExpenseInput = z.infer<typeof createExpenseSchema>;

export const listExpensesSchema = z.object({
  search: z.string().trim().max(120).optional(),
  categoryId: z.string().uuid().optional(),
  from: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type ListExpensesInput = z.infer<typeof listExpensesSchema>;

export const pnlQuerySchema = z.object({
  from: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
  to: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export type PnlQueryInput = z.infer<typeof pnlQuerySchema>;

export interface ExpenseCategoryDto {
  readonly id: string;
  readonly name: string;
  readonly isActive: boolean;
}

export interface ExpenseDto {
  readonly id: string;
  readonly number: string;
  readonly categoryId: string;
  readonly categoryName: string;
  readonly vendorName: string;
  readonly expenseDate: string;
  readonly amount: string;
  readonly taxAmount: string;
  readonly total: string;
  readonly paymentMethod: ExpensePaymentMethod;
  readonly reference: string;
  readonly notes: string;
  readonly createdAt: string;
}

export interface PnlCategoryBreakdownDto {
  readonly categoryId: string;
  readonly categoryName: string;
  readonly total: string;
}

export interface PnlReportDto {
  readonly from: string;
  readonly to: string;
  readonly grossRevenue: string;
  readonly creditNotes: string;
  readonly netRevenue: string;
  readonly estimatedCogs: string;
  readonly grossProfit: string;
  readonly grossMarginPercent: string;
  readonly operatingExpenses: string;
  readonly expensesByCategory: readonly PnlCategoryBreakdownDto[];
  readonly netProfit: string;
  readonly netMarginPercent: string;
}
