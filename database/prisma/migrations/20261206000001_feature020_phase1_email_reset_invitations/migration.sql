-- Feature 020 Phase 1: transactional email outbox, hashed password-reset tokens, tenant-scoped invitations.
-- Immutable new migration; no already-applied migration is edited.

CREATE TABLE "email_outbox" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID,
    "to" VARCHAR(255) NOT NULL,
    "subject" VARCHAR(500) NOT NULL,
    "text" TEXT NOT NULL,
    "html" TEXT,
    "template" VARCHAR(100) NOT NULL,
    "variables" JSONB NOT NULL DEFAULT '{}'::jsonb,
    "status" VARCHAR(24) NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" VARCHAR(1000),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "sent_at" TIMESTAMPTZ(6),
    CONSTRAINT "email_outbox_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "email_outbox_status_created_idx" ON "email_outbox"("status", "created_at");
CREATE INDEX "email_outbox_organization_id_idx" ON "email_outbox"("organization_id");
ALTER TABLE "email_outbox" ENABLE ROW LEVEL SECURITY;

CREATE TABLE "password_reset_tokens" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "user_id" UUID NOT NULL,
    "token_hash" VARCHAR(255) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "used_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "password_reset_tokens_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "password_reset_tokens_token_hash_key" UNIQUE ("token_hash"),
    CONSTRAINT "password_reset_tokens_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
);
CREATE INDEX "password_reset_tokens_user_expires_idx" ON "password_reset_tokens"("user_id", "expires_at");
ALTER TABLE "password_reset_tokens" ENABLE ROW LEVEL SECURITY;

CREATE TABLE "invitations" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "organization_id" UUID NOT NULL,
    "email" VARCHAR(255) NOT NULL,
    "token_hash" VARCHAR(255) NOT NULL,
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "accepted_at" TIMESTAMPTZ(6),
    "revoked_at" TIMESTAMPTZ(6),
    "invited_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "invitations_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "invitations_token_hash_key" UNIQUE ("token_hash"),
    CONSTRAINT "invitations_id_organization_id_key" UNIQUE ("id", "organization_id"),
    CONSTRAINT "invitations_organization_id_fkey" FOREIGN KEY ("organization_id") REFERENCES "organizations"("id") ON DELETE CASCADE,
    CONSTRAINT "invitations_invited_by_fkey" FOREIGN KEY ("invited_by") REFERENCES "users"("id") ON DELETE RESTRICT
);
CREATE INDEX "invitations_organization_email_idx" ON "invitations"("organization_id", "email");
CREATE INDEX "invitations_org_status_idx" ON "invitations"("organization_id", "accepted_at", "revoked_at");
ALTER TABLE "invitations" ENABLE ROW LEVEL SECURITY;

-- `roles` uses camelCase columns and (id, "organizationId") is the composite key the
-- schema declares; the hosted database was missing that unique index, so ensure it.
CREATE UNIQUE INDEX IF NOT EXISTS "roles_id_organizationId_key" ON "roles"("id", "organizationId");

CREATE TABLE "invitation_roles" (
    "invitation_id" UUID NOT NULL,
    "organization_id" UUID NOT NULL,
    "role_id" UUID NOT NULL,
    CONSTRAINT "invitation_roles_pkey" PRIMARY KEY ("invitation_id", "role_id"),
    CONSTRAINT "invitation_roles_invitation_id_organization_id_fkey" FOREIGN KEY ("invitation_id", "organization_id") REFERENCES "invitations"("id", "organization_id") ON DELETE CASCADE,
    CONSTRAINT "invitation_roles_role_id_organization_id_fkey" FOREIGN KEY ("role_id", "organization_id") REFERENCES "roles"("id", "organizationId") ON DELETE CASCADE
);
CREATE INDEX "invitation_roles_organization_role_idx" ON "invitation_roles"("organization_id", "role_id");
ALTER TABLE "invitation_roles" ENABLE ROW LEVEL SECURITY;
