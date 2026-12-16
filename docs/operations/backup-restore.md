# Backup and restore runbook (Feature 020 Phase 6)

## Scope
NexusERP is a single NestJS + Prisma + PostgreSQL app. All business state is PostgreSQL. Sessions, audit, append-only postings, `email_outbox`, `password_reset_tokens`, `invitations`, `notifications`, `saved_views`, `idempotency_keys`, `login_attempts`. No Redis. No microservices. No separate cache.

## What to back up
- Full database `nexuserp` (or hosted `postgres` schema for project ref) in the organization schema `public`; isolated `nexuserp_test` is test-only. No `public` writes from tests. No secrets in backups repo; encrypt backups.
- `.env` separately (not in repo); never commit `DATABASE_URL`, `SESSION_SECRET`, `CSRF_SECRET`, `SMTP_*`, provider tokens. `scripts/check-secrets.mjs`.
- `email_outbox` is operational; restore then `RetentionService` sweeps sent old rows; no password/secret columns.

## PostgreSQL backup
Local PG17:
```sh
pg_dump --no-owner --no-acl --schema=public -Fc -f nexuserp-$(date +%F).dump "postgresql://nexuserp:nexuserp_dev_password@127.0.0.1:5432/nexuserp"
```
Supabase session pooler: use `DATABASE_URL`; do not `db:reset` hosted (guard refuses non-local); no `db:reset` on `public`; `npm run db:migrate`, not destructive reset. `EXPECTED_DATABASE_REF` guard.

## Restore test (non-production)
```sh
createdb nexuserp_restore
pg_restore --no-owner --no-acl -d nexuserp_restore nexuserp-DATE.dump
# point DATABASE_URL at restored DB in a temp env; npm run check:migrations; npm run verify:invariants; app smoke; do NOT restore over production without explicit instruction.
```
Append-only triggers must still reject `UPDATE/DELETE/TRUNCATE` on `audit_logs`, `stock_movements`, `shipments`, `shipment_lines`, `invoices` issued immutability, `payments`, `payment_allocations`, `payment_reversals`. `check:rls`, `check:migrations`, `check:naming`, `check:schema-numeric-types`, `verify:invariants`. `pg_dump` then restore preserves indexes/triggers; rerun `npm run check:guards`.

## Migration safety
Migrations immutable. Never edit applied `database/prisma/migrations`. `npm run db:migrate` (`prisma migrate deploy`) after backup. `npm run check:migrations`. Production build `nest build && node dist/main.js`, `NODE_ENV=production`. No `tsx src/main.ts`.

## Retention
`RetentionService` every 6h + 30s after boot: `idempotency_keys`, `login_attempts`, sent `email_outbox`, expired `password_reset_tokens`, expired unaccepted/unrevoked `invitations`. Never deletes business/audit/append-only. `scripts/purge-expired-idempotency-keys.mjs`. No raw tokens stored. 

## Feature 020 tables
`email_outbox`, `password_reset_tokens`, `invitations`, `invitation_roles`, `notifications`, `saved_views`. RLS no policies; app role owner. No secrets in `variables`. Backup all.

## Network floor (no hosting change)
`docs/performance-after.md`, `docs/performance-baseline.md`. DB round trip can dominate. Recommend co-locating API + database + frontend origin; repeat measurements; Feature 019 p95 <500ms, query budgets, no Redis. **No hosting/region change made.**
