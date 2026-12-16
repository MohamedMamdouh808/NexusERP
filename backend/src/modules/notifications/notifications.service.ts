import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { TransactionService } from '../../platform/transaction/transaction.service';
import { AppException } from '../../common/errors/all-exceptions.filter';
import { ERROR_CODES } from '@nexuserp/shared';

@Injectable()
export class NotificationsService {
  constructor(private readonly transaction: TransactionService) {}

  async list(organizationId: string, userId: string, page = 1, pageSize = 25) {
    const tx = this.transaction.getClient();
    const safePage = Math.max(1, page);
    const safeSize = Math.min(100, Math.max(1, pageSize));
    const [items, counts] = await Promise.all([
      tx.notification.findMany({
        where: { organizationId, userId },
        orderBy: { createdAt: 'desc' },
        skip: (safePage - 1) * safeSize,
        take: safeSize,
      }),
      tx.$queryRaw<Array<{ total: number; unreadCount: number }>>(Prisma.sql`
        SELECT
          COUNT(*)::int AS "total",
          COUNT(*) FILTER (WHERE "read_at" IS NULL AND "dismissed_at" IS NULL)::int AS "unreadCount"
        FROM "notifications"
        WHERE "organization_id" = ${organizationId}::uuid
          AND "user_id" = ${userId}::uuid
      `),
    ]);
    const total = counts[0]?.total ?? 0;
    const unreadCount = counts[0]?.unreadCount ?? 0;
    return { items, unreadCount, total, page: safePage, pageSize: safeSize };
  }

  async unreadCount(organizationId: string, userId: string) {
    const tx = this.transaction.getClient();
    const unreadCount = await tx.notification.count({
      where: { organizationId, userId, readAt: null, dismissedAt: null },
    });
    return { unreadCount };
  }

  async markRead(organizationId: string, userId: string, id: string) {
    const tx = this.transaction.getClient();
    const result = await tx.notification.updateMany({
      where: { id, organizationId, userId },
      data: { readAt: new Date() },
    });
    if (result.count !== 1)
      throw new AppException(ERROR_CODES.NOT_FOUND, [], 'Notification not found.');
    return { read: true };
  }

  async readAll(organizationId: string, userId: string) {
    const tx = this.transaction.getClient();
    const result = await tx.notification.updateMany({
      where: { organizationId, userId, readAt: null },
      data: { readAt: new Date() },
    });
    return { read: result.count };
  }

  async dismiss(organizationId: string, userId: string, id: string) {
    const tx = this.transaction.getClient();
    const result = await tx.notification.updateMany({
      where: { id, organizationId, userId },
      data: { dismissedAt: new Date(), readAt: new Date() },
    });
    if (result.count !== 1)
      throw new AppException(ERROR_CODES.NOT_FOUND, [], 'Notification not found.');
    return { dismissed: true };
  }

  /** Create a notification in the caller's transaction. No secrets. Permission filtering is caller's responsibility. */
  async create(params: {
    organizationId: string;
    userId: string;
    type: string;
    title: string;
    body?: string | null;
    recordType?: string | null;
    recordId?: string | null;
  }) {
    const tx = this.transaction.getClient();
    return tx.notification.create({
      data: {
        organizationId: params.organizationId,
        userId: params.userId,
        type: params.type,
        title: params.title,
        body: params.body ?? null,
        recordType: params.recordType ?? null,
        recordId: params.recordId ?? null,
      },
    });
  }
}
