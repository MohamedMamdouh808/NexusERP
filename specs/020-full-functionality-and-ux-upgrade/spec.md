# Feature Specification: Full Functionality and UX Upgrade

**Feature Branch**: `main` (feature directory: `specs/020-full-functionality-and-ux-upgrade`; selected by `.specify/feature.json`; all work integrates into `main` per the constitution)
**Created**: 2026-12-06
**Status**: Draft
**MoSCoW Priority**: P1 (no new P0/P3; P1 work starts only after the P0 suite is green; P2 items are post-v1 but recorded)
**Input**: User description: "ok do all that" — implement every improvement proposed in `docs/planimprove.md`, the PRD P1 backlog, the P2 keyboard/dark-mode/bulk items that are already satisfied, and the UX/engineering recommendations recorded in feature `020`. Preserve all P0 invariants, exact decimals, tenant isolation, server-enforced authority, audit, idempotency, append-only postings, RLS, design-system tokens, WCAG 2.1 AA, and the honest-boundaries labelling.

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Self-service password recovery (Priority: P1)

A user who cannot sign in can request a reset email, follow a single-use link, set a new password, and sign in. The request response does not reveal whether the email exists. Reset tokens are hashed, short-lived, single-use, rate-limited, and revoke sessions. This closes P0-F001/P1 gap and reuses the existing `mustChangePassword` forced-change flow.

**Why this priority**: A locked-out user currently has no self-service path; it blocks every other improvement.

**Independent Test**: Request reset for an unknown and a known email; both return 202. Use the token from the `email_outbox`/console sender, set a new password, sign in; reuse the token and it returns 410/404. Old sessions are invalidated.

**Acceptance Scenarios**:

1. **Given** a known or unknown email, **When** `POST /api/v1/auth/password-reset/request` is called, **Then** 202 is returned with no existence signal; a transactional email is enqueued only when a matching active user exists.
2. **Given** a hashed, unexpired, unused token, **When** `POST /api/v1/auth/password-reset/confirm` with a policy-valid new password, **Then** the password hash is replaced, the token is marked used, all sessions for the user are invalidated, and 200 is returned.
3. **Given** an expired/used/unknown token, **When** confirm is called, **Then** a generic 404/410 is returned and no password change occurs.
4. **Given** repeated requests, **When** the per-email/IP rate limit is exceeded, **Then** 429 `TOO_MANY_REQUESTS` with `Retry-After` is returned.

### User Story 2 - Email invitations for team members (Priority: P1)

An administrator with `users.manage` invites an email address with roles. The invitee receives a single-use link, sets their own name/password, and gains a membership with those roles. Existing users accepting gain a membership without a new password. Invitations are tenant-scoped, audited, revocable, expiring (7 days), and the invitee cannot escalate roles.

**Why this priority**: Admins currently set initial passwords; invitees should not share secrets.

**Independent Test**: Admin invites a new email; the `email_outbox` contains an invitation; invitee accepts; membership + roles are created in one transaction; admin revokes a pending invitation; accepting a revoked/expired/used token returns 410.

**Acceptance Scenarios**:

1. **Given** `users.manage`, **When** `POST /api/v1/invitations` with email + role ids, **Then** a hashed single-use token is stored with 7-day expiry; a transactional email is enqueued; an audit entry commits in the same transaction; `Idempotency-Key` is honoured.
2. **Given** a valid token for a new email, **When** `POST /api/v1/invitations/:token/accept` with name + password, **Then** user + membership + roles are created atomically; password policy is enforced; tenant is resolved from the token, not client input.
3. **Given** an existing account, **When** accepting, **Then** a membership is added without a new password; cross-tenant role ids are rejected; no permission escalation.
4. **Given** `users.manage`, **When** `POST /api/v1/invitations/:id/revoke`, **Then** a pending invitation is revoked and audited; a used/expired invitation cannot be revoked.
5. **Given** no `users.manage`, **When** inviting/accepting admin-only roles or revoking, **Then** default-deny 403.

### User Story 3 - Transactional email provider abstraction + outbox (Priority: P1)

All outbound mail goes through an `EmailService` writing to `email_outbox` in the same transaction and sending via a provider. No provider secrets are stored in code. Dev/test uses a console/null provider; SMTP is optional and configured only via env. Failure to send never rolls back the business change; the outbox can retry. No new third-party integration is required; a real provider can be injected later.

