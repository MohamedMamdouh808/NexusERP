-- Wave 3: Price Lists, CRM Pipeline, Point of Sale

-- 1. Price Lists & Volume-Break Items ----------------------------------------
CREATE TABLE IF NOT EXISTS "price_lists" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "description" VARCHAR(400) NOT NULL DEFAULT '',
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "price_lists_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "price_lists_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "price_lists_org_name_key" ON "price_lists"("organization_id", "name");
CREATE UNIQUE INDEX IF NOT EXISTS "price_lists_organization_id_id_key" ON "price_lists"("organization_id", "id");
CREATE INDEX IF NOT EXISTS "price_lists_org_active_idx" ON "price_lists"("organization_id", "is_active");

CREATE TABLE IF NOT EXISTS "price_list_items" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "price_list_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "min_quantity" DECIMAL(14,3) NOT NULL DEFAULT 1,
    "unit_price" DECIMAL(14,4) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "price_list_items_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "price_list_items_min_qty_pos" CHECK ("min_quantity" > 0),
    CONSTRAINT "price_list_items_price_nonneg" CHECK ("unit_price" >= 0),
    CONSTRAINT "price_list_items_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "price_list_items_org_list_fkey"
      FOREIGN KEY ("organization_id", "price_list_id") REFERENCES "price_lists"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "price_list_items_org_product_fkey"
      FOREIGN KEY ("organization_id", "product_id") REFERENCES "products"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "price_list_items_org_list_prod_qty_key"
  ON "price_list_items"("organization_id", "price_list_id", "product_id", "min_quantity");
CREATE INDEX IF NOT EXISTS "price_list_items_org_list_idx" ON "price_list_items"("organization_id", "price_list_id");
CREATE INDEX IF NOT EXISTS "price_list_items_org_product_idx" ON "price_list_items"("organization_id", "product_id");

-- Add nullable price_list_id on contacts
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'contacts' AND column_name = 'price_list_id'
  ) THEN
    ALTER TABLE "contacts" ADD COLUMN "price_list_id" UUID;
  END IF;
END $$;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'contacts_org_price_list_fkey'
  ) THEN
    ALTER TABLE "contacts"
      ADD CONSTRAINT "contacts_org_price_list_fkey"
      FOREIGN KEY ("organization_id", "price_list_id")
      REFERENCES "price_lists"("organization_id", "id")
      ON DELETE SET NULL ON UPDATE CASCADE;
  END IF;
END $$;

