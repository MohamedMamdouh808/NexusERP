# Implementation Plan: Full Functionality and UX Upgrade

**Branch**: `main` (feature directory: `specs/020-full-functionality-and-ux-upgrade`; `.specify/feature.json` selection not forced; work integrates into `main` per constitution) | **Date**: 2026-12-06 | **Spec**: `specs/020-full-functionality-and-ux-upgrade/spec.md`

**Input**: Feature specification from `specs/020-full-functionality-and-ux-upgrade/spec.md`. Source: user "ok do all that"; PRD `docs/PRD.md` P1 backlog + P2 + non-goals; `docs/planimprove.md` 12 areas + implementation status; Feature 019 `specs/019-performance-measurement-optimization/plan.md`; constitution `.specify/memory/constitution.md`.

## Summary

Deliver every improvement in Feature 020 without reducing P0/P1-existing invariants. **Foundation first**: reusable `EmailService` + `email_outbox`, self-service password reset, email invitations, server-backed notifications, `saved_views`, no weakening of tenant/auth/audit/idempotency/append-only. **Daily-use UX**: URL-synced filters + filter chips + saved views, bulk actions, consistent skeletons/empty/error, `DataTable` polish, keyboard-first forms + unsaved guard + error summary, contextual help/glossary, tablet/warehouse responsiveness, a11y sweep, toast actions; preserve existing dark/system+density and keyboard shortcuts. **Workflow**: `P1-F004` partial shipments + partial invoicing + backorders on existing `ShipmentLine` + `Idempotency`, with `PARTIALLY_SHIPPED` + invoice-per-shipment, exact decimals; **Documents**: payment receipt print + invoice PDF + keep `Operational invoice - not a tax invoice`. **Insight**: role-based dashboard + drill-down + tooltips + audit CSV export. **Quality**: Vitest speed, core e2e, safe `ErrorMonitor`, backup runbook, email outbox + retention, performance invariants; no new P3/Redis/microservices/dep.

Implementation is test-first. No feature begins until P0 suite green. No P0 weakening. No commit without explicit instruction.

## Technical Context

**Language/Version**: Node.js >=22.13.0 (repo engines; project docs note Node 24 LTS), TypeScript. **Primary Dependencies**: NestJS 11, Prisma 6 + PostgreSQL 17, Zod 3, React 18 + Vite, TanStack Query 5, React Hook Form 7, i18next, React Router, Recharts (deferred), Jest 29 + Supertest, Vitest 2 + RTL, Playwright; shared `@nexuserp/shared`. No new production dependency unless measurement + licence; no Redis; no microservices. **Storage**: PostgreSQL `public` dev; tests `nexuserp_test`; immutable migrations; `organization_id` + composite FK; RLS no policies; append-only. **Testing**: Jest real PG integration; Vitest+RTL; Playwright; guards. **Target**: web desktop+tablet Chrome/Safari/Firefox/Edge; Arabic RTL + dark; reduced-motion + forced-colors. **Performance**: Feature 019 p95 <500ms lists/reports at concurrency 1; ≤2 context / ≤3 list; no new in-memory cache; no Redis. **Constraints**: tenant isolation, default deny, server rules, exact decimals (`14,2`/`14,4`/`14,3`, half-up per line, JSON strings), transactional + `Idempotency-Key`, append-only audit/postings, no tax/accounting, no P3, no new dep, real PG tests, no weakening checks, no commit without instruction, `P1` after `P0` green, password hashing unchanged, no auth cache. **Scale**: existing pilot + Feature 019 generated dataset; no new scale invented.

## Constitution Check

*GATE before Phase 0; re-check after design.*

| Principle | Gate question | Result |
|---|---|---|
| I. Tenant Isolation | New tables `organization_id` + composite FK; scope server session; two-org test; 404 cross-tenant. | **Pass.** `invitations`, `invitation_roles`, `email_outbox`(org nullable but never returned cross-tenant), `notifications`, `saved_views`, `password_reset_tokens`(user-scoped; no org read); partial `ShipmentLine`/`InvoiceLine` org-composite; no unscoped queries; `P1-F004` isolation test. |
| II. Server-Enforced Authority | Permission per endpoint; default deny; transitions server; module disabled 403. | **Pass.** Reset public+rate-limited no existence; invite `users.manage`; accept token-validated no escalation; notifications own-only; saved views own; bulk per-row; partial ship sales+module+stock server; audit `audit.read`; no client trust; no auth cache. |
| III. Transactional Integrity | Multi-record atomic; `Idempotency-Key`; immutable; audit in tx. | **Pass.** reset+invalidate atomic; invite+membership+roles+audit+outbox atomic; notification in-tx/outbox; partial ship+reserve+movement+audit+idempotency atomic; invoice-per-shipment+idempotency; no partial commit; append-only preserved; `email_outbox` operational not posted. |
| IV. Exact Decimals | Precisions; half-up; strings. | **Pass.** no floats; `NUMERIC(14,3)` shipped/invoiced; `14,2`/`14,4` money; half-up persisted; JSON strings; CSV strings; no decimal indexes; no rounding change. |
| V. Test-First | Failing test first; critical coverage; real PG; no weakening. | **Pass.** tests in tasks; reset/invite/outbox/notification/saved-view/partial/idempotency/concurrency/immutability/audit; frontend UX/a11y; no check removed; ≥80%. |
| VI. Modular Boundaries | Owning modules; no cross-table; no circular. | **Pass.** Platform `EmailService`; Auth reset; Org/Users invitations; `NotificationService`; `SavedViews`; Sales/Invoicing partial via services + `Inventory`; Audit read-only; no other table reads; no circular. |
| VII. Honest Boundaries | No tax/accounting. | **Pass.** preserved; `Operational invoice - not a tax invoice`; no claims; no P3. |
| VIII. Design System & A11y | Tokens; PRD 7.3; WCAG 2.1 AA. | **Pass.** no new raw values; `check:design-values`; skeleton; inline; requestId; disabled+spinner; error+toast; keyboard; RTL; dark; forced-colors; reduced-motion; tablet; no-gallery; en/ar. |
| IX. Scope Discipline | P0/P1/P2/P3; P1 green before P1; no P3. | **Pass.** P1; no P0 reduction; no P3; no Redis/microservices/new dep; P2 `P2-F001/2` already shipped; `P2-F003` partly; not invent P3. |