**Why this priority**: password reset and invitations need reliable mail without coupling to a vendor.

**Independent Test**: Request reset; an `email_outbox` row exists with `status=PENDING`; sending marks `SENT`; a provider error leaves `FAILED` with retry count; no secret in logs; business change persists.

**Acceptance Scenarios**:

1. **FR-EMAIL-1**: `EmailService.enqueue` accepts `{ to, subject, text, html?, template, variables }`, inserts `email_outbox`, and commits with the caller's transaction.
2. **FR-EMAIL-2**: A `EmailProvider` interface (`send`) is implemented by `ConsoleEmailProvider`, `NullEmailProvider`, and `SmtpEmailProvider` (nodemailer-style; only used when `SMTP_HOST` is set). Provider is injected.
3. **FR-EMAIL-3**: Sending is async; `status` transitions `PENDING -> SENT | FAILED`; `attempts`, `lastError`, `sentAt` recorded; no password/token in logs or audit.
4. **FR-EMAIL-4**: A retention sweep purges sent outbox rows older than N days; not organization-secret leaking.

### User Story 4 - Consistent URL-synced filters, sorting, saved views, pagination (Priority: P1)

Every major list (orders, receipts, shipments, invoices, payments, products, contacts, inventory, audit, reports) persists `search`, `status`, `dateFrom`, `dateTo`, `sortBy`, `sortOrder`, `page`, `pageSize`, and filter chips. A saved view stores per-user filters+sorting. Unsupported fields return 400. No matches shows "Clear filters". State survives reload via URL.

**Why this priority**: PRD P1-F002; currently only some pages sync URL.

**Independent Test**: Apply filters on sales; reload; URL and table match. Save a view; switch away/back; view restored. Unsupported sort returns 400.

**Acceptance Scenarios**:

1. **Given** any list, **When** filters/sort/page change, **Then** the client sends server params and updates the URL; allowed fields are validated server-side; `429/400` handled.
2. **Given** active filters, **When** shown, **Then** filter chips render each active filter with a remove control; "Clear filters" resets.
3. **Given** a member, **When** saving a view, **Then** a per-user `saved_views` row stores module + name + filters + sorting; tenant-scoped; deleting removes it.
4. **Given** no matches, **When** filtered, **Then** empty state says no matches + "Clear filters"; unfiltered empty has a create action.

### User Story 5 - Bulk actions on lists (Priority: P1, partly P2)

Multi-select on lists with archive/restore, export selected CSV, and (for drafts) cancel/archive. Destructive actions confirm. Selection survives pagination per page; RBAC enforced per row server-side; partial failures reported.

**Why this priority**: P2-F003; daily time saver; already-CSV export exists.

**Independent Test**: Select N products; export selected; archive selected; confirm; rows updated; forbidden rows rejected; partial result message.

**Acceptance Scenarios**:

1. **Given** `products.write`/`contacts.write`, **When** bulk archiving selected ids, **Then** `POST /.../bulk-archive` runs each in one transaction per item (or a set-based op) inside one tenant-scoped call; audit per item; idempotent re-run.
2. **Given** selection, **When** exporting selected, **Then** CSV contains only active-org selected rows; formula-injection safe; `reports.read` required for reports, module read for entities.
3. **Given** no permission for a row, **When** bulk acting, **Then** that row fails; others not silently skipped; summary shown.
4. **Given** bulk cancel drafts, **When** confirmed, **Then** only valid drafts cancel; invalid state returns conflict per item.

### User Story 6 - Server-backed notifications (Priority: P1)

In-app notifications are persisted, tenant/user scoped, read/unread, dismissible, and generated for events (low stock, overdue invoices, payment received, invitation, password reset, etc.). Bell shows unread count; panel lists with dismiss; optional email digest later. Not the browser-local `lib/notifications.ts` store.

**Why this priority**: current bell is browser-local only; multi-device and events need a server.

**Independent Test**: Trigger low stock; notification row + bell count; mark read; dismiss; tenant isolation; no notification for users without relevant permission.

**Acceptance Scenarios**:

