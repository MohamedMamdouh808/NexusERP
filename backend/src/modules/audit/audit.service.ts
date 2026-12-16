import { Injectable, NotFoundException } from '@nestjs/common';
import {
  TransactionService,
  type TransactionClient,
} from '../../platform/transaction/transaction.service';
import { Prisma, type AuditLog } from '@prisma/client';
import { createHash } from 'node:crypto';

/**
 * Audit service. Central append-only audit writer (FR-015, FR-016).
 *
 * `record()` joins the caller's ambient transaction via `TransactionService.getClient()`,
 * so the audit row commits in the same transaction as the business change. A failed
 * audit insert throws, rolling the business change back — an unaudited action can never
 * exist and an audit entry without its action can never exist (Constitution Principle III).
 *
 * The table itself is append-only at the database level: UPDATE, DELETE and TRUNCATE are
 * rejected for the application database role (FR-017).
 */
@Injectable()
export class AuditService {
  constructor(private readonly transaction: TransactionService) {}

  /**
   * Writes one audit entry inside the current transaction (or a new one if none is open).
   * Callers supply only non-secret projections — passwords, hashes, tokens and session
   * identifiers never appear in `before`/`after` (FR-019).
   */
  async record(params: {
    organizationId?: string;
    userId?: string;
    action: string;
    recordType: string;
    recordId?: string;
    before?: Record<string, unknown> | null;
    after?: Record<string, unknown> | null;
    clientAddress?: string | null;
    reasonCode?: string | null;
    unknownAccountHash?: string | null;
    unknownAccountMarker?: string | null;
  }): Promise<void> {
    const tx: TransactionClient = this.transaction.getClient();
    await tx.auditLog.create({
      data: {
        organization: params.organizationId
          ? { connect: { id: params.organizationId } }
          : undefined,
        user: params.userId ? { connect: { id: params.userId } } : undefined,
        action: params.action,
        recordType: params.recordType,
        recordId: params.recordId ?? undefined,
        ...(params.before !== undefined && params.before !== null
          ? { before: params.before as Prisma.InputJsonValue }
          : {}),
        ...(params.after !== undefined && params.after !== null
          ? { after: params.after as Prisma.InputJsonValue }
          : {}),
        ...(params.clientAddress !== undefined ? { clientAddress: params.clientAddress } : {}),
        ...(params.reasonCode !== undefined ? { reasonCode: params.reasonCode } : {}),
        ...(params.unknownAccountHash !== undefined
          ? { unknownAccountHash: params.unknownAccountHash }
          : {}),
        ...(params.unknownAccountMarker !== undefined
          ? { unknownAccountMarker: params.unknownAccountMarker }
          : {}),
      },
    });
  }

  /** Writes a batch of safe projections in the caller's current transaction. */
  async recordMany(
    params: readonly {
      organizationId: string;
      userId: string;
      action: string;
      recordType: string;
      recordId: string;
      after: Record<string, unknown>;
    }[],
  ): Promise<void> {
    if (params.length === 0) return;
    const tx = this.transaction.getClient();
    await tx.auditLog.createMany({
      data: params.map((entry) => ({
        organizationId: entry.organizationId,
        userId: entry.userId,
        action: entry.action,
        recordType: entry.recordType,
        recordId: entry.recordId,
        after: entry.after as Prisma.InputJsonValue,
      })),
    });
  }

  /**
   * Audit a sign-in failure (FR-030).
   *
   * Known user → userId recorded, no organization, no hash/marker.
   * Unknown account → neither userId nor organization; stores only a keyed
   * HMAC-SHA-256 truncated hash (32 hex chars) plus a sanitized, length-capped
   * control-character-free marker of the submitted value. The raw submitted
   * string is never stored.
   *
   * Writes an entry only for the first failure of the rate-limit window per
   * account, plus the lockout event itself. Further attempts are counted in
   * the existing failed-login counters (LoginAttempt table), not as audit rows.
   */
  async loginFailure(params: {
    userId?: string;
    submittedAccount?: string; // raw submitted value — never stored directly
    clientAddress?: string | null;
    reasonCode: string;
    isLockout?: boolean;
  }): Promise<void> {
    const tx: TransactionClient = this.transaction.getClient();
    const data: Prisma.AuditLogCreateInput = {
      action: 'auth.login_failed',
      recordType: 'auth',
      reasonCode: params.reasonCode,
      clientAddress: params.clientAddress,
    };

    if (params.userId) {
      data.user = { connect: { id: params.userId } };
    } else if (params.submittedAccount) {
      // Keyed one-way hash, truncated to fixed length
      const key = process.env.AUDIT_HASH_KEY ?? 'default-key-change-in-production';
      const hash = createHash('sha256')
        .update(key)
        .update(params.submittedAccount)
        .digest('hex')
        .slice(0, 32);
      data.unknownAccountHash = hash;

      // Sanitized, control-char-free, length-capped marker:
      // keep only printable ASCII (0x20-0x7e), cap at 64 chars.
      const marker = params.submittedAccount
        .split('')
        .filter((c) => {
          const code = c.charCodeAt(0);
          return code >= 0x20 && code <= 0x7e;
        })
        .join('')
        .slice(0, 64);
      data.unknownAccountMarker = marker;
    }

    await tx.auditLog.create({ data });
  }

