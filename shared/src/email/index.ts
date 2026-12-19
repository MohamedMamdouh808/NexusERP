import { z } from 'zod';

export const EMAIL_PERMISSIONS = {
  manage: 'email.manage',
} as const;

export const queueEmailSchema = z
  .object({
    to: z.string().trim().email('Valid recipient email is required.').max(255),
    subject: z.string().trim().min(1, 'Subject is required.').max(500),
    text: z.string().trim().min(1, 'Message body is required.').max(10000),
    template: z.string().trim().min(1).max(100).optional().default('manual'),
  })
  .strict();

export type QueueEmailInput = z.infer<typeof queueEmailSchema>;

export interface EmailOutboxItemDto {
  readonly id: string;
  readonly to: string;
  readonly subject: string;
  readonly template: string;
  readonly status: string;
  readonly attempts: number;
  readonly lastError: string | null;
  readonly createdAt: string;
  readonly sentAt: string | null;
}

export interface EmailDispatchResultDto {
  readonly providerConfigured: boolean;
  readonly providerName: string;
  readonly attempted: number;
  readonly sent: number;
  readonly failed: number;
}
