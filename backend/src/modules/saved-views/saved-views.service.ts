import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { TransactionService } from '../../platform/transaction/transaction.service';
import { AppException } from '../../common/errors/all-exceptions.filter';
import { ERROR_CODES } from '@nexuserp/shared';

@Injectable()
export class SavedViewsService {
  constructor(private readonly transaction: TransactionService) {}

  async list(organizationId: string, userId: string, module?: string) {
    const tx = this.transaction.getClient();
    const savedViews = await tx.savedView.findMany({
      where: { organizationId, userId, ...(module ? { module } : {}) },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });
    return { savedViews };
  }

  async create(
    organizationId: string,
    userId: string,
    input: { module: string; name: string; filters?: unknown; sorting?: unknown },
  ) {
    const tx = this.transaction.getClient();
    const savedView = await tx.savedView.create({
      data: {
        organizationId,
        userId,
        module: input.module.trim(),
        name: input.name.trim(),
        filters: (input.filters ?? {}) as Prisma.InputJsonValue,
        sorting: (input.sorting ?? {}) as Prisma.InputJsonValue,
      },
    });
    return { savedView };
  }

  async update(
    organizationId: string,
    userId: string,
    id: string,
    input: { name?: string; filters?: unknown; sorting?: unknown },
  ) {
    const tx = this.transaction.getClient();
    const existing = await tx.savedView.findFirst({ where: { id, organizationId, userId } });
    if (!existing) throw new AppException(ERROR_CODES.NOT_FOUND, [], 'Saved view not found.');
    const savedView = await tx.savedView.update({
      where: { id },
      data: {
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.filters !== undefined ? { filters: input.filters as Prisma.InputJsonValue } : {}),
        ...(input.sorting !== undefined ? { sorting: input.sorting as Prisma.InputJsonValue } : {}),
      },
    });
    return { savedView };
  }

  async delete(organizationId: string, userId: string, id: string) {
    const tx = this.transaction.getClient();
    const result = await tx.savedView.deleteMany({ where: { id, organizationId, userId } });
    if (result.count !== 1)
      throw new AppException(ERROR_CODES.NOT_FOUND, [], 'Saved view not found.');
    return { deleted: true };
  }
}
