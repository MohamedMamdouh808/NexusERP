-- Widen Wave 1 tax & discount percentage columns to approved Constitution Principle IV precisions:
--   Decimal(14,2) for discount percentages
--   Decimal(14,4) for tax rates and snapshots
-- Note: CHECK constraints (0..100) remain intact; PostgreSQL widens NUMERIC(p,s) cleanly.

ALTER TABLE "purchase_order_lines"
  ALTER COLUMN "discount_percent" TYPE NUMERIC(14,2),
  ALTER COLUMN "tax_rate_snapshot" TYPE NUMERIC(14,4);

ALTER TABLE "sales_order_lines"
  ALTER COLUMN "discount_percent" TYPE NUMERIC(14,2),
  ALTER COLUMN "tax_rate_snapshot" TYPE NUMERIC(14,4);

ALTER TABLE "invoice_lines"
  ALTER COLUMN "discount_percent" TYPE NUMERIC(14,2),
  ALTER COLUMN "tax_rate_snapshot" TYPE NUMERIC(14,4);

ALTER TABLE "tax_rates"
  ALTER COLUMN "rate" TYPE NUMERIC(14,4);

ALTER TABLE "quotation_lines"
  ALTER COLUMN "discount_percent" TYPE NUMERIC(14,2),
  ALTER COLUMN "tax_rate_snapshot" TYPE NUMERIC(14,4);

ALTER TABLE "credit_note_lines"
  ALTER COLUMN "tax_rate_snapshot" TYPE NUMERIC(14,4);
