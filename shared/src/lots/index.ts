import { z } from 'zod';

export const LOTS_PERMISSIONS = {
  read: 'lots.read',
  write: 'lots.write',
} as const;

export const LOT_STATUSES = ['AVAILABLE', 'DEPLETED', 'RECALLED', 'EXPIRED'] as const;
export type LotStatus = (typeof LOT_STATUSES)[number];

export const createLotSchema = z
  .object({
    warehouseId: z.string().uuid('Invalid warehouse id.'),
    productId: z.string().uuid('Invalid product id.'),
    lotNumber: z.string().trim().min(1, 'Lot or serial number is required.').max(80),
    quantity: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,3})?$/, 'Quantity must have at most 3 decimal places.')
      .refine((v) => Number(v) > 0, 'Quantity must be greater than zero.'),
    isSerial: z.boolean().optional().default(false),
    manufactureDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD.')
      .nullable()
      .optional(),
    expiryDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD.')
      .nullable()
      .optional(),
    notes: z.string().trim().max(400).optional().default(''),
  })
  .strict();

export type CreateLotInput = z.infer<typeof createLotSchema>;

export const consumeLotSchema = z
  .object({
    quantity: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,3})?$/, 'Quantity must have at most 3 decimal places.')
      .refine((v) => Number(v) > 0, 'Quantity must be greater than zero.'),
    version: z.number().int().min(1),
  })
  .strict();

export type ConsumeLotInput = z.infer<typeof consumeLotSchema>;

export const toggleLotRecallSchema = z
  .object({
    recalled: z.boolean(),
    version: z.number().int().min(1),
  })
  .strict();

export type ToggleLotRecallInput = z.infer<typeof toggleLotRecallSchema>;

export interface InventoryLotDto {
  readonly id: string;
  readonly warehouseId: string;
  readonly warehouseName: string;
  readonly productId: string;
  readonly productSku: string;
  readonly productName: string;
  readonly lotNumber: string;
  readonly quantity: string;
  readonly isSerial: boolean;
  readonly status: LotStatus;
  readonly manufactureDate: string | null;
  readonly expiryDate: string | null;
  readonly notes: string;
  readonly version: number;
  readonly createdAt: string;
}
