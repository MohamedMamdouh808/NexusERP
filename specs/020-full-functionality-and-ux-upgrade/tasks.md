# Tasks: Full Functionality and UX Upgrade

**Input**: `specs/020-full-functionality-and-ux-upgrade/spec.md`, `plan.md`, `research.md`, `data-model.md`, `contracts/`
**Prerequisites**: P0 suite green; Feature 019 unchanged; constitution; no commit without explicit instruction; no new dep; tests first. **[P]** parallel. Exact file paths.

## Phase 0: Setup + contracts

- [ ] T001 Confirm `npm run lint`, `npm run typecheck`, `npm test`, `npm run test:integration`, `npm run check:guards`, `npm run build` green on `main`. Do not weaken.
- [ ] T002 [P] Write contracts in `specs/020-full-functionality-and-ux-upgrade/contracts/*` (email-outbox, password-reset, invitations, notifications, saved-views, partial-shipping, documents, dashboard, ux).
- [ ] T003 Reuse `AppException`, `ERROR_CODES`, `AllExceptionsFilter`, `ZodValidationPipe`, `SessionGuard`, `RequirePermission`, `PasswordChangeGuard`, `TransactionService`, `IdempotencyService`, `RetentionService`, `AuditService`, `lib/csv.ts`. No new infra.
- [ ] T004 [P] i18n en/ar keys planned; no raw design values; `design-system/nexuserp/MASTER.md`.

## Phase 1: Foundation — email + reset + invitations (US1,US2,US3)

**Tests first (observe failing; real PG; two-org; permission; idempotency; audit; concurrency; no secret)**
- [ ] T010 `backend/test/integration/password-reset.spec.ts`: unknown vs known 202; token hashed/single-use/expire; policy; invalidate sessions; rate limit; no oracle; tenant; audit; `PasswordChangeGuard`.
- [ ] T011 `backend/test/integration/invitations.spec.ts`: `users.manage`; org role ids; no escalation; 7-day; hashed; accept new+existing; revoke; expired/used; atomic; `Idempotency-Key`; two-org; audit.
- [ ] T012 `backend/test/integration/email-outbox.spec.ts`: same-tx outbox; provider interface; console/null; async; `PENDING->SENT|FAILED`; retry; no secret; send failure doesn't roll back; retention.
- [ ] T013 [P] `frontend/src/features/auth/__tests__/password-reset.spec.tsx`; login forgot link; request/confirm; i18n; requestId; no existence; `frontend/src/features/administration/__tests__/invitations.spec.tsx`.
- [ ] T014 [P] `backend/src/platform/mail/*.spec.ts`; `backend/src/modules/auth/__tests__/password-reset.*.spec.ts`.

**Implementation**
- [ ] T015 Migration `<ts>_password_reset_tokens`: `password_reset_tokens(id uuid pk, user_id uuid, token_hash, expires_at, used_at, created_at, ip?...)`; no raw token; index `(user_id, expires_at)`; not org-owned; append? no RLS issue; immutable rule not needed but no raw read.
- [ ] T016 Migration `<ts>_invitations`: `invitations(id, organization_id, email, token_hash, expires_at, accepted_at, revoked_at, invited_by, created_at, ...)` composite FK org; `invitation_roles(invitation_id, organization_id, role_id,...)` composite; unique pending per org+email; indexes; RLS no policies; no raw token.
- [ ] T017 Migration `<ts>_email_outbox`: `email_outbox(id, organization_id? nullable, to, subject, text, html?, template, variables jsonb, status, attempts, last_error, created_at, sent_at, ...)`; no secret; indexes; no RLS leak; **never readable cross-tenant**.
- [ ] T018 `backend/src/platform/mail/email.service.ts`, `email-provider.ts`, `console-email-provider.ts`, `null-email-provider.ts`, `smtp-email-provider.ts` (optional; no new dep unless measured), `email-outbox.worker.ts`, `retention` hook. `EmailService.enqueue` in caller tx. `SMTP_*` env only.
- [ ] T019 `POST /api/v1/auth/password-reset/request` `@Public` + rate limit; `POST /api/v1/auth/password-reset/confirm` `@Public`; `PasswordResetDto`s; `AuthService.requestPasswordReset` + `resetPassword`; hash token; `argon2` reuse; invalidate `Session`s; audit `PASSWORD_RESET_*`; no info leak; outbox email. No password in logs.
- [ ] T020 `POST /api/v1/invitations`, `GET`, `POST :id/revoke`, `POST :token/accept`; `users.manage`; org scope; role validation; `Idempotency-Key`; atomic `User`+`Membership`+`MembershipRole`+`Audit`+`Email`; existing user path; `mustChangePassword`?; no escalation; token hashed; accept no client org.
- [ ] T021 Admin UI `frontend/src/features/administration/invitations-*.tsx` + `users-page` augment: invite instead of admin password optional; no shared secrets; list/revoke; i18n. Keep existing `scripts/reset-password.cjs` admin fallback.
- [ ] T022 Auth UI `frontend/src/features/auth/forgot-password-page.tsx`, `reset-password-page.tsx`, router `/forgot-password`,`/reset-password`, login link; no existence; i18n; requestId; same password rules; no `mustChangePassword` regression.

