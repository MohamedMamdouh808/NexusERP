import { describe, expect, it } from 'vitest';
import { formatQuantityLocalized } from '../i18n-format';

describe('formatQuantityLocalized', () => {
  it('preserves large exact quantities and localizes Arabic digits and separators', () => {
    const actual = formatQuantityLocalized('12345678901234567890.125', 'ar');
    const integer = new Intl.NumberFormat('ar', { maximumFractionDigits: 0 })
      .format(BigInt('12345678901234567890'));
    const decimal = new Intl.NumberFormat('ar')
      .formatToParts(1.1)
      .find((part) => part.type === 'decimal')?.value;
    const fraction = ['1', '2', '5']
      .map((digit) => new Intl.NumberFormat('ar', { maximumFractionDigits: 0 }).format(Number(digit)))
      .join('');

    expect(actual).toBe(`${integer}${decimal}${fraction}`);
  });

  it('formats negative English quantities without changing their value', () => {
    expect(formatQuantityLocalized('-12345.625', 'en')).toBe('-12,345.625');
  });
});
