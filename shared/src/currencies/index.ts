/**
 * Supported organization currency codes.
 *
 * Currency is a three-letter ISO 4217 code used for display only. v1 performs no
 * conversion — every price, total and report figure uses the organization's code
 * from the session. The organization's currency is immutable once any order or
 * invoice exists (currency lock).
 */
export type CurrencyCode =
  | 'USD'
  | 'EUR'
  | 'GBP'
  | 'EGP'
  | 'SAR'
  | 'AED'
  | 'KWD'
  | 'QAR'
  | 'JOD';

export const SUPPORTED_CURRENCIES: readonly CurrencyCode[] = [
  'USD',
  'EUR',
  'GBP',
  'EGP',
  'SAR',
  'AED',
  'KWD',
  'QAR',
  'JOD',
];

/** Registration default when no currency is supplied. */
export const DEFAULT_CURRENCY: CurrencyCode = 'USD';

export function isSupportedCurrency(code: string): code is CurrencyCode {
  return SUPPORTED_CURRENCIES.includes(code as CurrencyCode);
}

import { z } from 'zod';

export const CURRENCY_PERMISSIONS = {
  read: 'currencies.read',
  manage: 'currencies.manage',
} as const;

export const upsertExchangeRateSchema = z
  .object({
    currencyCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'Currency code must be a 3-letter ISO 4217 code.'),
    rateToBase: z
      .string()
      .trim()
      .regex(/^\d+(\.\d{1,4})?$/, 'Exchange rate must have at most 4 decimal places.')
      .refine((v) => Number(v) > 0, 'Exchange rate must be greater than zero.'),
    effectiveDate: z
      .string()
      .trim()
      .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD.'),
  })
  .strict();

export type UpsertExchangeRateInput = z.infer<typeof upsertExchangeRateSchema>;

export interface ExchangeRateDto {
  readonly id: string;
  readonly currencyCode: string;
  readonly rateToBase: string;
  readonly effectiveDate: string;
  readonly source: string;
  readonly updatedAt: string;
}

export interface CurrencyConversionDto {
  readonly amount: string;
  readonly fromCurrency: string;
  readonly baseCurrency: string;
  readonly rateToBase: string;
  readonly convertedAmount: string;
  readonly effectiveDate: string;
}
