import { z } from 'zod';
import { createProductSchema } from './create-product.dto';

/** A CSV import is capped so it stays one bounded, atomic request. */
export const importProductsSchema = z.array(createProductSchema).min(1).max(100);

export type ImportProductsDto = z.infer<typeof importProductsSchema>;
