import { z } from 'zod';

export const PRICELIST_PERMISSIONS = {
  read: 'pricelists.read',
  manage: 'pricelists.manage',
} as const;

export const priceListItemInputSchema = z
  .object({
    productId: z.string().uuid('Invalid product id.'),
    minQuantity: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,3})?$/, 'Minimum quantity must have at most 3 decimal places.')
      .refine((v) => Number(v) > 0, 'Minimum quantity must be greater than zero.')
      .default('1'),
    unitPrice: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,4})?$/, 'Unit price must have at most 4 decimal places.')
      .refine((v) => Number(v) >= 0, 'Unit price must not be negative.'),
  })
  .strict();

export const createPriceListSchema = z
  .object({
    name: z.string().trim().min(1, 'Name is required.').max(120),
    description: z.string().trim().max(400).optional().default(''),
    isDefault: z.boolean().optional().default(false),
    items: z.array(priceListItemInputSchema).max(200).optional().default([]),
  })
  .strict();

export type CreatePriceListInput = z.infer<typeof createPriceListSchema>;

export const upsertPriceListItemSchema = z
  .object({
    productId: z.string().uuid('Invalid product id.'),
    minQuantity: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,3})?$/, 'Minimum quantity must have at most 3 decimal places.')
      .refine((v) => Number(v) > 0, 'Minimum quantity must be greater than zero.')
      .default('1'),
    unitPrice: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,4})?$/, 'Unit price must have at most 4 decimal places.')
      .refine((v) => Number(v) >= 0, 'Unit price must not be negative.'),
  })
  .strict();

export type UpsertPriceListItemInput = z.infer<typeof upsertPriceListItemSchema>;

export const assignContactPriceListSchema = z
  .object({
    priceListId: z.string().uuid('Invalid price list id.').nullable(),
  })
  .strict();

export type AssignContactPriceListInput = z.infer<typeof assignContactPriceListSchema>;

export interface PriceListItemDto {
  readonly id: string;
  readonly productId: string;
  readonly productSku: string;
  readonly productName: string;
  readonly minQuantity: string;
  readonly unitPrice: string;
}

export interface PriceListDto {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly isDefault: boolean;
  readonly isActive: boolean;
  readonly createdAt: string;
  readonly items: readonly PriceListItemDto[];
}
