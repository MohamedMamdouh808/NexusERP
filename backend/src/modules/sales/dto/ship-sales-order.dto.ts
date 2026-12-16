import { z } from 'zod';

/**
 * Partial shipment request. `lines` is optional; omitted lines ship the full remaining quantity.
 * Quantities are exact decimal strings, never floats; per-line `quantity` <= remaining reserved; zero rejected.
 */
export const shipLineSchema = z.object({
  salesOrderLineId: z.string().uuid('Invalid sales order line id.'),
  quantity: z.string().regex(/^\d+(\.\d{1,3})?$/, 'Quantity must be a non-negative decimal string with up to 3 places.').refine((v) => Number(v) > 0, 'Quantity must be greater than zero.'),
});

export const shipSalesOrderSchema = z.object({
  lines: z.array(shipLineSchema).max(1000).optional(),
}).strict();

export type ShipSalesOrderDto = z.infer<typeof shipSalesOrderSchema>;
export type ShipLineDto = z.infer<typeof shipLineSchema>;
