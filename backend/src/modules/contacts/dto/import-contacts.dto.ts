import { z } from 'zod';

const importContactSchema = z.object({
  name: z.string().trim().min(1).max(255),
  email: z.string().trim().email().max(255).optional().or(z.literal('')),
  phone: z.string().trim().max(64).optional(),
  isCustomer: z.boolean(),
  isSupplier: z.boolean(),
  addressLine1: z.string().trim().max(255).optional(),
  addressLine2: z.string().trim().max(255).optional(),
  city: z.string().trim().max(100).optional(),
  region: z.string().trim().max(100).optional(),
  postalCode: z.string().trim().max(32).optional(),
  country: z.string().trim().max(100).optional(),
}).strict().refine((row) => row.isCustomer || row.isSupplier, {
  message: 'At least one contact role must be selected.',
});

export const importContactsSchema = z.array(importContactSchema).min(1).max(100);
export type ImportContactsDto = z.infer<typeof importContactsSchema>;
