-- Wave 2: Accounts Payable (Supplier Bills, Vendor Payments), Operating Expenses, Approval Workflows
-- All Decimal columns strictly use approved Constitution Principle IV precisions: (14,2), (14,3), (14,4).

-- 1. Supplier Bills -----------------------------------------------------------
CREATE TABLE IF NOT EXISTS "supplier_bills" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "number" VARCHAR(32) NOT NULL,
    "supplier_id" UUID NOT NULL,
    "purchase_order_id" UUID,
    "supplier_invoice_ref" VARCHAR(120) NOT NULL DEFAULT '',
    "status" VARCHAR(24) NOT NULL DEFAULT 'DRAFT',
    "three_way_status" VARCHAR(24) NOT NULL DEFAULT 'NOT_APPLICABLE',
    "bill_date" DATE NOT NULL,
    "due_date" DATE NOT NULL,
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "paid_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_bills_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "supplier_bills_status_known"
      CHECK ("status" IN ('DRAFT', 'POSTED', 'PARTIALLY_PAID', 'PAID', 'VOID')),
    CONSTRAINT "supplier_bills_three_way_known"
      CHECK ("three_way_status" IN ('NOT_APPLICABLE', 'MATCHED', 'VARIANCE')),
    CONSTRAINT "supplier_bills_amounts_nonneg"
      CHECK ("subtotal" >= 0 AND "tax_amount" >= 0 AND "total" >= 0 AND "paid_amount" >= 0 AND "paid_amount" <= "total"),
    CONSTRAINT "supplier_bills_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "supplier_bills_org_supplier_fkey"
      FOREIGN KEY ("organization_id", "supplier_id") REFERENCES "contacts"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "supplier_bills_org_po_fkey"
      FOREIGN KEY ("organization_id", "purchase_order_id") REFERENCES "purchase_orders"("organization_id", "id") ON DELETE SET NULL ON UPDATE CASCADE,
    CONSTRAINT "supplier_bills_created_by_fkey"
      FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "supplier_bills_org_number_key" ON "supplier_bills"("organization_id", "number");
CREATE UNIQUE INDEX IF NOT EXISTS "supplier_bills_organization_id_id_key" ON "supplier_bills"("organization_id", "id");
CREATE INDEX IF NOT EXISTS "supplier_bills_org_status_due_idx" ON "supplier_bills"("organization_id", "status", "due_date");
CREATE INDEX IF NOT EXISTS "supplier_bills_org_supplier_idx" ON "supplier_bills"("organization_id", "supplier_id");

