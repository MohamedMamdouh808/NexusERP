import { z } from 'zod';

export const POS_PERMISSIONS = {
  read: 'pos.read',
  sell: 'pos.sell',
} as const;

export const POS_PAYMENT_METHODS = ['CASH', 'CARD', 'BANK_TRANSFER', 'SPLIT'] as const;
export type PosPaymentMethod = (typeof POS_PAYMENT_METHODS)[number];

export const posCartLineInputSchema = z
  .object({
    productId: z.string().uuid('Invalid product id.'),
    quantity: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,3})?$/, 'Quantity must have at most 3 decimal places.')
      .refine((v) => Number(v) > 0, 'Quantity must be greater than zero.'),
    unitPrice: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,4})?$/, 'Unit price must have at most 4 decimal places.')
      .refine((v) => Number(v) >= 0, 'Unit price must not be negative.'),
    discountPercent: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,2})?$/, 'Discount must have at most 2 decimal places.')
      .refine((v) => Number(v) >= 0 && Number(v) <= 100, 'Discount must be between 0 and 100.')
      .optional()
      .default('0'),
    taxRateId: z.string().uuid('Invalid tax rate id.').nullable().optional(),
  })
  .strict();

export const createPosSaleSchema = z
  .object({
    warehouseId: z.string().uuid('Invalid warehouse id.'),
    customerId: z.string().uuid('Invalid customer id.').nullable().optional(),
    paymentMethod: z.enum(POS_PAYMENT_METHODS).default('CASH'),
    cashTendered: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,2})?$/, 'Cash tendered must have at most 2 decimal places.')
      .optional()
      .default('0'),
    notes: z.string().trim().max(500).optional().default(''),
    lines: z.array(posCartLineInputSchema).min(1, 'Cart must contain at least one item.').max(100),
  })
  .strict();

export type CreatePosSaleInput = z.infer<typeof createPosSaleSchema>;

export interface PosSaleLineDto {
  readonly id: string;
  readonly productId: string;
  readonly productSku: string;
  readonly productName: string;
  readonly quantity: string;
  readonly unitPrice: string;
  readonly discountPercent: string;
  readonly taxRateSnapshot: string;
  readonly taxAmount: string;
  readonly lineTotal: string;
}

export interface PosSaleDto {
  readonly id: string;
  readonly number: string;
  readonly warehouseId: string;
  readonly warehouseName: string;
  readonly customerId: string | null;
  readonly customerName: string | null;
  readonly paymentMethod: PosPaymentMethod;
  readonly cashTendered: string;
  readonly changeDue: string;
  readonly subtotal: string;
  readonly discountAmount: string;
  readonly taxAmount: string;
  readonly total: string;
  readonly notes: string;
  readonly createdAt: string;
  readonly lines: readonly PosSaleLineDto[];
}
