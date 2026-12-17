-- CreateTable: ai_conversations
CREATE TABLE IF NOT EXISTS "ai_conversations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "title" VARCHAR(160) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_conversations_pkey" PRIMARY KEY ("id")
);

-- CreateTable: ai_messages
CREATE TABLE IF NOT EXISTS "ai_messages" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "role" VARCHAR(16) NOT NULL,
    "content" TEXT NOT NULL,
    "metadata" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable: ai_proposed_actions
CREATE TABLE IF NOT EXISTS "ai_proposed_actions" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "conversation_id" UUID NOT NULL,
    "message_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "action_type" VARCHAR(64) NOT NULL,
    "summary" VARCHAR(500) NOT NULL,
    "payload" JSONB NOT NULL,
    "status" VARCHAR(24) NOT NULL DEFAULT 'PENDING',
    "result_entity_type" VARCHAR(64),
    "result_entity_id" VARCHAR(128),
    "result_path" VARCHAR(255),
    "error_message" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolved_at" TIMESTAMPTZ(6),

    CONSTRAINT "ai_proposed_actions_pkey" PRIMARY KEY ("id")
);

-- Unique & lookup indexes
CREATE UNIQUE INDEX IF NOT EXISTS "ai_conversations_org_id_key" ON "ai_conversations"("organization_id", "id");
CREATE INDEX IF NOT EXISTS "ai_conversations_org_user_updated_idx" ON "ai_conversations"("organization_id", "user_id", "updated_at");

CREATE UNIQUE INDEX IF NOT EXISTS "ai_messages_org_id_key" ON "ai_messages"("organization_id", "id");
CREATE INDEX IF NOT EXISTS "ai_messages_org_conv_created_idx" ON "ai_messages"("organization_id", "conversation_id", "created_at");

CREATE INDEX IF NOT EXISTS "ai_proposed_actions_org_conv_idx" ON "ai_proposed_actions"("organization_id", "conversation_id", "created_at");
CREATE INDEX IF NOT EXISTS "ai_proposed_actions_org_user_status_idx" ON "ai_proposed_actions"("organization_id", "user_id", "status");

-- Foreign keys (composite over organization_id for tenant isolation)
ALTER TABLE "ai_conversations"
    ADD CONSTRAINT "ai_conversations_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ai_conversations"
    ADD CONSTRAINT "ai_conversations_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ai_messages"
    ADD CONSTRAINT "ai_messages_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ai_messages"
    ADD CONSTRAINT "ai_messages_organization_id_conversation_id_fkey"
    FOREIGN KEY ("organization_id", "conversation_id") REFERENCES "ai_conversations"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ai_proposed_actions"
    ADD CONSTRAINT "ai_proposed_actions_organization_id_fkey"
    FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ai_proposed_actions"
    ADD CONSTRAINT "ai_proposed_actions_organization_id_conversation_id_fkey"
    FOREIGN KEY ("organization_id", "conversation_id") REFERENCES "ai_conversations"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ai_proposed_actions"
    ADD CONSTRAINT "ai_proposed_actions_organization_id_message_id_fkey"
    FOREIGN KEY ("organization_id", "message_id") REFERENCES "ai_messages"("organization_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ai_proposed_actions"
    ADD CONSTRAINT "ai_proposed_actions_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Seed & backfill the new ai.use permission for Administrator role templates and existing org Administrator roles
INSERT INTO "permissions" ("id", "code", "module", "description")
VALUES (gen_random_uuid(), 'ai.use', 'ai', 'Use the AI Helper for live queries and draft actions')
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "role_template_permissions" ("roleTemplateId", "permissionId")
SELECT rt."id", p."id"
FROM "role_templates" rt
CROSS JOIN "permissions" p
WHERE rt."key" = 'administrator' AND p."code" = 'ai.use'
ON CONFLICT ("roleTemplateId", "permissionId") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
CROSS JOIN "permissions" p
WHERE LOWER(r."name") = 'administrator' AND p."code" = 'ai.use'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
