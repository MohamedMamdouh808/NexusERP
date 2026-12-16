-- Feature 020 Phase 2: server-backed organization + user scoped notifications.
CREATE TABLE "notifications" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" VARCHAR(100) NOT NULL,
    "title" VARCHAR(500) NOT NULL,
    "body" VARCHAR(2000),
    "record_type" VARCHAR(100),
    "record_id" VARCHAR(255),
    "read_at" TIMESTAMPTZ(6),
    "dismissed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "notifications_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
    CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE INDEX "notifications_org_user_read_idx" ON "notifications"("organization_id", "user_id", "read_at", "dismissed_at");
CREATE INDEX "notifications_org_user_created_idx" ON "notifications"("organization_id", "user_id", "created_at");
ALTER TABLE "notifications" ENABLE ROW LEVEL SECURITY;
