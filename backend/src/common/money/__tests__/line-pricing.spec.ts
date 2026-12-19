import { Prisma } from '@prisma/client';
import { computePricedLine, roundMoney, sumDocumentTotals } from '../line-pricing';

describe('line-pricing (exact Prisma.Decimal HALF_UP)', () => {
  it('rounds half-up at two decimal places without floating-point drift', () => {
    expect(roundMoney(new Prisma.Decimal('10.005')).toFixed(2)).toBe('10.01');
    expect(roundMoney(new Prisma.Decimal('10.004')).toFixed(2)).toBe('10.00');
    expect(roundMoney(new Prisma.Decimal('0.1')).plus(new Prisma.Decimal('0.2')).toFixed(2)).toBe(
      '0.30',
    );
  });

  it('matches legacy gross-only behavior when discount and tax are omitted or zero', () => {
    const line = computePricedLine({
      quantity: '3.333',
      unitPrice: '10.0000',
    });

    expect(line.grossAmount.toFixed(2)).toBe('33.33');
    expect(line.discountAmount.toFixed(2)).toBe('0.00');
    expect(line.netAmount.toFixed(2)).toBe('33.33');
    expect(line.taxAmount.toFixed(2)).toBe('0.00');
    expect(line.lineTotal.toFixed(2)).toBe('33.33');
  });

  it('computes discount before tax using HALF_UP at each step', () => {
    // gross = round2(3 * 33.335) = round2(100.005) = 100.01
    // discount = round2(100.01 * 10 / 100) = round2(10.001) = 10.00
    // net = 100.01 - 10.00 = 90.01
    // tax = round2(90.01 * 14 / 100) = round2(12.6014) = 12.60
    // lineTotal = 90.01 + 12.60 = 102.61
    const line = computePricedLine({
      quantity: '3',
      unitPrice: '33.3350',
      discountPercent: '10',
      taxRatePercent: '14',
    });

    expect(line.grossAmount.toFixed(2)).toBe('100.01');
    expect(line.discountAmount.toFixed(2)).toBe('10.00');
    expect(line.netAmount.toFixed(2)).toBe('90.01');
    expect(line.taxAmount.toFixed(2)).toBe('12.60');
    expect(line.lineTotal.toFixed(2)).toBe('102.61');
  });

  it('handles 100% discount yielding zero net, tax, and total', () => {
    const line = computePricedLine({
      quantity: '2',
      unitPrice: '50.00',
      discountPercent: '100',
      taxRatePercent: '15',
    });

    expect(line.grossAmount.toFixed(2)).toBe('100.00');
    expect(line.discountAmount.toFixed(2)).toBe('100.00');
    expect(line.netAmount.toFixed(2)).toBe('0.00');
    expect(line.taxAmount.toFixed(2)).toBe('0.00');
    expect(line.lineTotal.toFixed(2)).toBe('0.00');
  });

  it('sums already-rounded line figures into document totals', () => {
    const first = computePricedLine({
      quantity: '1',
      unitPrice: '10.00',
      discountPercent: '5',
      taxRatePercent: '14',
    });
    const second = computePricedLine({
      quantity: '2',
      unitPrice: '25.55',
      discountPercent: '0',
      taxRatePercent: '14',
    });

    const totals = sumDocumentTotals([first, second]);
    // first: gross 10.00, disc 0.50, net 9.50, tax 1.33, total 10.83
    // second: gross 51.10, disc 0.00, net 51.10, tax 7.15 (7.154), total 58.25
    expect(totals.subtotal.toFixed(2)).toBe('61.10');
    expect(totals.discountAmount.toFixed(2)).toBe('0.50');
    expect(totals.taxAmount.toFixed(2)).toBe('8.48');
    expect(totals.total.toFixed(2)).toBe('69.08');
  });

  it('returns zero document totals for empty line lists', () => {
    const totals = sumDocumentTotals([]);
    expect(totals.subtotal.toFixed(2)).toBe('0.00');
    expect(totals.discountAmount.toFixed(2)).toBe('0.00');
    expect(totals.taxAmount.toFixed(2)).toBe('0.00');
    expect(totals.total.toFixed(2)).toBe('0.00');
  });
});