1. **Given** a `notifications` table, **When** an event occurs, **Then** a row is written in the same transaction (or via outbox) with `organization_id`, `user_id`, `type`, `title`, `body`, `record_type`, `record_id`, `read_at`, `created_at`.
2. **Given** `@Authenticated`, **When** `GET /api/v1/notifications`, **Then** only caller's notifications; pagination; `unreadCount`. `POST /notifications/:id/read`, `POST /notifications/read-all`, `POST /notifications/:id/dismiss`.
3. **Given** low-stock threshold breached or invoice overdue or payment recorded, **When** it happens, **Then** appropriate notification(s) created for users with permission.
4. **Given** notification created, **When** email digest enabled, **Then** optional outbox email (not in v1 core).

### User Story 7 - Partial shipments, partial invoicing, backorders (Priority: P1)

A sales order can ship in several shipments; shipped qty ≤ remaining reserved; order status adds `PARTIALLY_SHIPPED`; remaining/backorder shown; cancelling a partially shipped order releases only remaining reservations; one invoice per shipment (or partial per shipment); remaining-quantity tracked; each shipment invoiced at most once excluding void. All P0 idempotency/concurrency/immutability rules apply.

**Why this priority**: PRD P1-F004; v1 currently ships+invoices whole order.

**Independent Test**: Confirm order for 10; ship 4; order PARTIALLY_SHIPPED; stock deducted 4; reservation remaining 6; ship 6; SHIPPED; invoice for first shipment for 4; remaining invoiceable 6; shipped sum ≤ confirmed; concurrency test.

**Acceptance Scenarios**:

1. **Given** `POST /api/v1/sales-orders/:id/shipments` with optional per-line `quantity` ≤ remaining reserved, **When** posting, **Then** partial shipment created; remaining reservations kept; movement deducts shipped; order `PARTIALLY_SHIPPED` then `SHIPPED`; zero-quantity shipment rejected; over-ship rejected.
2. **Given** partial shipment, **When** `POST /api/v1/shipments/:id/invoices`, **Then** invoice covers shipped quantities for that shipment; remaining not invoiced; `PARTIALLY_INVOICED`/`INVOICED` tracking; no double invoice.
3. **Given** `PARTIALLY_SHIPPED`, **When** cancelling, **Then** only remaining reservations release; shipped immutable.
4. **Given** backorder, **When** order page, **Then** shipped/remaining/backorder per line; no reservation for unshipped remaining beyond reserved stock rules.

### User Story 8 - Document output: payment receipt print + invoice PDF export (Priority: P1)

Invoices already print "Operational invoice - not a tax invoice". Add payment receipt print for payments and invoice PDF export. PDF contains organization, document number, dates, lines, totals, payment info, no internal ids; tenant-scoped; `reports.read`/`invoicing.read`; no tax-compliance claim.

**Why this priority**: payments lack printable output; PDF needed for sharing.

**Independent Test**: Print payment; PDF invoice; labels present; no shell/action; no tax claim; organization scoped.

**Acceptance Scenarios**:

1. **Given** a payment, **When** Print, **Then** a print-only receipt renders payment number, date, amount, method, allocated invoices, customer; shell hidden.
2. **Given** an invoice, **When** Export PDF, **Then** server renders PDF `invoice-<number>.pdf`; exact decimals as strings; "Operational invoice - not a tax invoice".
3. **Given** no permission or other tenant, **When** requesting, **Then** 403/404.

### User Story 9 - Role-based dashboard + drill-down (Priority: P1)

Dashboard widgets are filtered by role/permissions and tailored (e.g., warehouse manager sees low stock/inventory; owner sees sales/purchases/receivables; clerk sees tasks). Each metric states calculation, links to detailed report, and has tooltip. Empty orgs show zero + empty-state links. Existing `/reports/kpi-summary` + `reports.read` used; no cross-tenant.

**Why this priority**: showing every feature to every user increases cognitive load; PRD P1-F001 spirit.

**Independent Test**: Member with limited permissions sees only relevant widgets; values match reports; links drill down; p95 <500ms.

**Acceptance Scenarios**:

1. **Given** a role, **When** opening dashboard, **Then** only `kpi` widgets whose source module + permission are available render; module-disabled sections hidden.
2. **Given** a metric, **When** hovering/focusing, **Then** tooltip states calculation; link navigates to filtered report.
3. **Given** no data, **When** rendered, **Then** zero + empty-state link.

### User Story 10 - Audit log CSV export (Priority: P1)

