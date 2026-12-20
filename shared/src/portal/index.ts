import { z } from 'zod';

export const PORTAL_PERMISSIONS = {
  manage: 'portal.manage',
} as const;

export const createPortalTokenSchema = z
  .object({
    contactId: z.string().uuid('Invalid contact id.'),
    label: z.string().trim().max(120).optional().default('Customer portal link'),
    expiresInDays: z.number().int().min(1).max(365).optional().default(30),
  })
  .strict();

export type CreatePortalTokenInput = z.infer<typeof createPortalTokenSchema>;

export interface PortalTokenDto {
  readonly id: string;
  readonly contactId: string;
  readonly contactName: string;
  readonly label: string;
  readonly expiresAt: string;
  readonly revokedAt: string | null;
  readonly createdAt: string;
}

export interface PortalTokenCreatedDto {
  readonly token: PortalTokenDto;
  /** Raw secret token returned ONCE at creation time. */
  readonly rawToken: string;
  readonly portalPath: string;
}

export interface PublicPortalViewDto {
  readonly organizationName: string;
  readonly currencyCode: string;
  readonly contactName: string;
  readonly label: string;
  readonly quotes: readonly {
    readonly id: string;
    readonly number: string;
    readonly status: string;
    readonly quoteDate: string;
    readonly validUntil: string | null;
    readonly total: string;
  }[];
  readonly invoices: readonly {
    readonly id: string;
    readonly number: string | null;
    readonly status: string;
    readonly issueDate: string | null;
    readonly dueDate: string | null;
    readonly total: string;
  }[];
  readonly shipments: readonly {
    readonly id: string;
    readonly number: string;
    readonly orderNumber: string;
    readonly shippedAt: string;
  }[];
}
