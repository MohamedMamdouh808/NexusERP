-- Phase 2 Performance Indexes & Redundant Index Cleanup (additive migration)

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- ---------------------------------------------------------------------------
-- 1. Trigram GIN indexes for substring ILIKE '%term%' searches
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS "products_sku_trgm_idx"
  ON "products" USING GIN ("sku" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "products_name_trgm_idx"
  ON "products" USING GIN ("name" gin_trgm_ops);

CREATE INDEX IF NOT EXISTS "contacts_code_trgm_idx"
  ON "contacts" USING GIN ("code" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "contacts_name_trgm_idx"
  ON "contacts" USING GIN ("name" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "contacts_email_trgm_idx"
  ON "contacts" USING GIN ("email" gin_trgm_ops)
  WHERE "email" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "purchase_orders_number_trgm_idx"
  ON "purchase_orders" USING GIN ("number" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "sales_orders_number_trgm_idx"
  ON "sales_orders" USING GIN ("number" gin_trgm_ops);
CREATE INDEX IF NOT EXISTS "invoices_number_trgm_idx"
  ON "invoices" USING GIN ("number" gin_trgm_ops)
  WHERE "number" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "payments_number_trgm_idx"
  ON "payments" USING GIN ("number" gin_trgm_ops);

-- ---------------------------------------------------------------------------
-- 2. Missing composite created_at, audit, and retention indexes
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS "invoices_org_created_at_idx"
  ON "invoices" ("organization_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "sales_orders_org_created_at_idx"
  ON "sales_orders" ("organization_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "purchase_orders_org_created_at_idx"
  ON "purchase_orders" ("organization_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "payments_org_created_at_idx"
  ON "payments" ("organization_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "shipments_org_created_at_idx"
  ON "shipments" ("organization_id", "created_at" DESC);
CREATE INDEX IF NOT EXISTS "goods_receipts_org_created_at_idx"
  ON "goods_receipts" ("organization_id", "created_at" DESC);

CREATE INDEX IF NOT EXISTS "audit_logs_org_action_created_idx"
  ON "audit_logs" ("organizationId", "action", "createdAt" DESC);
CREATE INDEX IF NOT EXISTS "audit_logs_org_record_idx"
  ON "audit_logs" ("organizationId", "recordType", "recordId");

CREATE INDEX IF NOT EXISTS "login_attempts_email_succeeded_created_idx"
  ON "login_attempts" ("email", "succeeded", "createdAt");
CREATE INDEX IF NOT EXISTS "login_attempts_created_at_idx"
  ON "login_attempts" ("createdAt");

CREATE INDEX IF NOT EXISTS "password_reset_tokens_expires_at_idx"
  ON "password_reset_tokens" ("expires_at");
CREATE INDEX IF NOT EXISTS "invitations_open_expires_at_idx"
  ON "invitations" ("expires_at")
  WHERE "accepted_at" IS NULL AND "revoked_at" IS NULL;

-- ---------------------------------------------------------------------------
-- 3. Drop exact-duplicate & prefix-redundant indexes to reduce write/WAL overhead
-- ---------------------------------------------------------------------------
DROP INDEX IF EXISTS "invoices_org_status_due_date_idx";
DROP INDEX IF EXISTS "payments_org_payment_date_idx";
DROP INDEX IF EXISTS "payment_reversals_org_payment_idx";

DROP INDEX IF EXISTS "stock_balances_org_warehouse_idx";
DROP INDEX IF EXISTS "stock_movements_org_product_idx";
DROP INDEX IF EXISTS "stock_movements_org_warehouse_idx";
DROP INDEX IF EXISTS "purchase_order_lines_org_order_idx";
DROP INDEX IF EXISTS "sales_order_lines_org_order_idx";
DROP INDEX IF EXISTS "goods_receipt_lines_org_receipt_idx";
DROP INDEX IF EXISTS "shipment_lines_org_shipment_idx";
DROP INDEX IF EXISTS "invoice_lines_org_invoice_idx";
DROP INDEX IF EXISTS "payment_allocations_org_payment_idx";
DROP INDEX IF EXISTS "membership_roles_organizationId_membershipId_idx";
DROP INDEX IF EXISTS "saved_views_org_user_module_idx";
DROP INDEX IF EXISTS "organization_modules_organization_id_idx";