Audit log can export filtered results to CSV. `audit.read`, tenant-scoped, append-only source, formula-injection safe, request-id; no secrets. Existing filters reused.

**Independent Test**: Apply filters; export CSV; rows match; order; no `passwordHash`; formula cells neutralized; cross-tenant excluded.

**Acceptance Scenarios**:

1. **Given** `audit.read`, **When** `GET /api/v1/audit-logs/export.csv` with same filters, **Then** CSV stream; max rows cap; `Content-Type text/csv`; `Content-Disposition attachment`.
2. **Given** no `audit.read`, **Then** 403. **Given** other tenant, **Then** excluded.

### User Story 11 - UI/UX polish (Priority: P1; some P2)

First-run onboarding checklist; consistent skeletons + empty states with next action; table polish (sticky header, column visibility, persistent page size, row-actions menu, filter chips); form safety (unsaved-changes guard, error summary, keyboard-first order entry); contextual help/tooltips + glossary; tablet/warehouse responsive cards + touch targets; accessibility sweep (axe/Lighthouse + fix); toast actions (Undo archive / View order / Open invoice / View payment); role-specific onboarding; searchable help. Dark mode/system + density already shipped; keyboard shortcuts already shipped; document this rather than duplicate.

**Why this priority**: ERP UX recommendations; reduce cognitive load; 8h/day use.

**Independent Test**: Onboarding checklist on first run; skeleton not blank; empty action; sticky header; page size persists; unsaved prompt; keyboard add line; tooltips; axe no critical/serious; tablet screenshot; toast action works.

**Acceptance Scenarios**:

1. **FR-UX-1**: First-run checklist (create product → purchase → receive → sell → invoice) persisted per user/org; dismissible; links; shown only when relevant permission + empty data.
2. **FR-UX-2**: Every list has loading skeleton, empty state (filtered vs unfiltered + action), error + Retry + requestId; no flash-of-empty.
3. **FR-UX-3**: `DataTable` supports `stickyHeader`, `columnVisibility`, `persistent pageSize` (localStorage key per table), `rowActions` menu, `filterChips`.
4. **FR-UX-4**: Forms use same Zod schema client+server; inline errors on blur/submit; disabled+spinner while in flight; error banner with requestId; unsaved-changes `beforeunload` + route-leave guard; error summary; keyboard-first order lines (Enter add, arrows, Escape); order totals.
5. **FR-UX-5**: Contextual `title`/`Tooltip`; glossary (reserved vs available, backorder, void vs cancel); no internal codes in copy; plain labels.
6. **FR-UX-6**: Tablet/wide responsive; tables become cards on small; touch target ≥44px; responsive e2e; forced-colors + reduced-motion + RTL preserved.
7. **FR-UX-7**: Run axe/Lighthouse on every route; fix critical/serious; focus + reduced motion preserved.
8. **FR-UX-8**: Toast `actionLabel`/`onAction` used: Undo archive, View order, Open invoice, View payment; dismissible; not auto-dismissing rate-limit failures.

### User Story 12 - Engineering: test speed, e2e, monitoring, backup, network, performance (Priority: P1; not P0 security relaxation)

Vitest speed profile; core-journey Playwright e2e; error monitoring abstraction + request-id; backup/restore runbook; email outbox; network-floor co-location recommendation; performance baseline checks; CI already mandatory. No new production dependency without measurement + licence. No Redis/microservices. No weakening tenant/auth/audit tests.

**Independent Test**: Vitest environment pooling reduces time without flakiness; one e2e per core journey passes; error event captured safely; runbook steps; perf checks.

**Acceptance Scenarios**:

1. **FR-ENG-1**: Profile + tune Vitest environment/pool; target <30s for single file; keep tests deterministic. (Currently ~110s.)
2. **FR-ENG-2**: Playwright e2e: login → product → purchase → receive → sell → ship → invoice → pay; password reset; invitation; bulk; notifications. Real PostgreSQL; isolated test schema.
3. **FR-ENG-3**: `ErrorMonitor` interface; `ConsoleErrorMonitor`; `SentryErrorMonitor` optional env; no secrets; request-id correlation; logs redacted.
4. **FR-ENG-4**: Backup/restore runbook for PostgreSQL + outbox; retention; restore test; local + Supabase notes.
5. **FR-ENG-5**: `EmailService` outbox + provider; no new dependency unless measured + licence recorded.
6. **FR-ENG-6**: Network floor report; recommend co-locating API + DB; repeat measurements; no hosting change made here.
7. **FR-ENG-7**: Per-endpoint query budgets + per-route bundle budgets remain green; no mandatory check removed.

