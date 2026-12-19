import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AUDIT_ACTIONS,
  ERROR_CODES,
  type CreateTaxRateInput,
  type TaxRateDto,
  type ToggleTaxRateInput,
  type UpdateTaxRateInput,
} from '@nexuserp/shared';

import { AppException } from '../../common/errors/all-exceptions.filter';
import { PrismaService } from '../../platform/prisma/prisma.service';
import {
  TransactionService,
  type TransactionClient,
} from '../../platform/transaction/transaction.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class TaxesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly transaction: TransactionService,
    private readonly audit: AuditService,
  ) {}

  async list(organizationId: string, includeInactive = true): Promise<TaxRateDto[]> {
    const rows = await this.prisma.taxRate.findMany({
      where: {
        organizationId,
        ...(includeInactive ? {} : { isActive: true }),
      },
      orderBy: [{ isDefault: 'desc' }, { isActive: 'desc' }, { name: 'asc' }],
    });
    return rows.map((row) => this.toDto(row));
  }

  /**
   * Resolves a map of taxRateId -> { id, rate } within the caller's transaction.
   * Rejects any tax rate belonging to another organization (404).
   */
  async resolveRatesMap(
    tx: TransactionClient,
    organizationId: string,
    taxRateIds: readonly (string | null | undefined)[],
  ): Promise<Map<string, Prisma.Decimal>> {
    const uniqueIds = [...new Set(taxRateIds.filter((id): id is string => Boolean(id)))];
    const map = new Map<string, Prisma.Decimal>();
    if (uniqueIds.length === 0) return map;

    const rows = await tx.taxRate.findMany({
      where: { organizationId, id: { in: uniqueIds } },
      select: { id: true, rate: true },
    });

    if (rows.length !== uniqueIds.length) {
      throw new NotFoundException('One or more tax rates were not found in this organization.');
    }

    for (const row of rows) {
      map.set(row.id, row.rate);
    }
    return map;
  }

  async create(
    organizationId: string,
    userId: string,
    input: CreateTaxRateInput,
  ): Promise<TaxRateDto> {
    const code = input.code.trim().toUpperCase();
    const name = input.name.trim();
    const rate = new Prisma.Decimal(input.rate);

    return this.transaction.runInTransaction(async (tx) => {
      const existing = await tx.taxRate.findFirst({
        where: { organizationId, code: { equals: code, mode: 'insensitive' } },
        select: { id: true },
      });
      if (existing) {
        throw new AppException(
          ERROR_CODES.DUPLICATE_RECORD,
          [{ field: 'code', code: 'DUPLICATE', message: `Tax rate code "${code}" already exists.` }],
          `A tax rate with code "${code}" already exists.`,
        );
      }

      if (input.isDefault) {
        await tx.taxRate.updateMany({
          where: { organizationId, isDefault: true },
          data: { isDefault: false },
        });
      }

      const created = await tx.taxRate.create({
        data: {
          organizationId,
          code,
          name,
          rate,
          isDefault: input.isDefault ?? false,
          isActive: true,
          version: 1,
        },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.taxesCreated,
        recordType: 'tax_rate',
        recordId: created.id,
        after: { code: created.code, name: created.name, rate: created.rate.toString(), isDefault: created.isDefault },
      });

      return this.toDto(created);
    });
  }

  async update(
    organizationId: string,
    userId: string,
    id: string,
    input: UpdateTaxRateInput,
  ): Promise<TaxRateDto> {
    const code = input.code.trim().toUpperCase();
    const name = input.name.trim();
    const rate = new Prisma.Decimal(input.rate);

    return this.transaction.runInTransaction(async (tx) => {
      const current = await tx.taxRate.findFirst({
        where: { organizationId, id },
      });
      if (!current) {
        throw new NotFoundException('Tax rate not found.');
      }
      if (current.version !== input.version) {
        throw new AppException(
          ERROR_CODES.STALE_VERSION,
          [{ field: 'version', code: 'STALE_VERSION', message: 'Tax rate was modified by another user.' }],
          'This tax rate has changed. Refresh and try again.',
        );
      }

      const duplicate = await tx.taxRate.findFirst({
        where: {
          organizationId,
          id: { not: id },
          code: { equals: code, mode: 'insensitive' },
        },
        select: { id: true },
      });
      if (duplicate) {
        throw new AppException(
          ERROR_CODES.DUPLICATE_RECORD,
          [{ field: 'code', code: 'DUPLICATE', message: `Tax rate code "${code}" already exists.` }],
          `A tax rate with code "${code}" already exists.`,
        );
      }

      const nextDefault = input.isDefault ?? current.isDefault;
      if (nextDefault && !current.isDefault) {
        await tx.taxRate.updateMany({
          where: { organizationId, isDefault: true, id: { not: id } },
          data: { isDefault: false },
        });
      }

      const updated = await tx.taxRate.update({
        where: { id },
        data: {
          code,
          name,
          rate,
          isDefault: nextDefault,
          version: { increment: 1 },
        },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.taxesUpdated,
        recordType: 'tax_rate',
        recordId: updated.id,
        after: { code: updated.code, name: updated.name, rate: updated.rate.toString(), isDefault: updated.isDefault },
      });

      return this.toDto(updated);
    });
  }

  async toggle(
    organizationId: string,
    userId: string,
    id: string,
    input: ToggleTaxRateInput,
  ): Promise<TaxRateDto> {
    return this.transaction.runInTransaction(async (tx) => {
      const current = await tx.taxRate.findFirst({ where: { organizationId, id } });
      if (!current) {
        throw new NotFoundException('Tax rate not found.');
      }
      if (current.version !== input.version) {
        throw new AppException(
          ERROR_CODES.STALE_VERSION,
          [{ field: 'version', code: 'STALE_VERSION', message: 'Tax rate was modified by another user.' }],
          'This tax rate has changed. Refresh and try again.',
        );
      }

      const updated = await tx.taxRate.update({
        where: { id },
        data: {
          isActive: input.isActive,
          isDefault: input.isActive ? current.isDefault : false,
          version: { increment: 1 },
        },
      });

      await this.audit.record({
        organizationId,
        userId,
        action: AUDIT_ACTIONS.taxesStatusChanged,
        recordType: 'tax_rate',
        recordId: updated.id,
        after: { isActive: updated.isActive, isDefault: updated.isDefault },
      });

      return this.toDto(updated);
    });
  }

  private toDto(row: {
    id: string;
    code: string;
    name: string;
    rate: Prisma.Decimal;
    isDefault: boolean;
    isActive: boolean;
    version: number;
    createdAt: Date;
    updatedAt: Date;
  }): TaxRateDto {
    return {
      id: row.id,
      code: row.code,
      name: row.name,
      rate: row.rate.toFixed(2).replace(/\.00$/, ''),
      isDefault: row.isDefault,
      isActive: row.isActive,
      version: row.version,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }
}
