import { z } from 'zod';

export const APPROVAL_PERMISSIONS = {
  read: 'approvals.read',
  manage: 'approvals.manage',
} as const;

export const APPROVAL_ENTITY_TYPES = [
  'PURCHASE_ORDER',
  'SUPPLIER_BILL',
  'EXPENSE',
  'SALES_ORDER',
  'STOCK_ADJUSTMENT',
] as const;

export type ApprovalEntityType = (typeof APPROVAL_ENTITY_TYPES)[number];

export const APPROVAL_METRICS = ['TOTAL_AMOUNT', 'DISCOUNT_PERCENT', 'ABS_QUANTITY'] as const;
export type ApprovalMetric = (typeof APPROVAL_METRICS)[number];

export const APPROVAL_STATUSES = ['PENDING', 'APPROVED', 'REJECTED'] as const;
export type ApprovalStatus = (typeof APPROVAL_STATUSES)[number];

export const upsertApprovalRuleSchema = z
  .object({
    id: z.string().uuid().optional(),
    name: z.string().trim().min(1, 'Rule name is required.').max(120),
    entityType: z.enum(APPROVAL_ENTITY_TYPES),
    metric: z.enum(APPROVAL_METRICS),
    threshold: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,2})?$/, 'Threshold must be a decimal with at most 2 decimal places.')
      .refine((v) => Number(v) >= 0, 'Threshold must not be negative.'),
    approverRoleKey: z.string().trim().min(1).max(60).default('administrator'),
    isActive: z.boolean().optional().default(true),
  })
  .strict();

export type UpsertApprovalRuleInput = z.infer<typeof upsertApprovalRuleSchema>;

export const decideApprovalSchema = z
  .object({
    decision: z.enum(['APPROVED', 'REJECTED']),
    note: z.string().trim().max(500).optional().default(''),
  })
  .strict();

export type DecideApprovalInput = z.infer<typeof decideApprovalSchema>;

export const listApprovalsSchema = z.object({
  status: z.enum(APPROVAL_STATUSES).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});

export type ListApprovalsInput = z.infer<typeof listApprovalsSchema>;

export interface ApprovalRuleDto {
  readonly id: string;
  readonly name: string;
  readonly entityType: ApprovalEntityType;
  readonly metric: ApprovalMetric;
  readonly threshold: string;
  readonly approverRoleKey: string;
  readonly isActive: boolean;
  readonly createdAt: string;
}

export interface ApprovalRequestDto {
  readonly id: string;
  readonly entityType: ApprovalEntityType;
  readonly entityId: string;
  readonly entityNumber: string;
  readonly ruleName: string;
  readonly requestedAmount: string;
  readonly status: ApprovalStatus;
  readonly requestedByEmail: string;
  readonly decidedByEmail: string | null;
  readonly decisionNote: string;
  readonly createdAt: string;
  readonly decidedAt: string | null;
}
