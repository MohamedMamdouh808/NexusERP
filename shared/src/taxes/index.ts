import { z } from 'zod';

export const TAX_PERMISSIONS = {
  read: 'taxes.read',
  manage: 'taxes.manage',
} as const;

export const taxRatePercentSchema = z
  .string()
  .trim()
  .regex(/^\d+(\.\d{1,4})?$/, 'Tax rate must be a percentage with at most 4 decimal places.')
  .refine((v) => Number(v) >= 0 && Number(v) <= 100, 'Tax rate must be between 0 and 100.');

export const createTaxRateSchema = z
  .object({
    code: z.string().trim().min(1, 'Code is required.').max(32),
    name: z.string().trim().min(1, 'Name is required.').max(120),
    rate: taxRatePercentSchema,
    isDefault: z.boolean().optional().default(false),
  })
  .strict();

export type CreateTaxRateInput = z.infer<typeof createTaxRateSchema>;

export const updateTaxRateSchema = z
  .object({
    code: z.string().trim().min(1).max(32),
    name: z.string().trim().min(1).max(120),
    rate: taxRatePercentSchema,
    isDefault: z.boolean().optional(),
    version: z.number().int().min(1),
  })
  .strict();

export type UpdateTaxRateInput = z.infer<typeof updateTaxRateSchema>;

export const toggleTaxRateSchema = z
  .object({
    isActive: z.boolean(),
    version: z.number().int().min(1),
  })
  .strict();

export type ToggleTaxRateInput = z.infer<typeof toggleTaxRateSchema>;

export interface TaxRateDto {
  readonly id: string;
  readonly code: string;
  readonly name: string;
  readonly rate: string;
  readonly isDefault: boolean;
  readonly isActive: boolean;
  readonly version: number;
  readonly createdAt: string;
  readonly updatedAt: string;
}
