-- Feature 020 Phase 4: partial shipments. Exact decimal; no floats; shipped <= ordered; no applied migration edited.
ALTER TABLE "sales_order_lines" ADD COLUMN "shipped_quantity" NUMERIC(14,3) NOT NULL DEFAULT 0;
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_shipped_nonnegative" CHECK ("shipped_quantity" >= 0);
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_shipped_lte_ordered" CHECK ("shipped_quantity" <= "quantity");
-- PARTIALLY_SHIPPED is an order status in addition to DRAFT/CONFIRMED/SHIPPED/CANCELLED; no enum, VARCHAR.
