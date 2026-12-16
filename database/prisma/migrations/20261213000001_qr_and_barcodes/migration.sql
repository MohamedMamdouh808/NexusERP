-- QR codes & barcodes support for Products and Staff Badges (Memberships)
-- Forward-only, additive migration preserving tenant isolation, RLS, and naming conventions.

-- 1. Product barcode column & indexes (unique per organization case-insensitively when present)
ALTER TABLE "products"
  ADD COLUMN IF NOT EXISTS "barcode" VARCHAR(64);

CREATE UNIQUE INDEX IF NOT EXISTS "products_org_lower_barcode_key"
  ON "products" ("organization_id", lower("barcode"))
  WHERE "barcode" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "products_org_barcode_idx"
  ON "products" ("organization_id", "barcode");

CREATE INDEX IF NOT EXISTS "products_barcode_trgm_idx"
  ON "products" USING GIN ("barcode" gin_trgm_ops)
  WHERE "barcode" IS NOT NULL;

-- 2. Membership staff badge code column & indexes
ALTER TABLE "memberships"
  ADD COLUMN IF NOT EXISTS "badge_code" VARCHAR(32);

CREATE UNIQUE INDEX IF NOT EXISTS "memberships_org_lower_badge_code_key"
  ON "memberships" ("organizationId", lower("badge_code"))
  WHERE "badge_code" IS NOT NULL;

CREATE INDEX IF NOT EXISTS "memberships_org_badge_code_idx"
  ON "memberships" ("organizationId", "badge_code");

-- 3. Deterministic backfill of badge_code for existing memberships (USR-000001, ...)
WITH ranked AS (
  SELECT
    "id",
    "organizationId",
    ROW_NUMBER() OVER (PARTITION BY "organizationId" ORDER BY "createdAt" ASC, "id" ASC) AS seq
  FROM "memberships"
  WHERE "badge_code" IS NULL
)
UPDATE "memberships" AS m
SET "badge_code" = 'USR-' || LPAD(r.seq::TEXT, 6, '0')
FROM ranked AS r
WHERE m."id" = r."id";

-- 4. Seed USER_BADGE document sequence per organization so new members continue seamlessly
INSERT INTO "document_sequences" ("id", "organizationId", "name", "currentValue", "createdAt")
SELECT
  gen_random_uuid(),
  o."id",
  'USER_BADGE',
  COALESCE((SELECT COUNT(*)::INT FROM "memberships" m WHERE m."organizationId" = o."id"), 0),
  NOW()
FROM "organizations" o
ON CONFLICT ("organizationId", "name") DO UPDATE
SET "currentValue" = GREATEST("document_sequences"."currentValue", EXCLUDED."currentValue");