-- 2. CRM Leads & Opportunities -----------------------------------------------
CREATE TABLE IF NOT EXISTS "crm_leads" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "number" VARCHAR(32) NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "company_name" VARCHAR(160) NOT NULL DEFAULT '',
    "contact_name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(255) NOT NULL DEFAULT '',
    "phone" VARCHAR(40) NOT NULL DEFAULT '',
    "stage" VARCHAR(24) NOT NULL DEFAULT 'NEW',
    "expected_value" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "expected_close_date" DATE,
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "converted_contact_id" UUID,
    "converted_quotation_id" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "crm_leads_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "crm_leads_stage_known" CHECK ("stage" IN ('NEW', 'QUALIFIED', 'PROPOSAL', 'WON', 'LOST')),
    CONSTRAINT "crm_leads_value_nonneg" CHECK ("expected_value" >= 0),
    CONSTRAINT "crm_leads_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "crm_leads_org_contact_fkey"
      FOREIGN KEY ("organization_id", "converted_contact_id") REFERENCES "contacts"("organization_id", "id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "crm_leads_org_quote_fkey"
      FOREIGN KEY ("organization_id", "converted_quotation_id") REFERENCES "quotations"("organization_id", "id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "crm_leads_created_by_fkey"
      FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "crm_leads_org_number_key" ON "crm_leads"("organization_id", "number");
CREATE UNIQUE INDEX IF NOT EXISTS "crm_leads_organization_id_id_key" ON "crm_leads"("organization_id", "id");
CREATE INDEX IF NOT EXISTS "crm_leads_org_stage_created_idx" ON "crm_leads"("organization_id", "stage", "created_at");

-- 3. Point of Sale (Counter Checkout) ----------------------------------------
CREATE TABLE IF NOT EXISTS "pos_sales" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "number" VARCHAR(32) NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "customer_id" UUID,
    "payment_method" VARCHAR(24) NOT NULL DEFAULT 'CASH',
    "cash_tendered" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "change_due" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "discount_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "notes" VARCHAR(500) NOT NULL DEFAULT '',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_sales_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pos_sales_method_known" CHECK ("payment_method" IN ('CASH', 'CARD', 'BANK_TRANSFER', 'SPLIT')),
    CONSTRAINT "pos_sales_totals_nonneg" CHECK ("subtotal" >= 0 AND "discount_amount" >= 0 AND "tax_amount" >= 0 AND "total" >= 0 AND "cash_tendered" >= 0 AND "change_due" >= 0),
    CONSTRAINT "pos_sales_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "pos_sales_org_warehouse_fkey"
      FOREIGN KEY ("organization_id", "warehouse_id") REFERENCES "warehouses"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "pos_sales_org_customer_fkey"
      FOREIGN KEY ("organization_id", "customer_id") REFERENCES "contacts"("organization_id", "id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "pos_sales_created_by_fkey"
      FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "pos_sales_org_number_key" ON "pos_sales"("organization_id", "number");
CREATE UNIQUE INDEX IF NOT EXISTS "pos_sales_organization_id_id_key" ON "pos_sales"("organization_id", "id");
CREATE INDEX IF NOT EXISTS "pos_sales_org_created_idx" ON "pos_sales"("organization_id", "created_at");

CREATE TABLE IF NOT EXISTS "pos_sale_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "pos_sale_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit_price" DECIMAL(14,4) NOT NULL,
    "discount_percent" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "tax_rate_snapshot" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "line_total" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pos_sale_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "pos_sale_lines_qty_pos" CHECK ("quantity" > 0),
    CONSTRAINT "pos_sale_lines_price_nonneg" CHECK ("unit_price" >= 0 AND "discount_percent" >= 0 AND "discount_percent" <= 100),
    CONSTRAINT "pos_sale_lines_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "pos_sale_lines_org_sale_fkey"
      FOREIGN KEY ("organization_id", "pos_sale_id") REFERENCES "pos_sales"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "pos_sale_lines_org_product_fkey"
      FOREIGN KEY ("organization_id", "product_id") REFERENCES "products"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "pos_sale_lines_org_sale_idx" ON "pos_sale_lines"("organization_id", "pos_sale_id");

-- 4. Seed & backfill Wave 3 permissions --------------------------------------
INSERT INTO "permissions" ("id", "code", "module", "description")
VALUES
  (gen_random_uuid(), 'pos.read',          'sales',    'View Point of Sale receipts and history'),
  (gen_random_uuid(), 'pos.sell',          'sales',    'Process Point of Sale counter checkouts'),
  (gen_random_uuid(), 'crm.read',          'contacts', 'View CRM leads and opportunity pipeline'),
  (gen_random_uuid(), 'crm.write',         'contacts', 'Create, update and convert CRM leads'),
  (gen_random_uuid(), 'pricelists.read',   'products', 'View customer price lists and volume breaks'),
  (gen_random_uuid(), 'pricelists.manage', 'products', 'Create and manage price lists and customer assignments')
ON CONFLICT ("code") DO NOTHING;

-- Administrator template & existing Administrator roles get all Wave 3 permissions
INSERT INTO "role_template_permissions" ("roleTemplateId", "permissionId")
SELECT rt."id", p."id"
FROM "role_templates" rt
CROSS JOIN "permissions" p
WHERE rt."key" = 'administrator'
  AND p."code" IN ('pos.read', 'pos.sell', 'crm.read', 'crm.write', 'pricelists.read', 'pricelists.manage')
ON CONFLICT ("roleTemplateId", "permissionId") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
CROSS JOIN "permissions" p
WHERE LOWER(r."name") = 'administrator'
  AND p."code" IN ('pos.read', 'pos.sell', 'crm.read', 'crm.write', 'pricelists.read', 'pricelists.manage')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- Manager template & existing Manager roles get operational Wave 3 permissions
INSERT INTO "role_template_permissions" ("roleTemplateId", "permissionId")
SELECT rt."id", p."id"
FROM "role_templates" rt
CROSS JOIN "permissions" p
WHERE rt."key" = 'manager'
  AND p."code" IN ('pos.read', 'pos.sell', 'crm.read', 'crm.write', 'pricelists.read')
ON CONFLICT ("roleTemplateId", "permissionId") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
CROSS JOIN "permissions" p
WHERE LOWER(r."name") = 'manager'
  AND p."code" IN ('pos.read', 'pos.sell', 'crm.read', 'crm.write', 'pricelists.read')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- Sales template & existing Sales roles get POS, CRM, and read price lists
INSERT INTO "role_template_permissions" ("roleTemplateId", "permissionId")
SELECT rt."id", p."id"
FROM "role_templates" rt
CROSS JOIN "permissions" p
WHERE rt."key" = 'sales'
  AND p."code" IN ('pos.read', 'pos.sell', 'crm.read', 'crm.write', 'pricelists.read')
ON CONFLICT ("roleTemplateId", "permissionId") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
CROSS JOIN "permissions" p
WHERE LOWER(r."name") = 'sales'
  AND p."code" IN ('pos.read', 'pos.sell', 'crm.read', 'crm.write', 'pricelists.read')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
