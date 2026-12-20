-- Wave 4: Lots/Serials, Light Manufacturing (BOM/Work Orders), Multi-Currency, Portal

-- 1. Inventory Lots, Serial Numbers & Expiry ---------------------------------
CREATE TABLE IF NOT EXISTS "inventory_lots" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "product_id" UUID NOT NULL,
    "lot_number" VARCHAR(80) NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "is_serial" BOOLEAN NOT NULL DEFAULT false,
    "status" VARCHAR(24) NOT NULL DEFAULT 'AVAILABLE',
    "manufacture_date" DATE,
    "expiry_date" DATE,
    "notes" VARCHAR(400) NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_lots_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "inventory_lots_qty_nonneg" CHECK ("quantity" >= 0),
    CONSTRAINT "inventory_lots_status_known" CHECK ("status" IN ('AVAILABLE', 'DEPLETED', 'RECALLED', 'EXPIRED')),
    CONSTRAINT "inventory_lots_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "inventory_lots_org_warehouse_fkey"
      FOREIGN KEY ("organization_id", "warehouse_id") REFERENCES "warehouses"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "inventory_lots_org_product_fkey"
      FOREIGN KEY ("organization_id", "product_id") REFERENCES "products"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "inventory_lots_org_wh_prod_lot_key"
  ON "inventory_lots"("organization_id", "warehouse_id", "product_id", "lot_number");
CREATE INDEX IF NOT EXISTS "inventory_lots_org_expiry_idx" ON "inventory_lots"("organization_id", "expiry_date");
CREATE INDEX IF NOT EXISTS "inventory_lots_org_status_idx" ON "inventory_lots"("organization_id", "status");

-- 2. Light Manufacturing: BOMs, Components & Work Orders ---------------------
CREATE TABLE IF NOT EXISTS "boms" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "finished_product_id" UUID NOT NULL,
    "yield_quantity" DECIMAL(14,3) NOT NULL DEFAULT 1,
    "notes" VARCHAR(400) NOT NULL DEFAULT '',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "boms_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "boms_yield_pos" CHECK ("yield_quantity" > 0),
    CONSTRAINT "boms_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "boms_org_finished_product_fkey"
      FOREIGN KEY ("organization_id", "finished_product_id") REFERENCES "products"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "boms_org_name_key" ON "boms"("organization_id", "name");
CREATE UNIQUE INDEX IF NOT EXISTS "boms_organization_id_id_key" ON "boms"("organization_id", "id");

CREATE TABLE IF NOT EXISTS "bom_components" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "bom_id" UUID NOT NULL,
    "component_product_id" UUID NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "bom_components_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "bom_components_qty_pos" CHECK ("quantity" > 0),
    CONSTRAINT "bom_components_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "bom_components_org_bom_fkey"
      FOREIGN KEY ("organization_id", "bom_id") REFERENCES "boms"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "bom_components_org_product_fkey"
      FOREIGN KEY ("organization_id", "component_product_id") REFERENCES "products"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "bom_components_org_bom_prod_key"
  ON "bom_components"("organization_id", "bom_id", "component_product_id");

CREATE TABLE IF NOT EXISTS "work_orders" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "number" VARCHAR(32) NOT NULL,
    "bom_id" UUID NOT NULL,
    "warehouse_id" UUID NOT NULL,
    "target_quantity" DECIMAL(14,3) NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
    "notes" VARCHAR(400) NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,
    "completed_at" TIMESTAMPTZ(6),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "work_orders_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "work_orders_target_qty_pos" CHECK ("target_quantity" > 0),
    CONSTRAINT "work_orders_status_known" CHECK ("status" IN ('DRAFT', 'COMPLETED', 'CANCELLED')),
    CONSTRAINT "work_orders_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "work_orders_org_bom_fkey"
      FOREIGN KEY ("organization_id", "bom_id") REFERENCES "boms"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "work_orders_org_warehouse_fkey"
      FOREIGN KEY ("organization_id", "warehouse_id") REFERENCES "warehouses"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "work_orders_created_by_fkey"
      FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "work_orders_org_number_key" ON "work_orders"("organization_id", "number");
CREATE INDEX IF NOT EXISTS "work_orders_org_status_created_idx" ON "work_orders"("organization_id", "status", "created_at");