### Edge Cases

- Password reset for unknown/deactivated email returns same response as known; no account-existence oracle. Tokens hashed, single-use, expiring, rate-limited; concurrent confirm only one wins; sessions invalidated.
- Invitation for existing user; case-insensitive email; duplicate pending invitation; role ids cross-tenant rejected; token reuse; revoked/expired; concurrent accept one wins; no role escalation; `mustChangePassword`.
- SMTP not configured → console/null provider; send failure doesn't roll back business; outbox retry; no token/password in logs; unicode subject; retention.
- Saved view name conflict; unknown filter field; invalid sort; invalid page; pageSize cap; filter chips remove; clear filters; URL back/forward; reload.
- Bulk: empty selection; duplicate ids; cross-tenant ids return 404; no permission; partial failure; idempotent re-run; formula injection; huge selection cap; confirmation.
- Notifications: permission changes; user deactivated; org switch; read/dismiss idempotent; cross-tenant 404; no duplicate; rate.
- Partial shipping: zero qty; over-ship; reserved vs on-hand; concurrent ship; backorder; cancel release remaining; invoice per shipment once; void invoice re-opens invoiceable; decimals exact; idempotency; immutable.
- PDF: unicode; long lines; no internal ids; tenant; exact decimals; "Operational invoice - not a tax invoice"; print CSS; no tax claim.
- UI: keyboard-only; screen reader; RTL Arabic; forced-colors; reduced-motion; small tablet; empty; error; slow network; stale version; unsaved changes; duplicate submit; offline; `mustChangePassword`.
- Audit CSV: formula injection; large export; request-id; no secrets; filters; cross-tenant.
- P0 invariants never weakened; no P3.

## Requirements *(mandatory)*

### Functional Requirements

**Auth/email**
- **FR-001**: `POST /api/v1/auth/password-reset/request` MUST be public, rate-limited, constant-time, return 202 always, enqueue reset email only for active user, token hashed + single-use + expiring.
- **FR-002**: `POST /api/v1/auth/password-reset/confirm` MUST validate token + password policy, replace hash, mark token used, invalidate all user sessions, not disclose cause.
- **FR-003**: `POST /api/v1/invitations` MUST require `users.manage`, tenant-scoped role validation, `Idempotency-Key`, audit-in-tx, 7-day hashed token, enqueue email.
- **FR-004**: `GET /api/v1/invitations`, `POST /api/v1/invitations/:id/revoke`, `POST /api/v1/invitations/:token/accept` MUST exist with default-deny, tenant scope, atomic membership+roles, no escalation; existing user needs no new password.
- **FR-005**: `EmailService` MUST write `email_outbox` in same tx; provider interface; console/null/SMTP; async send; retry; no secrets; retention. No third-party integration required.
- **FR-006**: Login remains generic; `mustChangePassword` preserved; change-password invalidates other sessions; rate limiting unchanged.

**Filters/saved views/bulk**
- **FR-007**: Every list MUST support server `search`, `status`, `dateFrom`, `dateTo`, `sortBy`, `sortOrder`, `page`, `pageSize`, `q`; validated; URL-synced; unsupported → 400. (`P1-F002`)
- **FR-008**: Filter chips + clear + persistent page size + sticky header + column visibility + row actions + `loading` + `emptyFiltered` + `emptyUnfiltered`. (`P1-F006`, `P2-F003`)
- **FR-009**: `saved_views` table + `GET/POST /api/v1/saved-views`, `PATCH/DELETE /api/v1/saved-views/:id`; per-user + org; validated; no permission widening.
- **FR-010**: Bulk endpoints for archive/restore/export/cancel-draft as allowed; per-row RBAC + tenant; atomic per item; audit; idempotent; partial summary; confirm; cap. (`P2-F003`)
- **FR-011**: CSV export already safe (`lib/csv.ts`); selected-only; formula neutralization; exact strings.

