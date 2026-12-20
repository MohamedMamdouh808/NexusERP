import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import {
  AUDIT_ACTIONS,
  type CurrencyConversionDto,
  type ExchangeRateDto,
  type UpsertExchangeRateInput,
} from '@nexuserp/shared';

import { PrismaService } from '../../platform/prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

@Injectable()
export class CurrenciesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async listRates(organizationId: string): Promise<ExchangeRateDto[]> {
    const rows = await this.prisma.exchangeRate.findMany({
      where: { organizationId },
      orderBy: [{ effectiveDate: 'desc' }, { currencyCode: 'asc' }],
      take: 100,
    });
    return rows.map((r) => ({
      id: r.id,
      currencyCode: r.currencyCode,
      rateToBase: r.rateToBase.toFixed(4).replace(/(\.\d{2})00$/, '$1'),
      effectiveDate: r.effectiveDate.toISOString().slice(0, 10),
      source: r.source,
      updatedAt: r.updatedAt.toISOString(),
    }));
  }

  async upsertRate(
    organizationId: string,
    userId: string,
    input: UpsertExchangeRateInput,
  ): Promise<ExchangeRateDto> {
    const code = input.currencyCode.toUpperCase();
    const effectiveDate = new Date(`${input.effectiveDate}T00:00:00.000Z`);
    const rateToBase = new Prisma.Decimal(input.rateToBase);

    const saved = await this.prisma.exchangeRate.upsert({
      where: {
        organizationId_currencyCode_effectiveDate: {
          organizationId,
          currencyCode: code,
          effectiveDate,
        },
      },
      create: {
        organizationId,
        currencyCode: code,
        rateToBase,
        effectiveDate,
        source: 'MANUAL',
      },
      update: {
        rateToBase,
      },
    });

    await this.audit.record({
      organizationId,
      userId,
      action: AUDIT_ACTIONS.exchangeRateSaved,
      recordType: 'exchange_rate',
      recordId: saved.id,
      after: { currencyCode: code, rateToBase: rateToBase.toFixed(4), effectiveDate: input.effectiveDate },
    });

    return {
      id: saved.id,
      currencyCode: saved.currencyCode,
      rateToBase: saved.rateToBase.toFixed(4).replace(/(\.\d{2})00$/, '$1'),
      effectiveDate: saved.effectiveDate.toISOString().slice(0, 10),
      source: saved.source,
      updatedAt: saved.updatedAt.toISOString(),
    };
  }

  async removeRate(organizationId: string, id: string) {
    const row = await this.prisma.exchangeRate.findFirst({
      where: { organizationId, id },
      select: { id: true },
    });
    if (!row) throw new NotFoundException('Exchange rate not found.');
    await this.prisma.exchangeRate.delete({ where: { id: row.id } });
    return { deleted: true, id: row.id };
  }

  async convert(
    organizationId: string,
    fromCurrencyRaw: string,
    amountRaw: string,
  ): Promise<CurrencyConversionDto> {
    const org = await this.prisma.organization.findUnique({
      where: { id: organizationId },
      select: { currencyCode: true },
    });
    const baseCurrency = org?.currencyCode ?? 'USD';
    const fromCurrency = fromCurrencyRaw.trim().toUpperCase();
    const amount = /^\d+(\.\d{1,4})?$/.test(amountRaw.trim())
      ? new Prisma.Decimal(amountRaw.trim())
      : new Prisma.Decimal(0);

    if (fromCurrency === baseCurrency) {
      return {
        amount: amount.toFixed(2),
        fromCurrency,
        baseCurrency,
        rateToBase: '1.00',
        convertedAmount: amount.toFixed(2),
        effectiveDate: new Date().toISOString().slice(0, 10),
      };
    }

    const latest = await this.prisma.exchangeRate.findFirst({
      where: { organizationId, currencyCode: fromCurrency },
      orderBy: { effectiveDate: 'desc' },
    });
    if (!latest) {
      throw new NotFoundException(`No exchange rate configured for ${fromCurrency}.`);
    }

    const converted = amount.mul(latest.rateToBase).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    return {
      amount: amount.toFixed(2),
      fromCurrency,
      baseCurrency,
      rateToBase: latest.rateToBase.toFixed(4).replace(/(\.\d{2})00$/, '$1'),
      convertedAmount: converted.toFixed(2),
      effectiveDate: latest.effectiveDate.toISOString().slice(0, 10),
    };
  }
}
