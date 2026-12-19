-- ============================================================================
-- Wave 1: Tax Profiles, Discounts, Sales Quotations, Inter-Warehouse Transfers,
--         Sales Returns (RMA), and Customer Credit Notes
-- ============================================================================

-- 1. Tax Rates ---------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "tax_rates" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "code" VARCHAR(32) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "rate" DECIMAL(6,4) NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tax_rates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "tax_rates_rate_range" CHECK ("rate" >= 0 AND "rate" <= 100),
    CONSTRAINT "tax_rates_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id")
      ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "tax_rates_org_code_key" ON "tax_rates"("organization_id", "code");
CREATE UNIQUE INDEX IF NOT EXISTS "tax_rates_organization_id_id_key" ON "tax_rates"("organization_id", "id");
CREATE INDEX IF NOT EXISTS "tax_rates_org_active_idx" ON "tax_rates"("organization_id", "is_active");

-- 2. Backward-compatible tax & discount columns on existing documents --------
ALTER TABLE "purchase_orders"
    ADD COLUMN IF NOT EXISTS "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "discount_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0;

UPDATE "purchase_orders" SET "subtotal" = "total" WHERE "subtotal" = 0 AND "total" <> 0;

ALTER TABLE "purchase_order_lines"
    ADD COLUMN IF NOT EXISTS "discount_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "tax_rate_id" UUID,
    ADD COLUMN IF NOT EXISTS "tax_rate_snapshot" DECIMAL(6,4) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0;

ALTER TABLE "sales_orders"
    ADD COLUMN IF NOT EXISTS "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "discount_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0;

UPDATE "sales_orders" SET "subtotal" = "total" WHERE "subtotal" = 0 AND "total" <> 0;

ALTER TABLE "sales_order_lines"
    ADD COLUMN IF NOT EXISTS "discount_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "tax_rate_id" UUID,
    ADD COLUMN IF NOT EXISTS "tax_rate_snapshot" DECIMAL(6,4) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0;

ALTER TABLE "invoices"
    ADD COLUMN IF NOT EXISTS "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "discount_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- Briefly suspend invoices_immutability trigger ONLY to backfill subtotal = total for legacy rows.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE t.tgname = 'invoices_immutability'
      AND c.relname = 'invoices'
      AND n.nspname = current_schema()
  ) THEN
    EXECUTE 'ALTER TABLE "invoices" DISABLE TRIGGER "invoices_immutability"';
    UPDATE "invoices" SET "subtotal" = "total" WHERE "subtotal" = 0 AND "total" <> 0;
    EXECUTE 'ALTER TABLE "invoices" ENABLE TRIGGER "invoices_immutability"';
  ELSE
    UPDATE "invoices" SET "subtotal" = "total" WHERE "subtotal" = 0 AND "total" <> 0;
  END IF;
END $$;

ALTER TABLE "invoice_lines"
    ADD COLUMN IF NOT EXISTS "discount_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "tax_rate_snapshot" DECIMAL(6,4) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0;

-- 3. Extend stock_movements_type_known CHECK constraint ----------------------
ALTER TABLE "stock_movements" DROP CONSTRAINT IF EXISTS "stock_movements_type_known";
ALTER TABLE "stock_movements"
    ADD CONSTRAINT "stock_movements_type_known"
    CHECK ("type" IN ('RECEIPT', 'SHIPMENT', 'ADJUSTMENT', 'TRANSFER_OUT', 'TRANSFER_IN', 'RETURN_IN'));

-- 4. Sales Quotations --------------------------------------------------------
CREATE TABLE IF NOT EXISTS "quotations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "number" VARCHAR(32) NOT NULL,
    "customer_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
    "quote_date" DATE NOT NULL,
    "valid_until" DATE,
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "converted_sales_order_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quotations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "quotations_status_known"
      CHECK ("status" IN ('DRAFT', 'SENT', 'ACCEPTED', 'REJECTED', 'EXPIRED', 'CONVERTED')),
    CONSTRAINT "quotations_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "quotations_org_customer_fkey"
      FOREIGN KEY ("organization_id", "customer_id") REFERENCES "contacts"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "quotations_org_warehouse_fkey"
      FOREIGN KEY ("organization_id", "warehouse_id") REFERENCES "warehouses"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "quotations_created_by_fkey"
      FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "quotations_org_number_key" ON "quotations"("organization_id", "number");