**Notifications**
- **FR-012**: `notifications` table + service + endpoints `GET /api/v1/notifications`, `POST :id/read`, `POST read-all`, `POST :id/dismiss`, `unreadCount`; org+user scoped; created in tx/outbox; permission-aware. (replaces browser-local `lib/notifications.ts` core; keep local cache)
- **FR-013**: Events: low-stock, overdue-invoice, payment-received, invoice-issued, order-shipped, invitation, password-reset, partial-shipment; no duplicate; optional email digest later (not required).

**Partial shipments/invoicing** (`P1-F004`)
- **FR-014**: `SalesOrderLine` track `shippedQuantity`/`invoicedQuantity` (or derive from `ShipmentLine`/`InvoiceLine`); `PARTIALLY_SHIPPED` + `PARTIALLY_INVOICED`/`INVOICED` statuses; shipped ≤ reserved/confirmed; remaining/backorder computed; no double count. (schema migration)
- **FR-015**: `POST /sales-orders/:id/shipments` optional per-line quantities (default remaining); partial; reject zero/over; concurrency; `Idempotency-Key`; reservation remaining; `PARTIALLY_SHIPPED` → `SHIPPED`; immutable `ShipmentLine`.
- **FR-016**: `POST /shipments/:id/invoices` (or existing invoice-from-order extended) creates invoice per shipment/partial; shipped-not-invoiced; each shipment invoiced once excluding void; `P1-F004` acceptance.
- **FR-017**: Cancel `PARTIALLY_SHIPPED` releases only remaining; shipped immutable; order `listInvoicableOrders` updated.

**Documents**
- **FR-018**: Payment receipt print (print-only, no actions, no shell; payment + allocations; no tax claim).
- **FR-019**: Invoice PDF export tenant-scoped; exact decimals; `Operational invoice - not a tax invoice`; no internal ids; no tax compliance. (Existing print preserved.)
- **FR-020**: Honest boundaries preserved; no accounting/tax claim.

**Role-based dashboard**
- **FR-021**: Dashboard widgets filtered by permission + module; tooltip calculation; drill-down to filtered report; no data → zero + empty link; `reports.read`. (`P1-F001` spirit; currently `kpi-summary` + hidden modules already partly; complete filtering + tooltips + drill-down.)

**Audit**
- **FR-022**: `GET /api/v1/audit-logs/export.csv` `audit.read`, tenant, filters, formula-safe, no secrets, cap, `requestId`.

**UI/UX** (`P1-F006`, `P2-F001/2/3`, PRD 7.3, WCAG 2.1 AA, design-system)
- **FR-023**: Onboarding checklist + empty states + skeletons + error+retry+requestId; no flash.
- **FR-024**: `DataTable` enhancements + filter chips + persistent page size + `Clear filters`.
- **FR-025**: Form safety + keyboard-first + error summary + unsaved guard; same Zod client/server; disabled+spinner; requestId.
- **FR-026**: Contextual help + glossary; no internal codes; plain labels; tooltips.
- **FR-027**: Tablet/warehouse responsive + touch + cards; forced-colors; reduced-motion; RTL; dark/system + density preserved.
- **FR-028**: Accessibility sweep + no critical/serious; focus; `aria`; toast actions; notifications accessible.
- **FR-029**: Dark mode + keyboard shortcuts already shipped; do not duplicate; document. (`P2-F001/2` satisfied)

**Engineering** (not P0 security relaxation)
- **FR-030**: Profile + tune Vitest speed; keep all tests. (`docs/planimprove` noted ~110s)
- **FR-031**: Playwright core-journey + reset + invite + bulk + notifications e2e; real PostgreSQL; isolated schema. (existing smoke/responsive + `frontend/e2e`)
- **FR-032**: `ErrorMonitor` abstraction + safe reporting + request-id; no secrets. Error-monitoring vendor not forced.
- **FR-033**: Backup/restore runbook + outbox + retention; local + hosted.
- **FR-034**: Network-floor + performance; no hosting change; recommend co-location. Existing Feature 019 invariants preserved.
- **FR-035**: No new production dependency without measurement + licence; no Redis/microservices; no P3.

### Key Entities

