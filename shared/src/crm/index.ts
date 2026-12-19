import { z } from 'zod';

export const CRM_PERMISSIONS = {
  read: 'crm.read',
  write: 'crm.write',
} as const;

export const CRM_STAGES = ['NEW', 'QUALIFIED', 'PROPOSAL', 'WON', 'LOST'] as const;
export type CrmStage = (typeof CRM_STAGES)[number];

export const createCrmLeadSchema = z
  .object({
    title: z.string().trim().min(1, 'Opportunity title is required.').max(160),
    companyName: z.string().trim().max(160).optional().default(''),
    contactName: z.string().trim().min(1, 'Contact name is required.').max(120),
    email: z.string().trim().email('Enter a valid email.').optional().or(z.literal('')).default(''),
    phone: z.string().trim().max(40).optional().default(''),
    stage: z.enum(CRM_STAGES).optional().default('NEW'),
    expectedValue: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,2})?$/, 'Expected value must have at most 2 decimal places.')
      .optional()
      .default('0.00'),
    expectedCloseDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD.')
      .nullable()
      .optional(),
    notes: z.string().trim().max(1000).optional().default(''),
  })
  .strict();

export type CreateCrmLeadInput = z.infer<typeof createCrmLeadSchema>;

export const updateCrmLeadStageSchema = z
  .object({
    stage: z.enum(CRM_STAGES),
    version: z.number().int().min(1),
  })
  .strict();

export type UpdateCrmLeadStageInput = z.infer<typeof updateCrmLeadStageSchema>;

export const convertCrmLeadSchema = z
  .object({
    warehouseId: z.string().uuid('Select a warehouse for the quotation.'),
    version: z.number().int().min(1),
  })
  .strict();

export type ConvertCrmLeadInput = z.infer<typeof convertCrmLeadSchema>;

export interface CrmLeadDto {
  readonly id: string;
  readonly number: string;
  readonly title: string;
  readonly companyName: string;
  readonly contactName: string;
  readonly email: string;
  readonly phone: string;
  readonly stage: CrmStage;
  readonly expectedValue: string;
  readonly expectedCloseDate: string | null;
  readonly notes: string;
  readonly convertedContactId: string | null;
  readonly convertedQuotationId: string | null;
  readonly version: number;
  readonly createdAt: string;
}

export interface CrmConvertResultDto {
  readonly lead: CrmLeadDto;
  readonly contactId: string;
  readonly quotationId: string;
  readonly quotationNumber: string;
}
