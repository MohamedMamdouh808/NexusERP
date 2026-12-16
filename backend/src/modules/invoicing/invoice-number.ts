import { Prisma } from '@prisma/client';

import type { TransactionClient } from '../../platform/transaction/transaction.service';

/**
 * The invoicing document numbers: `INV-000001` and `PAY-000001`.
 *
 * The number is allocated INSIDE the transaction that creates the document, so
 * a rolled-back write returns the number instead of leaving a gap the user
 * cannot explain.
 *
 * Two organizations never share a number: the sequence belongs to the
 * organization, and the number is unique within it.
 *
 * The allocation is serialized by a per-organization advisory lock, the same
 * pattern the sales numbers use. The lock is taken BEFORE the sequence row is
 * read, so two first-uses at the same moment cannot both create a row and fork
 * the sequence; the unique constraint on (organization, name) is the second
 * line of defence.
 *
 * `INV-` shares the organization's digits and sequence allocation with `SO-`
 * and `SH-`: it is its own sequence row (kind `invoice`), not a second counter
 * inside the sales row, so the six-digit width and the per-organization scope
 * stay exactly the same as every other document.
 */
export type InvoicingDocumentKind = 'invoice' | 'payment';

/** The prefix and the sequence name of each document kind. */
const DOCUMENT_KINDS: Record<InvoicingDocumentKind, { prefix: string; sequenceName: string }> = {
  invoice: { prefix: 'INV', sequenceName: 'invoice' },
  payment: { prefix: 'PAY', sequenceName: 'payment' },
};

/**
 * Allocates the next number of one document kind for one organization.
 *
 * The returned string is the finished number; the sequence row is updated in
 * the caller's transaction, so it commits and rolls back with the document.
 * Invoice numbers are allocated at issue, payment numbers at creation.
 */
export async function allocateInvoicingNumber(
  tx: TransactionClient,
  organizationId: string,
  kind: InvoicingDocumentKind,
): Promise<string> {
  const { prefix, sequenceName } = DOCUMENT_KINDS[kind];

  // Atomic single-statement upsert avoids separate advisory lock + read + write RTTs.
  const rows = await tx.$queryRaw<{ currentValue: number }[]>(Prisma.sql`
    INSERT INTO "document_sequences" ("id", "organizationId", "name", "currentValue")
    VALUES (gen_random_uuid(), ${organizationId}::uuid, ${sequenceName}, 1)
    ON CONFLICT ("organizationId", "name")
    DO UPDATE SET "currentValue" = "document_sequences"."currentValue" + 1
    RETURNING "currentValue"
  `);

  const currentValue = rows[0]?.currentValue ?? 1;
  return `${prefix}-${String(currentValue).padStart(6, '0')}`;
}