## Phase 2: Notifications + dashboard + audit CSV (US6,US9,US10)

- [ ] T030 tests first `backend/test/integration/notifications.spec.ts`; two-org; permission; read/dismiss; no dup; event.
- [ ] T031 Migration `notifications(... organization_id, user_id, type, title, body, record_type, record_id, read_at, dismissed_at, created_at; indexes; composite FK user+org? user not org table; no cross-read)`.
- [ ] T032 `NotificationService` + `GET/POST` endpoints `notifications`, `:id/read`, `read-all`, `:id/dismiss`, `unreadCount`; `@Authenticated` own; events low-stock/overdue/payment/etc; permission-aware; no P3. Keep `frontend/src/lib/notifications.ts` local cache; server source of truth. `frontend/src/components/shell/notifications-center.tsx`.
- [ ] T033 Role-based dashboard `frontend/src/features/overview/*` + `reports.kpi` filtering by `membership.roles` + `organization.modules` + permissions; tooltip; drill-down; empty; no cross-tenant. Existing `reports.read`.
- [ ] T034 Audit CSV `GET /api/v1/audit-logs/export.csv` `audit.read`; same filters; formula-safe; no secret; cap; `Content-Disposition`. Frontend `audit-log-page.tsx` export. `frontend/src/lib/csv.ts`.
- [ ] T035 UI `NotificationsCenter` accessible; toast actions `P1` use existing `actionLabel/onAction`. (existing notifications bell local -> server).

## Phase 3: Filters, saved views, bulk, UX (US4,US5,US11)

**Tests first**
- [ ] `backend/test/integration/saved-views.spec.ts`, `bulk-*.spec.ts`, `frontend` table/filter/form/a11y tests. Real PG for backend; no P0 reduce.
- [ ] Existing `data-table.spec`, `feedback.spec`, `toast-autodismiss`, `router`, `locales`, `keyboard`, `responsive.spec`, `reduced-motion`, `forced-colors` preserved.

**Filters/saved views**
- [ ] T040 Migration `saved_views(id, organization_id, user_id, module, name, filters jsonb, sorting jsonb, created_at, updated_at; unique(org,user,module,name); composite; RLS)`.
- [ ] T041 `GET/POST /api/v1/saved-views`, `PATCH/DELETE :id`; own+org; validated; no permission widening; `@Authenticated`. Reuse `useSearchParams`. No P3.
- [ ] T042 Every list `products,contacts,inventory,sales,purchasing,invoicing,payments,audit,reports`: server `search/status/dateFrom/dateTo/sortBy/sortOrder/page/pageSize`; allowed; URL; reload; chips; `Clear filters`; empty filtered vs unfiltered; `loading`; saved views; page size persistent. Existing `useDebouncedValue`, `DataTable`. **No raw**.

**Bulk** (`P2-F003`, P1 where required)
- [ ] T043 `DataTable` `rowSelection`, `rowActions`, `bulkActions`; select page; no cross-tenant; confirm. `POST /products/bulk-archive`, `/contacts/bulk-archive`, etc as permission; `cancel` drafts; export selected; per-row RBAC; atomic per item; audit; idempotent; partial summary; cap. `lib/csv.ts`. Keep `confirm-dialog`.
- [ ] T044 Not already implemented: bulk on sales/purchasing/invoicing maybe P1 partial; keep P0. No P3.

**UX/UI** (`P1-F006`,`P2`,PRD 7.3,WCAG)
- [ ] T050 `OnboardingChecklist` + `EmptyState` + `Skeleton` + `ErrorState` + `filter-chips`; first-run; no flash; action; dismiss; per-org persisted. Reuse.
- [ ] T051 `DataTable` `stickyHeader`, `columnVisibility`, `persistent pageSize`, `rowActions`, `filterChips`, loading/empty/error; keyboard; no raw.
- [ ] T052 Forms `react-hook-form` + Zod same; inline blur/submit; server-authoritative; disabled+spinner; requestId; `UnsavedChangesGuard`; `error summary`; no duplicate. **Keyboard-first order lines** sales/purchasing: Enter add, arrows, Escape, totals. No P0 change.
- [ ] T053 Contextual help `Tooltip`, `title`, glossary (`reserved`,`available`,`backorder`,`void`,`cancel`,`draft`,...); no internal codes; plain; i18n. Searchable help minimal. No raw.
- [ ] T054 Tablet/warehouse responsive + touch 44px + cards + `forced-colors` + `prefers-reduced-motion` + RTL + dark preserve; `app.css` tokens. `frontend/e2e/responsive.spec.ts`. No raw.
- [ ] T055 A11y sweep `axe`/Lighthouse every route; no critical/serious; focus; aria; toast; notifications. Existing focus trap etc. No P0 reduce.
- [ ] T056 Toast actions (Undo archive, View order, Open invoice, View payment); existing `Toast`. no auto-dismiss rate-limit. no P3.
- [ ] T057 **Dark mode/system + density + keyboard shortcuts already shipped** (`P2-F001/2`, `lib/theme.ts`, `use-appearance`, command palette, shortcuts, profile). Don't duplicate; add e2e + doc. **Partial `P2-F003`.**