- **PasswordResetToken**: id, user_id, token_hash, expires_at, used_at, created_at; organization? user-scoped; not exposed. (tenant via user; no org secret)
- **Invitation**: id, organization_id (+composite FK), email, token_hash, roles (json/ids composite FK), expires_at, accepted_at, revoked_at, invited_by, created_at; org-scoped; no raw token stored.
- **EmailOutbox**: id, organization_id?, to, subject, text/html, template, variables(json), status, attempts, last_error, created_at, sent_at; no secrets. **EmailProvider**.
- **Notification**: id, organization_id, user_id, type, title, body, record_type, record_id, read_at, dismissed_at, created_at; org+user scoped.
- **SavedView**: id, organization_id, user_id, module, name, filters(json), sorting(json), created_at/updated_at; unique (org,user,module,name).
- **ShipmentLine** (existing) + derived shipped/invoiced quantities; **SalesOrderLine** shipped/invoiced; order status `PARTIALLY_SHIPPED`; invoice per shipment; `InvoiceLine`.
- **AuditLog** (existing append-only) + export.

## Constitution Compliance *(mandatory)*

- **I. Tenant isolation:** New tables (`password_reset_tokens`, `invitations`, `email_outbox`, `notifications`, `saved_views`, invitation-role links) carry `organization_id` where org-owned; composite FKs `(organization_id, id)`; token tables resolve tenant from server token, never client `organizationId`; reset token user-scoped; every endpoint has two-org isolation test; cross-tenant → 404; partial shipping org-scoped; saved views per-user+org. `password_reset_tokens` for user not org-owned but joined to user; no org reads.
- **II. Server-enforced authority:** every new endpoint declares permission; reset request `@Public` + rate limit but no existence leak; invitations require `users.manage`; accept `@Public` but token-validated + no escalation; notifications `@Authenticated` own-only; saved views own; bulk per-row checks server; partial ship requires sales permission + module + stock rules server; no client-trust. Default deny; disabled module → 403. Permissions/audit not cached across requests.
- **III. Transactional integrity:** multi-record invitation + membership + roles + audit + outbox atomic; reset atomic; notifications in-tx/outbox; saved views single; bulk per-item tx + summary; partial shipment + reservation + movement + audit + idempotency atomic; invoice per shipment + idempotency; `Idempotency-Key` on posting/invitation/bulk; append-only `email_outbox` history not posted records; shipments/invoices append-only remain; `P1-F004` concurrency/immutability tests. **IV exact decimals unchanged.**
- **IV. Exact decimals:** no new money/quantity floats; partial quantities `NUMERIC(14,3)`; invoiced/shipped exact; money `NUMERIC(14,2)`, unit `NUMERIC(14,4)`, half-up per line persisted; JSON strings; no indexes on decimals; no rounding change. CSV strings.
- **V. Test-first:** failing tests first; tenant isolation, permission, concurrent reservation/ship/payment, duplicate posting, rollback, payment allocation, invoice calc, immutability, audit-in-tx, idempotency, partial-shipment, saved-view, notification, reset/invitation token, outbox; real PostgreSQL; ≥80% critical; CI unchanged green; no weakened checks; no P3. Feature 019 budgets preserved.
- **VI. Modular boundaries:** Auth/Organizations/Users/AccessControl/Inventory/Sales/Invoicing/Reporting/Audit/Platform own tables; cross-module via services in one tx; no circular; `EmailService` Platform; `NotificationService`; no other module reads another's tables; no new module dep without Platform. Existing invariant "stock only Inventory" preserved; `readShippedOrderForInvoice` etc.
- **VII. Honest boundaries:** no tax/accounting/e-invoicing; `Operational invoice - not a tax invoice`; no new claims; PDF/print/outbox no compliance; PRD non-goals unchanged.
- **VIII. Design system + a11y:** tokens `design-system/nexuserp/MASTER.md`; PRD 7.3; skeletons, inline errors, requestId, disabled+spinner, dismissible error+toast, success toast, confirm; keyboard; RTL/AR; dark; forced-colors; reduced-motion; no raw design values; no-gallery; no sample; WCAG 2.1 AA not regressed; `check:design-values`, `check:bundle-budget`, locales en/ar; tablet. **IX. Scope discipline:** P1 (post-P0-green; P0 not reduced); P2 dark/shortcuts/bulk already/partly; no P3; no new dependency; no Redis; no microservices; no weakened tests.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Password reset request→confirm→login completes in <2 min; unknown vs known email responses indistinguishable; token reuse fails; sessions invalidated; 429 when rate-limited.
- **SC-002**: Invitation create→accept→member in <2 min; roles correct; no escalation; expired/revoked/used 410; audited; no admin password set; no email secret in logs.
- **SC-003**: Every outbound mail recorded `email_outbox` in same tx; provider pluggable; send failure doesn't roll back; no new required vendor; console in dev.
- **SC-004**: 100% major lists URL-sync filters+sort+page; reload preserves; unsupported 400; chips + clear; saved view restores; no matches + clear; persistent page size.
- **SC-005**: Bulk selected archive/restore/export/cancel works; RBAC per row; cross-tenant 404; partial summary; confirm; idempotent; formula-safe; no P0 security reduction.
- **SC-006**: Notifications persisted + scoped + unread + read/dismiss; events; no browser-local-only; no cross-tenant; no duplicate; accessible.
- **SC-007**: Partial shipment + partial invoice + backorder correct; shipped+remaining=confirmed; no over-ship; no double invoice; cancel releases remaining; concurrency + idempotency + immutability tests green; exact decimals.
- **SC-008**: Payment receipt print + invoice PDF; `Operational invoice - not a tax invoice`; no shell; no internal ids; tenant; no tax claim.
- **SC-009**: Role-based dashboard shows only permitted widgets; tooltips; drill-down; zero empty; perf <500ms p95; modules hidden.
- **SC-010**: Audit CSV filtered + safe + scoped + no secrets + cap.
- **SC-011**: Onboarding + empty + skeleton + error + table + form + keyboard + help + tablet + a11y (no critical/serious) + toast action; no P0 UX regression; design tokens; en/ar; dark preserved.
- **SC-012**: Vitest single-file <30s target + no flakiness; core e2e green; safe error monitoring; backup runbook; perf + outbox; no new dep; no P3; `npm run lint`, `typecheck`, `test`, `test:integration`, `check:guards`, `build` green.