Real-PG, no floats, no microservices/Redis/Kubernetes, module build order unchanged, Phase 4 order noted. No violations.

## Project Structure

### Documentation (this feature)

```text
specs/020-full-functionality-and-ux-upgrade/
├── spec.md
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── email-outbox.md
│   ├── password-reset.md
│   ├── invitations.md
│   ├── notifications.md
│   ├── saved-views.md
│   ├── partial-shipping.md
│   ├── documents.md
│   ├── dashboard.md
│   └── ux.md
└── tasks.md
```

### Source Code (repository root; modular monolith unchanged)

```text
backend/src/
  platform/
    mail/                     # EmailService, EmailProvider, Console/Null/Smtp, outbox worker, retention
    notifications/            # NotificationService (may live in Platform or Notifications module)
    error-monitoring/         # ErrorMonitor interface + console + optional adapter
  modules/
    auth/                     # password-reset controller/service + DTOs + audit + sessions invalidation
    organizations/ + users/ + access-control/   # invitations + invitation-roles + accept/revoke + permission checks + audit
    sales/                    # partial ship quantities + PARTIALLY_SHIPPED + remaining + cancel release + readShippedOrderForInvoice
    invoicing/                # invoice-per-shipment/partial + not double-invoice + shipped-not-invoiced
    inventory/                # called by Sales; no change to ownership; no stock written by others
    reporting/ + audit/       # role dashboard already; audit CSV export; no cross-tenant
    platform/ + reporting/    # saved_views endpoints
  common/                     # reuse AppException, filter, pipes, guards, idempotency, transaction
database/prisma/
  schema.prisma
  migrations/<ts>_feature020_*/migration.sql   # immutable new migrations only; no edit applied
frontend/src/
  components/ui/              # DataTable, EmptyState, Skeleton, Toast, Tooltip, FilterChips, OnboardingChecklist, ConfirmDialog, UnsavedChangesGuard
  components/shell/           # TopBar notifications -> server-backed
  features/auth/              # login forgot link, request/confirm reset pages, register unchanged
  features/administration/    # invitations replace/augment initial-password user creation; audit CSV; roles
  features/invoicing/         # payment print; invoice PDF; partial invoiced; per-shipment
  features/sales/             # partial ship dialog quantities; backorder; keyboard order lines; unsaved
  features/*/                 # URL filters + saved views + bulk + empty/skeleton + help + tablet
  features/overview/          # role-based dashboard + drill-down + tooltips + onboarding
  i18n/locales/en|ar/         # all new keys; no hardcoded
  lib/                        # csv, url-filters, saved-views, notifications, theme existing; no raw
  styles/tokens.css + app.css # no raw values; tablet + touch + sticky + print
frontend/e2e/ + __tests__/    # core journeys + a11y + responsive
docs/
  operations/backup-restore.md
  operations/error-monitoring.md
  performance-after.md / docs/performance-baseline.md  # no P0 regression; Feature019
```

**Structure Decision**: keep existing modular monolith; Platform `EmailService`; no new P3; no cross-tenant table writes; no new dep; preserve `backend/dist` production boot; `nest build` + `node dist/main.js`. No `tsx src/main.ts`.

## Phased Approach (each test-first; no P0 weakening)

1. **Phase 0 foundational** (`tasks.md` T0x): contracts + failing tests; reuse.
2. **US1 password reset + US3 email** then **US2 invitations**. `PasswordChangeGuard`, rate-limit, audit, outbox.
3. **US6 notifications** + **US9 role dashboard** + **US10 audit CSV**.
4. **US4 filters/saved views** + **US5 bulk** + **US11 UX**.
5. **US7 partial shipping/invoicing** schema + service + UI + concurrency.
6. **US8 documents** print receipt + PDF.
7. **US12 engineering**: Vitest, e2e, `ErrorMonitor`, backup, perf.
8. Full `lint`, `typecheck`, `test`, `test:integration`, `check:guards`, `build`, `test:e2e`, `check:bundle-budget`, `check:migrations`, `check:rls`, `check:naming`, `check:secrets`.

## Complexity Tracking

No violations. No new production dependency. No P3. No Redis. `P1-F004` is P1 conditional. `P2` only already-shipped `P2-F001/2` + partial `P2-F003`. `PDF` requires no new dep unless measured; otherwise use a Platform renderer / browser print fallback but must not mislabel. Email SMTP provider optional; no required third-party. Partial shipping is largest; isolated module + immutable migration + concurrency tests. No weakening. No `Feature 019` budget reduction.

## Notes for implementer

- Constitution says all work on `main`, no branch. Don't commit without explicit instruction. Do not modify Feature 019 docs except append note. Don't create `docs/quickstart`/`docs/PRD` edits unless needed. Keep `Operational invoice`. No `.env` secrets. Local DB restored to Supabase per user choice; don't re-pause. No tests against `public`. 