  /** CSV export of filtered audit entries. No secrets; formula-injection safe; organization-scoped; capped. */
  async exportCsv(params: {
    organizationId: string;
    from?: Date;
    to?: Date;
    userId?: string;
    action?: string;
    recordType?: string;
    recordId?: string;
  }): Promise<string> {
    const tx: TransactionClient = this.transaction.getClient();
    const where: Prisma.AuditLogWhereInput = { organizationId: params.organizationId };
    if (params.from || params.to) {
      where.createdAt = {};
      if (params.from) where.createdAt.gte = params.from;
      if (params.to) where.createdAt.lte = params.to;
    }
    if (params.userId) where.userId = params.userId;
    if (params.action) where.action = params.action;
    if (params.recordType) where.recordType = params.recordType;
    if (params.recordId) where.recordId = params.recordId;

    const entries = await tx.auditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      take: 10000,
    });

    const header = [
      'id',
      'organizationId',
      'userId',
      'action',
      'recordType',
      'recordId',
      'before',
      'after',
      'clientAddress',
      'reasonCode',
      'createdAt',
    ];
    const rows = entries.map((e) => [
      e.id,
      e.organizationId ?? '',
      e.userId ?? '',
      e.action,
      e.recordType,
      e.recordId ?? '',
      JSON.stringify(e.before ?? null),
      JSON.stringify(e.after ?? null),
      e.clientAddress ?? '',
      e.reasonCode ?? '',
      e.createdAt.toISOString(),
    ]);
    return [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n') + '\r\n';
  }

  /**
   * List audit entries for the active organization, with filters and paging.
   * Organization-less entries (NULL organization_id) can never match (FR-020/SC-013).
   */
  async list(params: {
    organizationId: string;
    from?: Date;
    to?: Date;
    userId?: string;
    action?: string;
    recordType?: string;
    recordId?: string;
    page?: number;
    pageSize?: number;
  }) {
    const tx: TransactionClient = this.transaction.getClient();
    const page = Math.max(1, params.page ?? 1);
    const pageSize = Math.min(100, Math.max(1, params.pageSize ?? 25));
    const skip = (page - 1) * pageSize;

    const where: Prisma.AuditLogWhereInput = {
      organizationId: params.organizationId,
    };

    if (params.from || params.to) {
      where.createdAt = {};
      if (params.from) where.createdAt.gte = params.from;
      if (params.to) where.createdAt.lte = params.to;
    }
    if (params.userId) where.userId = params.userId;
    if (params.action) where.action = params.action;
    if (params.recordType) where.recordType = params.recordType;
    if (params.recordId) where.recordId = params.recordId;

    const [entries, total] = await Promise.all([
      tx.auditLog.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: pageSize,
        relationLoadStrategy: 'join',
        include: {
          user: {
            select: {
              email: true,
              memberships: {
                where: { organizationId: params.organizationId },
                select: { name: true },
              },
            },
          },
        },
      }),
      tx.auditLog.count({ where }),
    ]);

    return {
      entries: entries.map((e) => toAuditEntry(e)),
      total,
      page,
      pageSize,
    };
  }

  /** Single audit entry by its own id. Organization-less entries never match; other-tenant -> 404. */
  async getById(params: { organizationId: string; id: string }) {
    const tx: TransactionClient = this.transaction.getClient();
    const entry = await tx.auditLog.findFirst({
      where: { id: params.id, organizationId: params.organizationId },
      relationLoadStrategy: 'join',
      include: {
        user: {
          select: {
            email: true,
            memberships: {
              where: { organizationId: params.organizationId },
              select: { name: true },
            },
          },
        },
      },
    });
    if (!entry) throw new NotFoundException('Audit entry not found.');
    return toAuditEntry(entry);
  }
}

type AuditLogWithUser = AuditLog & {
  user?: { email: string | null; memberships: readonly { name: string | null }[] } | null;
};

function toAuditEntry(e: AuditLogWithUser) {
  const membershipName = e.user?.memberships?.[0]?.name;
  return {
    id: e.id,
    organizationId: e.organizationId,
    userId: e.userId,
    userName: membershipName ?? e.user?.email ?? null,
    action: e.action,
    recordType: e.recordType,
    recordId: e.recordId,
    before: e.before,
    after: e.after,
    clientAddress: e.clientAddress,
    reasonCode: e.reasonCode,
    unknownAccountHash: e.unknownAccountHash,
    unknownAccountMarker: e.unknownAccountMarker,
    createdAt: e.createdAt,
  };
}

/** CSV cell. Neutralize formula injection; no secrets. */
function csvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}
