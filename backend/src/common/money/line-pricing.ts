import { Prisma } from '@prisma/client';

/**
 * Exact decimal line-pricing calculator using `Prisma.Decimal` (HALF_UP).
 * Zero JavaScript floats are ever used for money, discounts, or taxes
 * (Constitution Principle IV).
 *
 * Formulas per line:
 *   gross     = round2(quantity * unitPrice)
 *   discount  = round2(gross * discountPercent / 100)
 *   net       = gross - discount
 *   tax       = round2(net * taxRatePercent / 100)
 *   lineTotal = net + tax
 *
 * When discountPercent = 0 and taxRatePercent = 0, gross = net = lineTotal,
 * matching legacy orders and invoices bit-for-bit.
 */
export interface PricedLineInput {
  readonly quantity: string | Prisma.Decimal;
  readonly unitPrice: string | Prisma.Decimal;
  readonly discountPercent?: string | Prisma.Decimal | null;
  readonly taxRatePercent?: string | Prisma.Decimal | null;
}

export interface PricedLineResult {
  readonly quantity: Prisma.Decimal;
  readonly unitPrice: Prisma.Decimal;
  readonly discountPercent: Prisma.Decimal;
  readonly taxRatePercent: Prisma.Decimal;
  readonly grossAmount: Prisma.Decimal;
  readonly discountAmount: Prisma.Decimal;
  readonly netAmount: Prisma.Decimal;
  readonly taxAmount: Prisma.Decimal;
  readonly lineTotal: Prisma.Decimal;
}

export interface DocumentTotalsResult {
  readonly subtotal: Prisma.Decimal;
  readonly discountAmount: Prisma.Decimal;
  readonly taxAmount: Prisma.Decimal;
  readonly total: Prisma.Decimal;
}

const HUNDRED = new Prisma.Decimal(100);
const ZERO_2 = new Prisma.Decimal('0.00');

export function roundMoney(value: Prisma.Decimal): Prisma.Decimal {
  return value.toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
}

export function computePricedLine(input: PricedLineInput): PricedLineResult {
  const quantity = new Prisma.Decimal(input.quantity);
  const unitPrice = new Prisma.Decimal(input.unitPrice);
  const discountPercent =
    input.discountPercent !== null && input.discountPercent !== undefined && String(input.discountPercent).trim() !== ''
      ? new Prisma.Decimal(input.discountPercent)
      : new Prisma.Decimal(0);
  const taxRatePercent =
    input.taxRatePercent !== null && input.taxRatePercent !== undefined && String(input.taxRatePercent).trim() !== ''
      ? new Prisma.Decimal(input.taxRatePercent)
      : new Prisma.Decimal(0);

  const grossAmount = roundMoney(quantity.mul(unitPrice));
  const discountAmount = discountPercent.isZero()
    ? ZERO_2
    : roundMoney(grossAmount.mul(discountPercent).div(HUNDRED));
  const netAmount = grossAmount.sub(discountAmount);
  const taxAmount = taxRatePercent.isZero()
    ? ZERO_2
    : roundMoney(netAmount.mul(taxRatePercent).div(HUNDRED));
  const lineTotal = netAmount.add(taxAmount);

  return {
    quantity,
    unitPrice,
    discountPercent,
    taxRatePercent,
    grossAmount,
    discountAmount,
    netAmount,
    taxAmount,
    lineTotal,
  };
}

export function sumDocumentTotals(lines: readonly PricedLineResult[]): DocumentTotalsResult {
  let subtotal = ZERO_2;
  let discountAmount = ZERO_2;
  let taxAmount = ZERO_2;
  let total = ZERO_2;

  for (const line of lines) {
    subtotal = subtotal.add(line.grossAmount);
    discountAmount = discountAmount.add(line.discountAmount);
    taxAmount = taxAmount.add(line.taxAmount);
    total = total.add(line.lineTotal);
  }

  return { subtotal, discountAmount, taxAmount, total };
}