## Phase 4: Partial shipments + partial invoicing + backorders (US7 / P1-F004)

**Tests first; concurrency; idempotency; immutability; exact; two-org; no double.**
- [ ] T060 `backend/test/integration/partial-shipping.spec.ts`; `partial-invoicing.spec.ts`; concurrency; cancel; no double; `ORDER_SHIPPED` etc adjust; existing full-ship remains.
- [ ] T061 Migration `<ts>_partial_shipping`: `sales_order_lines.shipped_quantity NUMERIC(14,3) NOT NULL DEFAULT 0`, `invoiced_quantity NUMERIC(14,3) NOT NULL DEFAULT 0`; `sales_orders.status` allow `PARTIALLY_SHIPPED`; invoice linkage per shipment; `ShipmentLine` unchanged; checks shipped≤quantity, invoiced≤shipped; no floats; immutable triggers; composite. **No edit applied migrations.**
- [ ] T062 `SalesService.shipOrder` accept optional per-line quantities; default remaining; reject zero/over; reservation remaining; `PARTIALLY_SHIPPED`; `Inventory.postShipmentMovement` shipped only; `Idempotency`; concurrency locks; `Cancel` release remaining; `listInvoicableOrders` + `readShippedOrderForInvoice` updated. No cross-module table write.
- [ ] T063 Invoicing `POST /api/v1/shipments/:id/invoices` or extend existing invoice-from-order; per-shipment; shipped-not-invoiced; no double; void reopens; `P1-F004`; exact; `Idempotency`. Existing `POST /sales-orders/:id/invoices` remains for full-order compatibility. No `P3`.
- [ ] T064 UI partial ship dialog quantities; `PARTIALLY_SHIPPED`; remaining/backorder; per-shipment invoice; `OrderDetail`; no `P0` reduce. `sales-client`, `invoicing`. i18n.

## Phase 5: Documents (US8)

- [ ] T070 Payment receipt `print` print-only no shell/actions; payment + allocations; `invoicing.read`; tenant; no tax; `frontend/src/features/invoicing/payment-*`. Existing invoice print.
- [ ] T071 Invoice PDF `GET .../invoices/:id/pdf` or `POST export`; server render; exact strings; `Operational invoice - not a tax invoice`; no internal ids; tenant; no tax. **No new dep unless measured + licence.** If no PDF lib, implement minimal PDF or keep print but do not mislabel; task incomplete if no PDF. No `P3`.
- [ ] T072 `honest boundaries` tests; no accounting/tax claim; print + PDF + label.

## Phase 6: Engineering (US12)

- [ ] T080 **Vitest speed** `frontend/vitest.config.ts`, `frontend/src/test/*`; profile; pool; target <30s single; no flaky; keep env; measured. Existing ~110s note. No P0 reduce.
- [ ] T081 **E2E** `frontend/e2e/*.spec.ts` + `playwright.config.ts`: login → product → purchase → receive → sell → ship (partial) → invoice → pay; reset; invitation; bulk; notifications; print/PDF; real PG `nexuserp_test`; no public; `npm run test:e2e`. Existing smoke/responsive preserved.
- [ ] T082 **ErrorMonitor** `backend/src/platform/error-monitoring/*`, `frontend/src/lib/error-monitoring.ts`; console; optional; safe; no secrets; request-id; `AllExceptionsFilter` still. No vendor forced. 
- [ ] T083 **Backup/restore runbook** `docs/operations/backup-restore.md` + `docs/operations/error-monitoring.md`; PostgreSQL; outbox; retention; local + Supabase; restore test; no secrets.
- [ ] T084 **Email retention** add `RetentionService` sweep `email_outbox` sent; password reset/invitation cleanup; no secrets. Existing retention `login_attempts`/`idempotency`.
- [ ] T085 **Network floor/performance** preserve Feature 019; `docs/performance-after.md`; recommend co-locate; no hosting change; query/bundle budgets. `X-Query-Count`, `Server-Timing`.
- [ ] T086 No new production dep; if email PDF `nodemailer`/PDF added, record measurement + licence; no Redis; no P3; no weakening.

## Final gate

- [ ] Full `npm run lint && npm run typecheck && npm test && npm run test:integration && npm run check:guards && npm run build && npm run test:e2e && npm run check:bundle-budget && npm run check:migrations`. No P0 regression. No P3. No commit without explicit instruction. Report implemented vs not; no false "done".

*(Tasks are the full Feature 020 plan. Not every task is complete in this turn; see implementation status in response.)*
