import { z } from 'zod';

export const TRANSFER_PERMISSIONS = {
  read: 'transfers.read',
  write: 'transfers.write',
  receive: 'transfers.receive',
} as const;

export const STOCK_TRANSFER_STATUSES = [
  'DRAFT',
  'IN_TRANSIT',
  'RECEIVED',
  'CANCELLED',
] as const;

export type StockTransferStatus = (typeof STOCK_TRANSFER_STATUSES)[number];

export const stockTransferLineInputSchema = z
  .object({
    productId: z.string().uuid('Invalid product id.'),
    quantity: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,3})?$/, 'Quantity must be a decimal with at most 3 decimal places.')
      .refine((v) => Number(v) > 0, 'Quantity must be greater than zero.'),
  })
  .strict();

export const createStockTransferSchema = z
  .object({
    sourceWarehouseId: z.string().uuid('Invalid source warehouse id.'),
    destinationWarehouseId: z.string().uuid('Invalid destination warehouse id.'),
    notes: z.string().trim().max(500).optional().default(''),
    lines: z.array(stockTransferLineInputSchema).min(1, 'At least one line is required.').max(100),
  })
  .strict()
  .refine((v) => v.sourceWarehouseId !== v.destinationWarehouseId, {
    message: 'Source and destination warehouses must be different.',
    path: ['destinationWarehouseId'],
  });

export type CreateStockTransferInput = z.infer<typeof createStockTransferSchema>;

export const transferVersionActionSchema = z
  .object({ version: z.number().int().min(1) })
  .strict();

export type TransferVersionActionInput = z.infer<typeof transferVersionActionSchema>;

export const listStockTransfersSchema = z.object({
  status: z.enum(STOCK_TRANSFER_STATUSES).optional(),
  search: z.string().trim().max(120).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type ListStockTransfersInput = z.infer<typeof listStockTransfersSchema>;

export interface StockTransferLineDto {
  readonly id: string;
  readonly productId: string;
  readonly productSku: string;
  readonly productName: string;
  readonly quantity: string;
}

export interface StockTransferDto {
  readonly id: string;
  readonly number: string;
  readonly sourceWarehouseId: string;
  readonly sourceWarehouseName: string;
  readonly destinationWarehouseId: string;
  readonly destinationWarehouseName: string;
  readonly status: StockTransferStatus;
  readonly notes: string;
  readonly dispatchedAt: string | null;
  readonly receivedAt: string | null;
  readonly version: number;
  readonly createdAt: string;
  readonly lines: readonly StockTransferLineDto[];
}