-- 3. Multi-Currency Exchange Rates -------------------------------------------
CREATE TABLE IF NOT EXISTS "exchange_rates" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "currency_code" VARCHAR(3) NOT NULL,
    "rate_to_base" DECIMAL(14,4) NOT NULL,
    "effective_date" DATE NOT NULL,
    "source" VARCHAR(24) NOT NULL DEFAULT 'MANUAL',
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "exchange_rates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "exchange_rates_rate_pos" CHECK ("rate_to_base" > 0),
    CONSTRAINT "exchange_rates_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "exchange_rates_org_curr_date_key"
  ON "exchange_rates"("organization_id", "currency_code", "effective_date");
CREATE INDEX IF NOT EXISTS "exchange_rates_org_curr_idx" ON "exchange_rates"("organization_id", "currency_code");

-- 4. Customer / Supplier Self-Service Portal Tokens --------------------------
CREATE TABLE IF NOT EXISTS "portal_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "contact_id" UUID NOT NULL,
    "token_hash" VARCHAR(64) NOT NULL,
    "label" VARCHAR(120) NOT NULL DEFAULT 'Customer portal link',
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "revoked_at" TIMESTAMPTZ(6),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "portal_tokens_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "portal_tokens_hash_key" UNIQUE ("token_hash"),
    CONSTRAINT "portal_tokens_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "portal_tokens_org_contact_fkey"
      FOREIGN KEY ("organization_id", "contact_id") REFERENCES "contacts"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "portal_tokens_created_by_fkey"
      FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "portal_tokens_org_contact_idx" ON "portal_tokens"("organization_id", "contact_id");

-- 5. Seed & backfill Wave 4 permissions --------------------------------------
INSERT INTO "permissions" ("id", "code", "module", "description")
VALUES
  (gen_random_uuid(), 'lots.read',           'inventory', 'View batch, lot, serial and expiry tracking'),
  (gen_random_uuid(), 'lots.write',          'inventory', 'Create, consume and recall inventory lots'),
  (gen_random_uuid(), 'manufacturing.read',  'inventory', 'View bills of material and work orders'),
  (gen_random_uuid(), 'manufacturing.write', 'inventory', 'Create BOMs and complete manufacturing work orders'),
  (gen_random_uuid(), 'currencies.read',     'settings',  'View exchange rates and currency converter'),
  (gen_random_uuid(), 'currencies.manage',   'settings',  'Manage organization exchange rates'),
  (gen_random_uuid(), 'portal.manage',       'contacts',  'Generate and revoke customer/supplier self-service portal links')
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "role_template_permissions" ("roleTemplateId", "permissionId")
SELECT rt."id", p."id"
FROM "role_templates" rt
CROSS JOIN "permissions" p
WHERE rt."key" = 'administrator'
  AND p."code" IN ('lots.read', 'lots.write', 'manufacturing.read', 'manufacturing.write', 'currencies.read', 'currencies.manage', 'portal.manage')
ON CONFLICT ("roleTemplateId", "permissionId") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
CROSS JOIN "permissions" p
WHERE LOWER(r."name") = 'administrator'
  AND p."code" IN ('lots.read', 'lots.write', 'manufacturing.read', 'manufacturing.write', 'currencies.read', 'currencies.manage', 'portal.manage')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "role_template_permissions" ("roleTemplateId", "permissionId")
SELECT rt."id", p."id"
FROM "role_templates" rt
CROSS JOIN "permissions" p
WHERE rt."key" IN ('manager', 'inventory')
  AND p."code" IN ('lots.read', 'lots.write', 'manufacturing.read', 'manufacturing.write')
ON CONFLICT ("roleTemplateId", "permissionId") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
CROSS JOIN "permissions" p
WHERE LOWER(r."name") IN ('manager', 'inventory')
  AND p."code" IN ('lots.read', 'lots.write', 'manufacturing.read', 'manufacturing.write')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

INSERT INTO "role_template_permissions" ("roleTemplateId", "permissionId")
SELECT rt."id", p."id"
FROM "role_templates" rt
CROSS JOIN "permissions" p
WHERE rt."key" = 'manager'
  AND p."code" IN ('currencies.read', 'portal.manage')
ON CONFLICT ("roleTemplateId", "permissionId") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
CROSS JOIN "permissions" p
WHERE LOWER(r."name") = 'manager'
  AND p."code" IN ('currencies.read', 'portal.manage')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