## Assumptions

- P0 features + Feature 019 green before P1; app uses NestJS+Prisma+PostgreSQL; frontend React 18+Vite TanStack Query; shared Zod; no P3; no microservices/Redis; no tax; `mustChangePassword`, `StaleVersion`, `Idempotency`, `AppException`, `AllExceptionsFilter`, `RetentionService`, `RBAC`, `ModuleGuard`, `TransactionService`, `Inventory`, `Sales`, `Invoicing`, `Reports`, `Audit`, existing `CSV` helpers reused.
- **Email provider**: no real third-party account assumed. `ConsoleEmailProvider` in dev; `NullEmailProvider` in test; `SmtpEmailProvider` optional via `SMTP_HOST/SMTP_PORT/SMTP_USER/SMTP_PASS/SMTP_FROM` env; no provider secret in repo; no new production dependency unless measured + licence; transactional outbox always. If no provider configured, outbox `PENDING` + console; user still gets generic 202. (PRD says no third-party integrations in v1; this abstraction does not require one.)
- **Partial shipping**: pilot default remains full ship if no quantities; partial enabled; one invoice per shipment; existing "one shipment fully ships one order" no longer hard constraint but backward-compatible; `PARTIALLY_SHIPPED` added; shipped can't be invoiced twice. If schema risk, ship partial first then invoicing per shipment in sub-task; tests first. (`P1-F004` reclassify note honoured.)
- **PDF**: server PDF rendering; if no PDF lib, use browser print? Spec requires PDF; no new dep without measurement; can implement via existing? TBD in plan but must not claim print-only as PDF. Minimal PDF via `pdfkit` only if measured + licence. For now implement print receipt + invoice print; PDF task in `tasks.md` requires provider. Need honest.
- **Notifications**: no Redis; DB table; polling/refetch already disabled; manual refresh; no websockets required. Browser-local `lib/notifications.ts` remains cache; server source of truth added.
- **Saved views**: localStorage + server `saved_views`; URL source of truth; no cloud sync beyond user+org.
- **Role-based dashboard**: uses existing membership roles + permissions + organization modules; no new permission; `reports.read`.
- **Engineering**: no new dependency; `ErrorMonitor` no vendor forced; Sentry optional later; backups rely on PostgreSQL; single-branch `main` per constitution; `.specify/feature.json` remains Feature 019 until user switches? (Feature 020 recorded but not forcing selector.) No commit without explicit instruction.
