-- Add the client-address column (older deployments created the table without it)
-- and an index supporting the per-IP failed-login limiter (account-lockout DoS).
-- Append-only; safe to re-run.
ALTER TABLE "login_attempts"
  ADD COLUMN IF NOT EXISTS "clientAddress" VARCHAR(64) NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS "login_attempts_client_address_created_at_idx"
  ON "login_attempts" ("clientAddress", "createdAt");
