import { z } from 'zod';

export const CREDIT_NOTE_PERMISSIONS = {
  read: 'credits.read',
  issue: 'credits.issue',
} as const;

export const RETURNS_PERMISSIONS = {
  read: 'returns.read',
  process: 'returns.process',
} as const;

export const CREDIT_NOTE_STATUSES = ['DRAFT', 'ISSUED'] as const;
export type CreditNoteStatus = (typeof CREDIT_NOTE_STATUSES)[number];

export const SALES_RETURN_STATUSES = ['DRAFT', 'RECEIVED', 'CANCELLED'] as const;
export type SalesReturnStatus = (typeof SALES_RETURN_STATUSES)[number];

export const creditNoteLineInputSchema = z
  .object({
    productId: z.string().uuid('Invalid product id.'),
    quantity: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,3})?$/, 'Quantity must be a decimal with at most 3 decimal places.')
      .refine((v) => Number(v) > 0, 'Quantity must be greater than zero.'),
    unitPrice: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,4})?$/, 'Unit price must be a decimal with at most 4 decimal places.')
      .refine((v) => Number(v) >= 0, 'Unit price must not be negative.'),
    taxRateSnapshot: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,4})?$/, 'Tax rate must be a percentage with at most 4 decimal places.')
      .optional()
      .default('0'),
  })
  .strict();

export const createCreditNoteSchema = z
  .object({
    invoiceId: z.string().uuid('Invalid invoice id.'),
    reason: z.string().trim().min(1, 'Reason is required.').max(1000),
    issueImmediately: z.boolean().optional().default(true),
    lines: z.array(creditNoteLineInputSchema).min(1, 'At least one line is required.').max(100),
  })
  .strict();

export type CreateCreditNoteInput = z.infer<typeof createCreditNoteSchema>;

export const listCreditNotesSchema = z.object({
  invoiceId: z.string().uuid().optional(),
  status: z.enum(CREDIT_NOTE_STATUSES).optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type ListCreditNotesInput = z.infer<typeof listCreditNotesSchema>;

export interface CreditNoteLineDto {
  readonly id: string;
  readonly productId: string;
  readonly productSku: string;
  readonly productName: string;
  readonly quantity: string;
  readonly unitPrice: string;
  readonly taxRateSnapshot: string;
  readonly taxAmount: string;
  readonly lineTotal: string;
}

export interface CreditNoteDto {
  readonly id: string;
  readonly number: string;
  readonly invoiceId: string;
  readonly invoiceNumber: string | null;
  readonly customerId: string;
  readonly customerName: string;
  readonly salesReturnId: string | null;
  readonly status: CreditNoteStatus;
  readonly reason: string;
  readonly issueDate: string | null;
  readonly subtotal: string;
  readonly taxAmount: string;
  readonly total: string;
  readonly version: number;
  readonly createdAt: string;
  readonly lines: readonly CreditNoteLineDto[];
}

export const salesReturnLineInputSchema = z
  .object({
    productId: z.string().uuid('Invalid product id.'),
    quantity: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,3})?$/, 'Quantity must be a decimal with at most 3 decimal places.')
      .refine((v) => Number(v) > 0, 'Quantity must be greater than zero.'),
  })
  .strict();

export const createSalesReturnSchema = z
  .object({
    salesOrderId: z.string().uuid('Invalid sales order id.'),
    warehouseId: z.string().uuid('Invalid warehouse id.').optional(),
    reason: z.string().trim().min(1, 'Reason is required.').max(1000),
    notes: z.string().trim().max(1000).optional().default(''),
    receiveImmediately: z.boolean().optional().default(false),
    issueCreditNote: z.boolean().optional().default(false),
    lines: z.array(salesReturnLineInputSchema).min(1, 'At least one line is required.').max(100),
  })
  .strict();

export type CreateSalesReturnInput = z.infer<typeof createSalesReturnSchema>;

export const salesReturnActionSchema = z
  .object({
    version: z.number().int().min(1),
    issueCreditNote: z.boolean().optional().default(false),
  })
  .strict();

export type SalesReturnActionInput = z.infer<typeof salesReturnActionSchema>;

export const listSalesReturnsSchema = z.object({
  status: z.enum(SALES_RETURN_STATUSES).optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type ListSalesReturnsInput = z.infer<typeof listSalesReturnsSchema>;

export interface SalesReturnLineDto {
  readonly id: string;
  readonly productId: string;
  readonly productSku: string;
  readonly productName: string;
  readonly quantity: string;
}

export interface SalesReturnDto {
  readonly id: string;
  readonly number: string;
  readonly salesOrderId: string;
  readonly salesOrderNumber: string;
  readonly invoiceId: string | null;
  readonly creditNoteId: string | null;
  readonly customerId: string;
  readonly customerName: string;
  readonly warehouseId: string;
  readonly warehouseName: string;
  readonly status: SalesReturnStatus;
  readonly reason: string;
  readonly notes: string;
  readonly receivedAt: string | null;
  readonly version: number;
  readonly createdAt: string;
  readonly lines: readonly SalesReturnLineDto[];
}