CREATE UNIQUE INDEX IF NOT EXISTS "quotations_organization_id_id_key" ON "quotations"("organization_id", "id");
CREATE INDEX IF NOT EXISTS "quotations_org_status_date_idx" ON "quotations"("organization_id", "status", "quote_date");
CREATE INDEX IF NOT EXISTS "quotations_org_customer_idx" ON "quotations"("organization_id", "customer_id");

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'quotations_org_converted_so_fkey') THEN
    ALTER TABLE "quotations"
      ADD CONSTRAINT "quotations_org_converted_so_fkey"
      FOREIGN KEY ("organization_id", "converted_sales_order_id")
      REFERENCES "sales_orders"("organization_id", "id") ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS "quotation_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "quotation_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit_price" DECIMAL(14,4) NOT NULL,
    "discount_percent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "tax_rate_id" UUID,
    "tax_rate_snapshot" DECIMAL(6,4) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "line_total" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "quotation_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "quotation_lines_qty_positive" CHECK ("quantity" > 0),
    CONSTRAINT "quotation_lines_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "quotation_lines_org_quote_fkey"
      FOREIGN KEY ("organization_id", "quotation_id") REFERENCES "quotations"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "quotation_lines_org_product_fkey"
      FOREIGN KEY ("organization_id", "product_id") REFERENCES "products"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "quotation_lines_org_quote_product_key" ON "quotation_lines"("organization_id", "quotation_id", "product_id");
CREATE INDEX IF NOT EXISTS "quotation_lines_org_quote_idx" ON "quotation_lines"("organization_id", "quotation_id");

