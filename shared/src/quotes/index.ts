import { z } from 'zod';

export const QUOTE_PERMISSIONS = {
  read: 'quotes.read',
  write: 'quotes.write',
  convert: 'quotes.convert',
} as const;

export const QUOTATION_STATUSES = [
  'DRAFT',
  'SENT',
  'ACCEPTED',
  'REJECTED',
  'EXPIRED',
  'CONVERTED',
] as const;

export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];

export const quotationLineInputSchema = z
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
    discountPercent: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,2})?$/, 'Discount must be a percentage with at most 2 decimal places.')
      .refine((v) => Number(v) >= 0 && Number(v) <= 100, 'Discount must be between 0 and 100.')
      .optional()
      .default('0'),
    taxRateId: z.string().uuid('Invalid tax rate id.').nullable().optional(),
  })
  .strict();

const quotationBodySchema = z
  .object({
    customerId: z.string().uuid('Invalid customer id.'),
    warehouseId: z.string().uuid('Invalid warehouse id.'),
    quoteDate: z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'Quote date must be YYYY-MM-DD.'),
    validUntil: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Valid until date must be YYYY-MM-DD.')
      .nullable()
      .optional(),
    notes: z.string().trim().max(1000).optional().default(''),
    lines: z.array(quotationLineInputSchema).max(100).default([]),
  })
  .strict();

export const createQuotationSchema = quotationBodySchema.refine(
  (v) => !v.validUntil || v.validUntil >= v.quoteDate,
  { message: 'Valid until date must not precede quote date.', path: ['validUntil'] },
);

export type CreateQuotationInput = z.infer<typeof createQuotationSchema>;

export const updateQuotationSchema = quotationBodySchema
  .extend({ version: z.number().int().min(1) })
  .refine(
    (v) => !v.validUntil || v.validUntil >= v.quoteDate,
    { message: 'Valid until date must not precede quote date.', path: ['validUntil'] },
  );

export type UpdateQuotationInput = z.infer<typeof updateQuotationSchema>;

export const quotationStatusActionSchema = z
  .object({
    status: z.enum(['SENT', 'ACCEPTED', 'REJECTED']),
    version: z.number().int().min(1),
  })
  .strict();

export type QuotationStatusActionInput = z.infer<typeof quotationStatusActionSchema>;

export const quotationVersionActionSchema = z
  .object({ version: z.number().int().min(1) })
  .strict();

export type QuotationVersionActionInput = z.infer<typeof quotationVersionActionSchema>;

export const listQuotationsSchema = z.object({
  search: z.string().trim().max(120).optional(),
  status: z.enum(QUOTATION_STATUSES).optional(),
  customerId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type ListQuotationsInput = z.infer<typeof listQuotationsSchema>;

export interface QuotationLineDto {
  readonly id: string;
  readonly productId: string;
  readonly productSku: string;
  readonly productName: string;
  readonly unitAbbreviation: string;
  readonly quantity: string;
  readonly unitPrice: string;
  readonly discountPercent: string;
  readonly taxRateId: string | null;
  readonly taxRateSnapshot: string;
  readonly taxAmount: string;
  readonly lineTotal: string;
}

export interface QuotationRowDto {
  readonly id: string;
  readonly number: string;
  readonly customerId: string;
  readonly customerName: string;
  readonly warehouseId: string;
  readonly warehouseName: string;
  readonly status: QuotationStatus;
  readonly quoteDate: string;
  readonly validUntil: string | null;
  readonly subtotal: string;
  readonly discountAmount: string;
  readonly taxAmount: string;
  readonly total: string;
  readonly convertedSalesOrderId: string | null;
  readonly version: number;
  readonly createdAt: string;
}

export interface QuotationDetailDto extends QuotationRowDto {
  readonly notes: string;
  readonly lines: readonly QuotationLineDto[];
}
