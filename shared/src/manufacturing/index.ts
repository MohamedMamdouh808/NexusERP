import { z } from 'zod';

export const MANUFACTURING_PERMISSIONS = {
  read: 'manufacturing.read',
  write: 'manufacturing.write',
} as const;

export const WORK_ORDER_STATUSES = ['DRAFT', 'COMPLETED', 'CANCELLED'] as const;
export type WorkOrderStatus = (typeof WORK_ORDER_STATUSES)[number];

export const bomComponentInputSchema = z
  .object({
    componentProductId: z.string().uuid('Invalid component product id.'),
    quantity: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,3})?$/, 'Quantity must have at most 3 decimal places.')
      .refine((v) => Number(v) > 0, 'Quantity must be greater than zero.'),
  })
  .strict();

export const createBomSchema = z
  .object({
    name: z.string().trim().min(1, 'BOM name is required.').max(120),
    finishedProductId: z.string().uuid('Invalid finished product id.'),
    yieldQuantity: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,3})?$/, 'Yield quantity must have at most 3 decimal places.')
      .refine((v) => Number(v) > 0, 'Yield quantity must be greater than zero.')
      .default('1'),
    notes: z.string().trim().max(400).optional().default(''),
    components: z.array(bomComponentInputSchema).min(1, 'Add at least one component.').max(50),
  })
  .strict();

export type CreateBomInput = z.infer<typeof createBomSchema>;

export const createWorkOrderSchema = z
  .object({
    bomId: z.string().uuid('Invalid BOM id.'),
    warehouseId: z.string().uuid('Invalid warehouse id.'),
    targetQuantity: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,3})?$/, 'Target quantity must have at most 3 decimal places.')
      .refine((v) => Number(v) > 0, 'Target quantity must be greater than zero.'),
    notes: z.string().trim().max(400).optional().default(''),
  })
  .strict();

export type CreateWorkOrderInput = z.infer<typeof createWorkOrderSchema>;

export const workOrderVersionSchema = z
  .object({
    version: z.number().int().min(1),
  })
  .strict();

export type WorkOrderVersionInput = z.infer<typeof workOrderVersionSchema>;

export interface BomComponentDto {
  readonly id: string;
  readonly componentProductId: string;
  readonly componentSku: string;
  readonly componentName: string;
  readonly quantity: string;
}

export interface BomDto {
  readonly id: string;
  readonly name: string;
  readonly finishedProductId: string;
  readonly finishedSku: string;
  readonly finishedName: string;
  readonly yieldQuantity: string;
  readonly notes: string;
  readonly isActive: boolean;
  readonly createdAt: string;
  readonly components: readonly BomComponentDto[];
}

export interface WorkOrderDto {
  readonly id: string;
  readonly number: string;
  readonly bomId: string;
  readonly bomName: string;
  readonly finishedProductId: string;
  readonly finishedSku: string;
  readonly finishedName: string;
  readonly warehouseId: string;
  readonly warehouseName: string;
  readonly targetQuantity: string;
  readonly status: WorkOrderStatus;
  readonly notes: string;
  readonly version: number;
  readonly completedAt: string | null;
  readonly createdAt: string;
}