CREATE TABLE IF NOT EXISTS "supplier_bill_lines" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "supplier_bill_id" UUID NOT NULL,
    "product_id" UUID,
    "description" VARCHAR(240) NOT NULL,
    "quantity" DECIMAL(14,3) NOT NULL,
    "unit_cost" DECIMAL(14,4) NOT NULL,
    "tax_rate_snapshot" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "line_total" DECIMAL(14,2) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_bill_lines_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "supplier_bill_lines_qty_positive" CHECK ("quantity" > 0),
    CONSTRAINT "supplier_bill_lines_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "supplier_bill_lines_org_bill_fkey"
      FOREIGN KEY ("organization_id", "supplier_bill_id") REFERENCES "supplier_bills"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "supplier_bill_lines_org_product_fkey"
      FOREIGN KEY ("organization_id", "product_id") REFERENCES "products"("organization_id", "id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "supplier_bill_lines_org_bill_idx" ON "supplier_bill_lines"("organization_id", "supplier_bill_id");

-- 2. Vendor Payments ----------------------------------------------------------
CREATE TABLE IF NOT EXISTS "vendor_payments" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "number" VARCHAR(32) NOT NULL,
    "supplier_id" UUID NOT NULL,
    "supplier_bill_id" UUID NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "payment_date" DATE NOT NULL,
    "method" VARCHAR(24) NOT NULL,
    "reference" VARCHAR(120) NOT NULL DEFAULT '',
    "notes" VARCHAR(500) NOT NULL DEFAULT '',
    "recorded_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vendor_payments_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "vendor_payments_amount_positive" CHECK ("amount" > 0),
    CONSTRAINT "vendor_payments_method_known"
      CHECK ("method" IN ('CASH', 'BANK_TRANSFER', 'CARD', 'OTHER')),
    CONSTRAINT "vendor_payments_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "vendor_payments_org_supplier_fkey"
      FOREIGN KEY ("organization_id", "supplier_id") REFERENCES "contacts"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "vendor_payments_org_bill_fkey"
      FOREIGN KEY ("organization_id", "supplier_bill_id") REFERENCES "supplier_bills"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "vendor_payments_recorded_by_fkey"
      FOREIGN KEY ("recorded_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "vendor_payments_org_number_key" ON "vendor_payments"("organization_id", "number");
CREATE INDEX IF NOT EXISTS "vendor_payments_org_bill_idx" ON "vendor_payments"("organization_id", "supplier_bill_id");
CREATE INDEX IF NOT EXISTS "vendor_payments_org_date_idx" ON "vendor_payments"("organization_id", "payment_date");

-- 3. Operating Expenses & Categories ------------------------------------------
CREATE TABLE IF NOT EXISTS "expense_categories" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expense_categories_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "expense_categories_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "expense_categories_org_name_key" ON "expense_categories"("organization_id", "name");
CREATE UNIQUE INDEX IF NOT EXISTS "expense_categories_organization_id_id_key" ON "expense_categories"("organization_id", "id");

CREATE TABLE IF NOT EXISTS "expenses" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "number" VARCHAR(32) NOT NULL,
    "category_id" UUID NOT NULL,
    "vendor_name" VARCHAR(160) NOT NULL,
    "expense_date" DATE NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "tax_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL,
    "payment_method" VARCHAR(24) NOT NULL DEFAULT 'BANK_TRANSFER',
    "reference" VARCHAR(120) NOT NULL DEFAULT '',
    "notes" VARCHAR(1000) NOT NULL DEFAULT '',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "expenses_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "expenses_amounts_positive" CHECK ("amount" > 0 AND "tax_amount" >= 0 AND "total" > 0),
    CONSTRAINT "expenses_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "expenses_org_category_fkey"
      FOREIGN KEY ("organization_id", "category_id") REFERENCES "expense_categories"("organization_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "expenses_created_by_fkey"
      FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE UNIQUE INDEX IF NOT EXISTS "expenses_org_number_key" ON "expenses"("organization_id", "number");
CREATE INDEX IF NOT EXISTS "expenses_org_date_idx" ON "expenses"("organization_id", "expense_date");
CREATE INDEX IF NOT EXISTS "expenses_org_category_idx" ON "expenses"("organization_id", "category_id");

-- 4. Approval Rules & Requests ------------------------------------------------
CREATE TABLE IF NOT EXISTS "approval_rules" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "entity_type" VARCHAR(32) NOT NULL,
    "metric" VARCHAR(32) NOT NULL,
    "threshold" DECIMAL(14,2) NOT NULL,
    "approver_role_key" VARCHAR(60) NOT NULL DEFAULT 'administrator',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_rules_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "approval_rules_threshold_nonneg" CHECK ("threshold" >= 0),
    CONSTRAINT "approval_rules_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "approval_rules_org_entity_active_idx" ON "approval_rules"("organization_id", "entity_type", "is_active");

CREATE TABLE IF NOT EXISTS "approval_requests" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "rule_id" UUID NOT NULL,
    "entity_type" VARCHAR(32) NOT NULL,
    "entity_id" UUID NOT NULL,
    "entity_number" VARCHAR(64) NOT NULL,
    "requested_amount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "status" VARCHAR(24) NOT NULL DEFAULT 'PENDING',
    "requested_by" UUID NOT NULL,
    "decided_by" UUID,
    "decision_note" VARCHAR(500) NOT NULL DEFAULT '',
    "decided_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "approval_requests_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "approval_requests_status_known" CHECK ("status" IN ('PENDING', 'APPROVED', 'REJECTED')),
    CONSTRAINT "approval_requests_organization_id_fkey"
      FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "approval_requests_rule_id_fkey"
      FOREIGN KEY ("rule_id") REFERENCES "approval_rules"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "approval_requests_requested_by_fkey"
      FOREIGN KEY ("requested_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "approval_requests_decided_by_fkey"
      FOREIGN KEY ("decided_by") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE
);

CREATE INDEX IF NOT EXISTS "approval_requests_org_status_created_idx" ON "approval_requests"("organization_id", "status", "created_at");

-- 5. Seed & backfill Wave 2 permissions --------------------------------------
INSERT INTO "permissions" ("id", "code", "module", "description")
VALUES
  (gen_random_uuid(), 'bills.read',       'purchasing', 'View supplier bills and AP aging'),
  (gen_random_uuid(), 'bills.write',      'purchasing', 'Create, post and void supplier bills'),
  (gen_random_uuid(), 'bills.pay',        'purchasing', 'Record vendor payments against supplier bills'),
  (gen_random_uuid(), 'expenses.read',    'invoices',   'View operating expenses and profit-and-loss report'),
  (gen_random_uuid(), 'expenses.write',   'invoices',   'Create and manage operating expenses and categories'),
  (gen_random_uuid(), 'approvals.read',   'settings',   'View approval rules and approval requests'),
  (gen_random_uuid(), 'approvals.manage', 'settings',   'Configure approval rules and approve or reject requests'),
  (gen_random_uuid(), 'email.manage',     'settings',   'View email outbox and dispatch queued emails')
ON CONFLICT ("code") DO NOTHING;

-- Administrator template & existing Administrator roles get all Wave 2 permissions
INSERT INTO "role_template_permissions" ("roleTemplateId", "permissionId")
SELECT rt."id", p."id"
FROM "role_templates" rt
CROSS JOIN "permissions" p
WHERE rt."key" = 'administrator'
  AND p."code" IN (
    'bills.read', 'bills.write', 'bills.pay',
    'expenses.read', 'expenses.write',
    'approvals.read', 'approvals.manage',
    'email.manage'
  )
ON CONFLICT ("roleTemplateId", "permissionId") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
CROSS JOIN "permissions" p
WHERE LOWER(r."name") = 'administrator'
  AND p."code" IN (
    'bills.read', 'bills.write', 'bills.pay',
    'expenses.read', 'expenses.write',
    'approvals.read', 'approvals.manage',
    'email.manage'
  )
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- Manager template & existing Manager roles get operational Wave 2 permissions
INSERT INTO "role_template_permissions" ("roleTemplateId", "permissionId")
SELECT rt."id", p."id"
FROM "role_templates" rt
CROSS JOIN "permissions" p
WHERE rt."key" = 'manager'
  AND p."code" IN ('bills.read', 'bills.write', 'bills.pay', 'expenses.read', 'expenses.write', 'approvals.read')
ON CONFLICT ("roleTemplateId", "permissionId") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
CROSS JOIN "permissions" p
WHERE LOWER(r."name") = 'manager'
  AND p."code" IN ('bills.read', 'bills.write', 'bills.pay', 'expenses.read', 'expenses.write', 'approvals.read')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;

-- Purchasing template & existing Purchasing roles get bills.read/write + taxes.read
INSERT INTO "role_template_permissions" ("roleTemplateId", "permissionId")
SELECT rt."id", p."id"
FROM "role_templates" rt
CROSS JOIN "permissions" p
WHERE rt."key" = 'purchasing'
  AND p."code" IN ('bills.read', 'bills.write', 'taxes.read')
ON CONFLICT ("roleTemplateId", "permissionId") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
CROSS JOIN "permissions" p
WHERE LOWER(r."name") = 'purchasing'
  AND p."code" IN ('bills.read', 'bills.write', 'taxes.read')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