-- 5. Inter-Warehouse Stock Transfers -----------------------------------------
CREATE TABLE IF NOT EXISTS "stock_transfers" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "number" VARCHAR(32) NOT NULL,
    "source_warehouse_id" UUID NOT NULL,
    "destination_warehouse_id" UUID NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
    "notes" VARCHAR(500) NOT NULL DEFAULT '',
    "dispatched_at" TIMESTAMPTZ(6),
    "dispatched_by" UUID,
    "received_at" TIMESTAMPTZ(6),
    "received_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_transfers_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "stock_transfers_status_known"
      CHECK ("status" IN ('DRAFT', 'IN_TRANSIT', 'RECEIVED', 'CANCELLED')),
    CONSTRAINT "stock_transfers_distinct_warehouses"
      CHECK ("source_warehouse_id" <> "destination_warehouse_id"),
    CONSTRAINT "stock_transfers_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "stock_transfers_org_source_fkey"
      FOREIGN KEY ("organization_id", "source_warehouse_id") REFERENCES "warehouses"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "stock_transfers_org_dest_fkey"
      FOREIGN KEY ("organization_id", "destination_warehouse_id") REFERENCES "warehouses"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "stock_transfers_created_by_fkey"
      FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "stock_transfers_dispatched_by_fkey"
      FOREIGN KEY ("dispatched_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "stock_transfers_received_by_fkey"
      FOREIGN KEY ("received_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "stock_transfers_org_number_key" ON "stock_transfers"("organization_id", "number");
CREATE UNIQUE INDEX IF NOT EXISTS "stock_transfers_organization_id_id_key" ON "stock_transfers"("organization_id", "id");
CREATE INDEX IF NOT EXISTS "stock_transfers_org_status_created_idx" ON "stock_transfers"("organization_id", "status", "created_at");

CREATE TABLE IF NOT EXISTS "stock_transfer_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "stock_transfer_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_transfer_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "stock_transfer_lines_qty_positive" CHECK ("quantity" > 0),
    CONSTRAINT "stock_transfer_lines_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "stock_transfer_lines_org_transfer_fkey"
      FOREIGN KEY ("organization_id", "stock_transfer_id") REFERENCES "stock_transfers"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "stock_transfer_lines_org_product_fkey"
      FOREIGN KEY ("organization_id", "product_id") REFERENCES "products"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "stock_transfer_lines_org_transfer_product_key" ON "stock_transfer_lines"("organization_id", "stock_transfer_id", "product_id");
CREATE INDEX IF NOT EXISTS "stock_transfer_lines_org_transfer_idx" ON "stock_transfer_lines"("organization_id", "stock_transfer_id");

-- 6. Sales Returns (RMA) -----------------------------------------------------
CREATE TABLE IF NOT EXISTS "sales_returns" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "number" VARCHAR(32) NOT NULL,
    "sales_order_id" UUID NOT NULL,
    "invoice_id" UUID,
    "customer_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
    "reason" VARCHAR(1000) NOT NULL,
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "received_at" TIMESTAMPTZ(6),
    "received_by" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_returns_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "sales_returns_status_known"
      CHECK ("status" IN ('DRAFT', 'RECEIVED', 'CANCELLED')),
    CONSTRAINT "sales_returns_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "sales_returns_org_so_fkey"
      FOREIGN KEY ("organization_id", "sales_order_id") REFERENCES "sales_orders"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "sales_returns_org_invoice_fkey"
      FOREIGN KEY ("organization_id", "invoice_id") REFERENCES "invoices"("organization_id", "id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "sales_returns_org_customer_fkey"
      FOREIGN KEY ("organization_id", "customer_id") REFERENCES "contacts"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "sales_returns_org_warehouse_fkey"
      FOREIGN KEY ("organization_id", "warehouse_id") REFERENCES "warehouses"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "sales_returns_created_by_fkey"
      FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "sales_returns_received_by_fkey"
      FOREIGN KEY ("received_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "sales_returns_org_number_key" ON "sales_returns"("organization_id", "number");
CREATE UNIQUE INDEX IF NOT EXISTS "sales_returns_organization_id_id_key" ON "sales_returns"("organization_id", "id");
CREATE INDEX IF NOT EXISTS "sales_returns_org_status_created_idx" ON "sales_returns"("organization_id", "status", "created_at");

CREATE TABLE IF NOT EXISTS "sales_return_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "sales_return_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sales_return_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "sales_return_lines_qty_positive" CHECK ("quantity" > 0),
    CONSTRAINT "sales_return_lines_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "sales_return_lines_org_return_fkey"
      FOREIGN KEY ("organization_id", "sales_return_id") REFERENCES "sales_returns"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "sales_return_lines_org_product_fkey"
      FOREIGN KEY ("organization_id", "product_id") REFERENCES "products"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "sales_return_lines_org_return_product_key" ON "sales_return_lines"("organization_id", "sales_return_id", "product_id");
CREATE INDEX IF NOT EXISTS "sales_return_lines_org_return_idx" ON "sales_return_lines"("organization_id", "sales_return_id");

-- 7. Credit Notes ------------------------------------------------------------
CREATE TABLE IF NOT EXISTS "credit_notes" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "number" VARCHAR(32) NOT NULL,
    "invoice_id" UUID NOT NULL,
    "customer_id" UUID NOT NULL,
    "sales_return_id" UUID,
    "status" VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
    "reason" VARCHAR(1000) NOT NULL,
    "issue_date" DATE,
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "issued_by" UUID,
    "issued_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_notes_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "credit_notes_status_known"
      CHECK ("status" IN ('DRAFT', 'ISSUED')),
    CONSTRAINT "credit_notes_total_nonneg" CHECK ("total" >= 0),
    CONSTRAINT "credit_notes_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "credit_notes_org_invoice_fkey"
      FOREIGN KEY ("organization_id", "invoice_id") REFERENCES "invoices"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "credit_notes_org_customer_fkey"
      FOREIGN KEY ("organization_id", "customer_id") REFERENCES "contacts"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "credit_notes_org_return_fkey"
      FOREIGN KEY ("organization_id", "sales_return_id") REFERENCES "sales_returns"("organization_id", "id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "credit_notes_created_by_fkey"
      FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "credit_notes_issued_by_fkey"
      FOREIGN KEY ("issued_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "credit_notes_org_number_key" ON "credit_notes"("organization_id", "number");
CREATE UNIQUE INDEX IF NOT EXISTS "credit_notes_organization_id_id_key" ON "credit_notes"("organization_id", "id");
CREATE INDEX IF NOT EXISTS "credit_notes_org_invoice_idx" ON "credit_notes"("organization_id", "invoice_id");
CREATE INDEX IF NOT EXISTS "credit_notes_org_status_idx" ON "credit_notes"("organization_id", "status");

CREATE TABLE IF NOT EXISTS "credit_note_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "credit_note_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit_price" DECIMAL(14,4) NOT NULL,
    "tax_rate_snapshot" DECIMAL(6,4) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "line_total" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "credit_note_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "credit_note_lines_qty_positive" CHECK ("quantity" > 0),
    CONSTRAINT "credit_note_lines_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "credit_note_lines_org_cn_fkey"
      FOREIGN KEY ("organization_id", "credit_note_id") REFERENCES "credit_notes"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "credit_note_lines_org_product_fkey"
      FOREIGN KEY ("organization_id", "product_id") REFERENCES "products"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "credit_note_lines_org_cn_product_key" ON "credit_note_lines"("organization_id", "credit_note_id", "product_id");
CREATE INDEX IF NOT EXISTS "credit_note_lines_org_cn_idx" ON "credit_note_lines"("organization_id", "credit_note_id");

-- 8. Refresh invoice_balances view to deduct ISSUED credit notes -------------
CREATE OR REPLACE VIEW "invoice_balances" AS
WITH alloc AS (
  SELECT
    a."organization_id",
    a."invoice_id",
    SUM(a."amount") FILTER (WHERE r."id" IS NULL)::numeric(14,2) AS "allocated"
  FROM "payment_allocations" a
  LEFT JOIN "payment_reversals" r
    ON r."organization_id" = a."organization_id"
   AND r."payment_id" = a."payment_id"
  GROUP BY a."organization_id", a."invoice_id"
),
cred AS (
  SELECT
    c."organization_id",
    c."invoice_id",
    SUM(c."total")::numeric(14,2) AS "credited"
  FROM "credit_notes" c
  WHERE c."status" = 'ISSUED'
  GROUP BY c."organization_id", c."invoice_id"
)
SELECT
  i."organization_id" AS "organization_id",
  i."id" AS "invoice_id",
  i."total" AS "total",
  COALESCE(alloc."allocated", 0)::numeric(14,2) AS "allocated",
  (i."total" - COALESCE(alloc."allocated", 0) - COALESCE(cred."credited", 0))::numeric(14,2) AS "balance",
  (
    i."due_date" IS NOT NULL
    AND i."due_date" < (now() AT TIME ZONE 'UTC')::date
    AND (i."total" - COALESCE(alloc."allocated", 0) - COALESCE(cred."credited", 0)) > 0
  ) AS "is_overdue",
  COALESCE(cred."credited", 0)::numeric(14,2) AS "credited"
FROM "invoices" i
LEFT JOIN alloc ON alloc."organization_id" = i."organization_id" AND alloc."invoice_id" = i."id"
LEFT JOIN cred  ON cred."organization_id"  = i."organization_id" AND cred."invoice_id"  = i."id";

-- 9. Seed & backfill Wave 1 permissions --------------------------------------
INSERT INTO "permissions" ("id", "code", "module", "description")
VALUES
  (gen_random_uuid(), 'taxes.read', 'settings', 'View configured tax rates'),
  (gen_random_uuid(), 'taxes.manage', 'settings', 'Create, edit and manage organization tax rates'),
  (gen_random_uuid(), 'quotes.read', 'sales', 'View sales quotations'),
  (gen_random_uuid(), 'quotes.write', 'sales', 'Create, edit and update sales quotations'),
  (gen_random_uuid(), 'quotes.convert', 'sales', 'Convert accepted quotations to sales orders'),
  (gen_random_uuid(), 'transfers.read', 'inventory', 'View inter-warehouse stock transfers'),
  (gen_random_uuid(), 'transfers.write', 'inventory', 'Create, dispatch and cancel stock transfers'),
  (gen_random_uuid(), 'transfers.receive', 'inventory', 'Receive dispatched stock transfers'),
  (gen_random_uuid(), 'credits.read', 'invoices', 'View customer credit notes'),
  (gen_random_uuid(), 'credits.issue', 'invoices', 'Create and issue credit notes against invoices'),
  (gen_random_uuid(), 'returns.read', 'sales', 'View sales returns (RMA)'),
  (gen_random_uuid(), 'returns.process', 'sales', 'Create, receive and cancel sales returns')
ON CONFLICT ("code") DO NOTHING;

-- Administrator template & existing org Administrator roles get all Wave 1 permissions
INSERT INTO "role_template_permissions" ("roleTemplateId", "permissionId")
SELECT rt."id", p."id"
FROM "role_templates" rt
CROSS JOIN "permissions" p
WHERE rt."key" = 'administrator'
  AND p."code" IN (
    'taxes.read', 'taxes.manage',
    'quotes.read', 'quotes.write', 'quotes.convert',
    'transfers.read', 'transfers.write', 'transfers.receive',
    'credits.read', 'credits.issue',
    'returns.read', 'returns.process'
  )
ON CONFLICT ("roleTemplateId", "permissionId") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
CROSS JOIN "permissions" p
WHERE LOWER(r."name") = 'administrator'
  AND p."code" IN (
    'taxes.read', 'taxes.manage',
    'quotes.read', 'quotes.write', 'quotes.convert',
    'transfers.read', 'transfers.write', 'transfers.receive',
    'credits.read', 'credits.issue',
    'returns.read', 'returns.process'
  )
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- Manager template & existing Manager roles get operational Wave 1 permissions (all except taxes.manage)
INSERT INTO "role_template_permissions" ("roleTemplateId", "permissionId")
SELECT rt."id", p."id"
FROM "role_templates" rt
CROSS JOIN "permissions" p
WHERE rt."key" = 'manager'
  AND p."code" IN (
    'taxes.read',
    'quotes.read', 'quotes.write', 'quotes.convert',
    'transfers.read', 'transfers.write', 'transfers.receive',
    'credits.read', 'credits.issue',
    'returns.read', 'returns.process'
  )
ON CONFLICT ("roleTemplateId", "permissionId") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
CROSS JOIN "permissions" p
WHERE LOWER(r."name") = 'manager'
  AND p."code" IN (
    'taxes.read',
    'quotes.read', 'quotes.write', 'quotes.convert',
    'transfers.read', 'transfers.write', 'transfers.receive',
    'credits.read', 'credits.issue',
    'returns.read', 'returns.process'
  )
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- Sales template & existing Sales roles
INSERT INTO "role_template_permissions" ("roleTemplateId", "permissionId")
SELECT rt."id", p."id"
FROM "role_templates" rt
CROSS JOIN "permissions" p
WHERE rt."key" = 'sales'
  AND p."code" IN ('taxes.read', 'quotes.read', 'quotes.write', 'quotes.convert', 'returns.read', 'credits.read')
ON CONFLICT ("roleTemplateId", "permissionId") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
CROSS JOIN "permissions" p
WHERE LOWER(r."name") = 'sales'
  AND p."code" IN ('taxes.read', 'quotes.read', 'quotes.write', 'quotes.convert', 'returns.read', 'credits.read')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- Inventory template & existing Inventory roles
INSERT INTO "role_template_permissions" ("roleTemplateId", "permissionId")
SELECT rt."id", p."id"
FROM "role_templates" rt
CROSS JOIN "permissions" p
WHERE rt."key" = 'inventory'
  AND p."code" IN ('transfers.read', 'transfers.write', 'transfers.receive', 'returns.read', 'returns.process')
ON CONFLICT ("roleTemplateId", "permissionId") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
CROSS JOIN "permissions" p
WHERE LOWER(r."name") = 'inventory'
  AND p."code" IN ('transfers.read', 'transfers.write', 'transfers.receive', 'returns.read', 'returns.process')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
