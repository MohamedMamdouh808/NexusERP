# NexusERP UX Improvement Plan — Detailed

> Status: **IMPLEMENTED** (2026-11-22). This document captured the design for the
> 12 improvement areas reviewed against the codebase (`frontend/src/**`). See the
> "Implementation status" appendix at the end for what shipped.

---

## 1. Toast feedback lifecycle (highest value — affects most pages)

### Problem (verified)

Toasts are rendered inline as rows (e.g., `frontend/src/features/sales/orders-tab.tsx`,
`frontend/src/features/sales/order-detail-page.tsx`,
`frontend/src/features/products/product-detail-page.tsx`). They are dismissible via
`onDismiss`, but **no code ever auto-dismisses them** — every `pushToast` →
`dismissToast` call site relies on a manual X click. A success toast like
"SO-000123 confirmed" sits on the page until someone notices it and clicks.

The `Toast` component (`frontend/src/components/ui/toast.tsx`) and its CSS
(`frontend/src/styles/app.css` `.toast-container`, `.toast`, `.toast--success` etc.)
exist, but there is **no `.toast-container` element in the DOM** — toasts are inline.

### Ideas (detailed)

1. **Auto-dismiss timers.** Each page holds a `useState<Toast[]>`; add a
   `useEffect` per toast (or a shared `pushToast` helper with a `duration` parameter)
   that calls `setTimeout(dismiss, ms)`:
   - Success: **4–5 s** (all success paths — create, confirm, ship, cancel,
     restore, invoice-create, "name updated", etc.)
   - Failure: **15 s** (action failed; the user may need to read/retry).
   - Informational: **15 s**.
   - Never auto-dismiss: `role="alert"` failures with `retryAfterSeconds`
     (rate-limit), password-change confirmations, critical warnings (e.g.,
     "cannot modify currency because documents exist").
   Cleanup with a per-toast timer ref — dismiss early if the user clicked X
   (guard: only fire timeout if still present).

2. **Sticky toast stack (fixed container).** Create a `frontend/src/components/ui/toast-stack.tsx`:
   a `ToastContainer` (rendered once by `AppShell` so pages don't duplicate markup) that
   - is **fixed, `inset-inline-end`, bottom (or bottom-right)** — standard feedback position.
   - Holds up to N toasts (e.g., 6) with newest first or stacked; overflow → scroll or collapse.
   - On mount of a new toast: fires an **enter animation** (scale-in + opacity) with
     `prefers-reduced-motion` honored (pattern exists in
     `frontend/src/components/ui/__tests__/reduced-motion.spec.tsx`).
   - Exposes the same API pages use today: `pushToast(tone, message, opts?)`. Actually, since
     today's `pushToast` is page-local state, the cleanest migration: introduce a
     module-level **event-emitter toast store** in `toast.tsx` or a new `toast-store.ts`
     (zustand-free: `useSyncExternalStore`) so pages call `toast.success(msg)` and the
     shell-level stack renders them. Update every caller (`orders-tab.tsx`,
     `order-detail-page.tsx`, `product-detail-page.tsx`, `products-page` — products list
     uses toasts? — check — `useState` in `orders-tab`/`order-detail`; the `Toast` action
     pattern is only on `order-detail-page.tsx` line 271 for the navigation notice).
   - Pressing `Enter`/dismiss moves keyboard focus off the stack (no focus trap needed —
     toasts aren't interactive).

3. **Toast `actionLabel`/`onAction` (currently unused).** The `Toast` component supports an
   action (`toast.tsx` lines 26-30). Good use cases found:
   - `order-detail-page.tsx:271` — after navigating to an order, the "notice" toast says
     "SO-000123 saved". Add action: **"View"** → link to the order detail page.
   - `product-detail-page.tsx` — after archive, add **"Undo archive"** (allowed with the
     server-side guard: product has no stock, or user has the permission).
   - After "create invoice from order" — add **"Open invoice"** → navigates to the invoice detail.
   - Payment-recorded toasts — add **"View payment"**.

4. **Confirmation-before-blocking warnings (permanent toasts are wrong):**
   - When a customer changes currency on `settings/organization` — the
     `MODULE_DISABLED`/`CURRENCY_LOCKED` path (backend
     `organization-lock.service.assertCurrencyMutable`) already blocks writes.
     A *user-facing* improvement: `settings/organization/general-card.tsx` — let the user
     see *why* a field is locked (e.g., a dedicated banner "Currency locked because documents exist").

### Implementation sketch

```ts
// toast.ts
import { useSyncExternalStore } from 'react';

type ToastTone = 'success' | 'failure' | 'informational';
interface ToastState { id: string; tone: ToastTone; message: string; durationMs: number | null }

const listeners = new Set<() => void>();
const toasts: ToastState[] = [];
function emit() { listeners.forEach((l) => l()); }

export function pushToast(tone: ToastTone, message: string, opts?: { durationMs?: number; action?: { label: string; onClick: () => void } }) {
  const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2)}`;
  toasts.push({ id, tone, message, durationMs: opts?.durationMs ?? (tone === 'success' ? 4000 : 15000) });
  emit();
  const t = setTimeout(() => {
    const i = toasts.indexOf(t);
    if (i >= 0) { toasts.splice(i, 1); emit(); }
  }, toasts[toasts.length - 1].durationMs);
  // On dismiss or unmount, clear timer.
}

export function useToasts(): readonly ToastState[] {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => listeners.delete(cb); },
    () => toasts,
    () => [],
  );
}
```

And a `ToastStack` in `AppShell`:

```tsx
function ToastStack() {
  const toasts = useToasts();
  return (
    <div className="toast-stack" aria-live="polite">
      {toasts.map((t) => (
        <Toast key={t.id} id={t.id} tone={t.tone} message={t.message}
               actionLabel={...} onAction={...} onDismiss={() => dismissToast(t.id)} />
      ))}
    </div>
  );
}
```

Migrate callers (`orders-tab.tsx`, `order-detail-page.tsx`, `product-detail-page.tsx`)
from `useState`-based toasts to the new store. Add CSS for `.toast-stack` (fixed, bottom-right,
reusable with design tokens).

### Acceptance criteria

- Success toasts disappear after ~4-5s automatically; failure after ~15s; never disappear for `retryAfterSeconds`-bearing failures (currently none, but plan for the rate-limit path in `lib/api-client.ts` `isRateLimited` + `describeFailure`).
- Toasts do not block page content; on narrow screens they are horizontal, vertically stacked (max 3), above the terminal edge (safe-area).
- Keyboard users can read toast content (announced by screen reader), can dismiss with `Space`/`Enter` and focus returns.
- Reduced-motion: enter animation off, but auto-dismiss still works.

---

## 2. Dashboard (`frontend/src/features/overview/dashboard-page.tsx`)

### 2a. Fix stale copy in the "no widgets" state

**Problem:** `dashboard-page.tsx` (line 205-217) shows when `!widgets.hasAnyWidget`:

> "This is sample data, not your organization's records; the dashboard is not connected yet. Sales, orders, stock and invoice figures will appear here when records are available."

This is **false** — the dashboard is data-connected (every figure comes from real
backend endpoints; the checklist uses real counts). It looks like a hedge/lie.

**Fix:** Rewrite with real states:
- `hasAnyWidget === false` → welcome card: greeting ("Good morning, NAME"), the org name, a
  bullet list of real-time sources ("Revenue from issued invoices", "Outstanding receivables
  aging", "Low-stock alert counts") with links, and quick-action buttons.
- Keep `FirstUseChecklist` visible when a user has no data but has modules — already there.

### 2b. KPI flash-of-zero

**Problem:** `kpiCard('salesTotal')` returns `{ key, label, value: '0.00', unit: 'money' }`
when the `kpis` query hasn't resolved yet (lines 219-280). The user sees "$0.00" on
Sales, Purchases, Outstanding, etc. for ~1-2s — looks like a real zero.

**Fix:** Gate the analytics section on `!kpis.isPending` or render `<Skeleton>` placeholders:

```tsx
{permissions.reports && (
  <section ...>
    <h2>Analytics</h2>
    {kpis.isPending ? (
      <div className="overview-page__kpis">
        {Array.from({ length: 8 }, (_, i) => <Skeleton key={i} label="Loading KPI…" />)}
      </div>
    ) : (
      <div className="overview-page__kpis">{...existing...}</div>
    )}
  </section>
)}
```

The layout shifts a bit; mitigate with `min-height: 11rem` (already on `.overview-page__kpis > *`).

### 2c. Attention count on the sidebar

**Problem:** `useCachedAttentionCount()` (in `use-dashboard.ts`) drives the **Overview
badge only** (`sidebar.tsx` line 61: `{entry.label === 'Overview' && attentionCount > 0 && ...}`).
Other nav entries (Invoicing, Sales, Purchasing, Inventory) that could be attention-worthy
(e.g., invoices over due date, confirmed orders older than 24h, low stock) don't show counts.

**Fix:**
1. Extend `AttentionItem`-like data: add a `navBadge` field to `AttentionSectionItem`? Actually
   `AttentionSectionItem` is for the attention section. Create a **separate** `NavAttention`
   registry (in `sidebar.tsx` or new `nav-attention.ts`) with:
   ```ts
   type NavAttention = { path: string; labelKey: string; countQuery: UseQueryResult<number|null>; visible: (permissions, session) => boolean };
   ```
   2. Wire the sidebar to compute `hasAttention(path)` and render `.sidebar-nav__badge` on those entries.
   3. Queries to extend (reuse `useCachedAttentionCount`):
   - Invoicing: `GET /api/v1/invoices?overdue=1&pageSize=1` (exists — `getReceivablesAging` has a sibling `outstandingInvoices`; use `/invoicing?overdue=1` from `listInvoices({ overdue: true, pageSize: 1 })`)
   - Sales: `GET /api/v1/sales-orders?status=CONFIRMED&pageSize=1` (exists — `listSalesOrders({ status: 'CONFIRMED', pageSize: 1 })`)
   - Purchasing: `GET /api/v1/purchase-orders?status=CONFIRMED,PARTIALLY_RECEIVED&pageSize=1` (exists — `listPurchaseOrders`)
   - Inventory: `GET /api/v1/stock-balances?lowStockOnly=true&pageSize=1` (exists — `listStockBalances({ lowStockOnly: true, pageSize: 1 })`)
   - Audit: `GET /api/v1/audit?userId=<me>` — nah, skip.
   - Products/Contacts/Repairs: no attention needed.
   3. Hide badge when count is 0; add a small numeric badge (CSS `.sidebar-nav__badge` already exists).
   4. Use `useCachedAttentionCount`-style "zero-fetching" — the sidebar uses `query.data?.total ?? 0` on
      preloaded queries; this already works (`useCachedAttentionCount`).

### 2d. Dashboard attention card — link to details

While in the dashboard: `AttentionSection` rows link to `/invoicing?overdue=1` etc. — good.

---

## 3. Detail pages & consistency

### 3a. Order detail (`frontend/src/features/sales/order-detail-page.tsx`)

- **Localize `orderDate`:** line 345 `<dd>{order.orderDate}</dd>` is a raw ISO string (e.g.,
  `2026-11-15T12:34:56.000Z`). Use `formatDate` from `lib/i18n-format` for locale-correct
  date formatting (MMM D, YYYY) — consistent with other detail pages.
- **Show document version:** add `{order.version}` next to the status badge in `PageHeader`
  (e.g., `StatusBadge(v2)`) — lets users see optimistic-lock state after edits. Add to
  `PageHeader` a `secondaryActions` slot or a `StatusBanner` below: `<span className="...">` — keep simple:
  `primaryAction` currently shows `<Badge status={status}/>`; add a small text next to it.
- **Auto-refresh on visibility:** orders page doesn't invalidate on window focus (React Query
  default off — `query-client.ts`). Add `refetchOnWindowFocus: true` for read queries? Actually the
  comment says heavy lists shouldn't refetch; but detail pages could. Could add `staleTime`/`refetchOnWindowFocus`
  for order detail specifically. Minor — add `refetchOnWindowFocus: true` on `useSalesOrder`.

### 3b. Trusted advisory, not blocking (sales)

**Observed:** `product-new-page.tsx` (and presumably `product-edit-page`) already implements the
"duplicate name advisory" pattern — a name typed into the form that matches an existing product
shows a **muted advisory** with a link to the duplicate's detail page ("You already have a product
named 'Widget'. View it.").

**Extend the pattern:**

1. **Sales form (`sales/order-form.tsx`):** when creating a sales order with the same customer
   and warehouse as an existing **draft**, show a soft advisory below the header card:
   "Similar open draft for the same customer and warehouse. Linking them: [View draft]". Use
   `useSalesOrders({ customerId, warehouseId, status: 'DRAFT', pageSize: 5 })`-style search;
   the backend `listSalesOrders` supports `search`? — verify (`listSalesOrders` DTO — check).
2. **Confirm short/stock advisory:** the current behavior (line 38: advisory note per line
   "Only available X of Y") already warns inline at draft time. **Extend:** if the user tries to
   **confirm** with insufficient stock, the backend refuses (`INSUFFICIENT_STOCK`). The ConfirmDialog
   shows the error inline (good). Better: pre-confirm advisory before opening the dialog —
   compute short items from `useStockBalances` + line quantities client-side and show a gentle
   warning banner above the dialog ("3 line items exceed stock. Continue anyway?") with a
   "Try fixing" → navigate to inventory. This is a **UX accelerator** — avoids a round trip.
3. **Modify-cancel advisory:** when editing a draft that already has stock reservations
   (draft created → stock is reserved in editable state? — the code reserves only at confirm) —
   skip.

### 3c. `formatDateTime` for `orderDate` — `formatDateTime(order.orderDate, language)`

---

## 4. Order form (`sales/order-form.tsx`) & orders tab (`sales/orders-tab.tsx`)

### 4a. `useStockBalances` availability map

- **Problem:** `useStockBalances({ warehouseId: form.warehouseId || undefined, pageSize: 200 })`
  (order-form.tsx line ~101) — backend clamps `pageSize` to `maxPageSize: 100`
  (`list-stock-balances.dto.ts` line 20-22). For organizations with >100 products
  per warehouse, the availability map is silently incomplete, so:
  - The advisory "Only available X of Y" may show the wrong X, or
  - Availability warnings for products beyond 100 won't show at all.
- **Fix:**
  1. **Backend (additive, runtime-validated schema — no migration):** add
     ```ts
     productId: z.string().uuid('Invalid product id.').optional(),
     ```
     to `listStockBalancesSchema` and honor it in the SQL (`AND p."id" = ${params.productId}::uuid`).
  2. **Frontend:** when a line's product is selected, call
     `useStockBalances({ productId: line.productId, warehouseId })` (one call per line — but the form
     has many lines; dedupe with a memoized set of productIds and use one query per unique
     productId via a composite key — or simpler: reuse one call with a `productId` for the
     selected product, with a small debounce). Actually simpler and adequate: keep the single
     full-warehouse query but ask for `pageSize: 100` and additionally call per-line for products
     beyond 100? Too complex. **Simplest good-enough fix:** (a) honor `productId` on backend,
     (b) frontend: for the advisory, fetch **stock by productId** when the user edits the line —
     one tiny call per edited line. Or: keep the availability as advisory (from the pageSize-100 map)
     and add a *hard gate* at confirm time (backend already does).
  3. Actually, wait — the `available` map is used ONLY for the advisory note; the confirm path
     is the authority (backend refuses with `INSUFFICIENT_STOCK`). So the completeness matters
     less than a clean UX: pre-confirm advisory should be **trustworthy**. Plan: (i) backend
     `productId` filter, (ii) frontend: advisory for lines whose product is in the map, plus
     an advisory when any product is NOT in the map ("Stock availability data incomplete — the
     confirm will check for real."). Hmm — even better: since backend confirm is authoritative,
     at confirm time, the dialog shows the precise error. The advisory is opportunistic.
     So simply: fix the map to be complete by using the backend `productId` filter for lines
     outside the map, or a second page through the full list. **Decision:** add backend `productId`
     filter; frontend calls it per line with memoization (only for selected products), noting advisory is not the authority.

- **Smaller issue:** `available` is read as `balance.available` — verify `StockBalanceRow.available`
  exists in the frontend client (`inventory-client.ts` line ~9) — yes: `readonly available: string`.

### 4b. Products picker in the sales form — typed search

**Problem:** `useProducts({ status: 'active', pageSize: 100 })` in `order-form.tsx` (line ~95)
gives a fixed alphabetical list of ≤100 products. Users can't see new/unarchived products
beyond 100 (common for growing catalogs).

**Fix:**
- Replace with `useProducts({ status: 'active', search: term, pageSize: 25, pageSize big })`. The
  backend `products-page` uses `search` on `listProducts`; does `useProducts` accept `search`? Yes
  (`products-page` passes `search: search.trim() || undefined`).
- Add a debounced input above/near the `LineItemsEditor` when a new product is being picked.
- Simpler alternative: raise pageSize to max supported (backend caps at `maxPageSize: 100`?
  `PRODUCT_LIST_DEFAULTS` — check backend). Verdict: **typed search with pageSize 25 is strictly better**.

### 4c. Orders tab actions — `<a>` → `<Link>`

`orders-tab.tsx` line ~190: `render: (row) => <a href={`/sales/${row.id}`} className="inventory-product-link"><span className="mono">{row.number}</span></a>`. Change to
`<Link to={...}>` so navigation is client-side (consistent with `products-page` line ~105).
Same class name is already used by `contacts-page`, so the visual treatment stays.

### 4d. Full orders tab empty state

`orders-tab.tsx` lines 280-293: two different empty states (no filters vs filtered). Good.

---

## 5. Reports

### 5a. `document-statuses-page.tsx` — raw JSON in `<pre>`

**Problem:** The page (lines 20-31) renders `<pre style="white-space: pre-wrap">{JSON.stringify(data, null, 2)}</pre>` — a raw object dump with hex codes, not a friendly interface.

**Fix:** Replace with:
1. A proper summary card: totals per table+status (counts + total amounts).
2. A structured table: one row per (table, status) with count + total + a drill-down link to the
   corresponding page (e.g., `/sales` filtered by status — but `/sales` list doesn't have a status
   query param? It does: `status` — yes, `orders-tab` has `status` filter; others too — link where
   applicable).
3. Keep a details toggle: the JSON dump as a separate "raw" button (for operators).
4. Use the existing `DataTable`/`TableContainer` + `formatMoneyLocalized`.

**Sample shape:**
```
Document statuses (today)
┌────────────────────────────┬─────────┬─────────────┬────────────────┐
│ Table                      │ Status  │ Count       │ Total Amount   │
├────────────────────────────┼─────────┼─────────────┼────────────────┤
│ Sales orders               │ SHIPPED │ 1           │ $30.00         │
│ Purchase orders            │ RECEIVED│ 1           │ $50.00         │
└────────────────────────────┴─────────┴─────────────┴────────────────┘
```
Plus totals per table (sum of counts). The `Shipments` row has count only (NULL status per backend).

### 5b. Reports auto-refresh

**Observation:** Dashboard refreshes every 60s (`dashboard-page.tsx` line 183-188). Reports pages don't refresh at all — orders created elsewhere never show up.

**Fix:** Add a **Refresh button** in each report page using `useQueryClient().invalidateQueries()` on its query keys — with an "Auto-refresh off/on" toggle (default off). Since reports are read-only analytics, default `staleTime: 5min` is already set globally — auto-refresh optional.

---

## 6. Auth screens

### 6a. Login (`login-page.tsx`)

- Add a **"Show password" toggle**: a small `Icon name="eye"` button that toggles `type` between `password` and `text` (native `<input type="password">` with a `show` toggle). Pattern: keep aria-pressed state. Many auth pages already have this; improves mobile typing and trust (user sees what they type).
- **Empty-state password check:** if password is empty on blur, consider showing the strength indicator — but login doesn't need one (it's for new accounts). Skip.

### 6b. Register (`register-page.tsx`)

- **Add an inline password strength meter** (4 states:
  - "Too short" (<12) — `auth.register.passwordMinLength` exists.
  - "Add an uppercase letter" (missing A-Z).
  - "Add a digit" (missing 0-9).
  - "Good" (all rules met — `validateRegistration` has the full rule: `PASSWORD_RULE`).
  - Never green-out visually if user has 12+ chars but missing digit — show graded states.
- State the rule **visibly**: "At least 12 characters with uppercase and digit" (already `PASSWORD_RULE` const; render as helpText under the password field).

### 6c. Login — "Show password" is high-value for new users.

---

## 7. Command palette (`command-palette.tsx`)

**Current:** palette lists nav (via `NAVIGATION` flatMap — available entries only), plus real-record search for:
- Products (5 results)
- Contacts (5 results)
- Purchase orders (5 results)
- Sales orders (5 results)
- Invoices (5 results)
- Payments (5 results)

**Missing "New" actions (plan):**
Add a **Create section** to the palette:
```
Create
  New Sales Order            (→ /sales/new)
  New Product                (→ /products/new)
  New Contact                (→ /contacts/new)
  New Purchase Order         (→ /purchasing/new)
  New Invoice                (→ /invoicing/new? — backend doesn't have /invoicing/new route! — check backend routes)
  Open Audit Log             (→ /audit-log)
```
Wait — the invoice creation route: backend `invoicing.controller` — does it expose `/invoices/new`? No — invoices are issued from orders or payments recorded via payments/new. So "New Invoice" doesn't fit. Offer instead:
```
  Record payment (new)       (→ /invoicing/payments/new)
```
Also "New role" and "Add module" (user is admin).
- Add "Open Settings/Organization"? Already visible in nav.

**Also:** make palette search **case-insensitive** — already `.toLowerCase()`. **Fuzzy search** — nice: match "sord" → sales orders. Optional.

**Palette behavior:**
- On open, focus first item? currently focuses the input. Fine.
- Enter on an item: navigate + close. Currently open only on Esc/focus? — check the rest of the file.

**Backend check:** `/invoicing/new` doesn't exist — skip or use "New payment (record)" as above.

---

## 8. Navigation & Shortcuts

### 8a. Extend `g`+letter shortcuts

Current (`app-shell.tsx` line 32-42):
```ts
const shortcuts: Record<string, string> = {
  o: '/', s: '/sales', i: '/inventory', p: '/products',
  c: '/contacts', r: '/reports', v: '/invoicing', u: '/users',
};
```
Add:
```ts
h: '/',        // Home/overview
g: '/goods'?   // purchasing is "P" but no route? — /purchasing — add 'g': '/goods'? — routes: /purchasing. So 'g' = '/purchasing'? — 'p' is products. Use 'w' for purchasing? Hmm.
```
Let me inventory the routes: `/` (Overview), `/sales`, `/products`, `/contacts`, `/inventory`, `/purchasing`, `/invoicing`, `/reports`, `/users`, `/audit-log`, `/settings/organization`, `/profile`.
Existing letters: o, s, i, p, c, r, v, u. Missing: `/`, `/audit-log`, `/purchasing`, `/users/roles`, `/profile`, `/settings/organization`.
Plan:
```ts
o: '/', h: '/',           // overview
s: '/sales',
i: '/inventory',
p: '/products',
c: '/contacts',
r: '/reports',
v: '/invoicing',
u: '/users',
a: '/audit-log',           // audit
d: '/settings/organization'? — 'd' is free. Or skip.
```
Add 'a' → '/audit-log', 'd' → '/settings/organization', maybe 'w' → '/purchasing'.

### 8b. Permission-aware shortcuts

At show-time: filter shortcuts by the user's permissions (e.g., 'a' only if audit.read; 's' only if sales.read — well sales read is always true? — some apps hide read shortcuts when all content is hidden). Simple: show only if the target route is reachable (check `isModuleEnabled`/permissions). Nice small win.

---

## 9. Accessibility & Micro-polish

### 9a. DataTable pager
- Add `aria-label`s: `t('ui.table.goToPreviousPage')`, `t('ui.table.goToNextPage')`; also `role="group"` on pager container.

### 9b. Badge inside table cells — double announcements
- `Badge` in `orders-tab.tsx` row (line 202: `<Badge status={row.status}>{t(`sales.status.${row.status}`)}</Badge>`) — add `aria-hidden`? Actually — the badge IS the status text; the surrounding `role="table"` announces the cell text twice? Table cells aren't role="cell" with text; screen readers announce row+cell content when you navigate. `role="status"` on the badge makes it polite — could cause the status to be announced at a different time. Minor. Verdict: **remove `role="status"` from badges in table cells** (keep it in detail-page badges).

### 9c. Sidebar "Turned off" — when a module is off, the entry shows "Unavailable" — fine.

### 9d. Empty-state actions — use permission-aware `to` links (done via `hasPermission` gate on the button/aria).

---

## 10. Trust & Reassurance

### 10a. Order detail version display
Covered in #3a: add `{order.version}` to the status area or top.

### 10b. Drafts are not auto-saved
The order form is explicit-save; consider "Save draft" reminders. Skip.

### 10c. "Open reports" navigation from KPI cards — done.

---

## 11. Out of scope (mention only)

- CSV export buttons (needs new backend endpoints; ~1-2 days with features).
- Undo-archive.
- Customizable dashboard (admin personalization; high effort).
- Left-pane "my urgent items" screen — covered by the "Needs attention" card; a separate screen is high value for new-user flow.
- Right-to-left polish details.
- Offline/adaptive mode.

---

## 12. Notable positive patterns to keep

1. **Stale-version handling:** After editing, refresh and show version badge; after `STALE_VERSION` 409 on confirm, dialog shows the message and the user retries. Good.
2. **Idempotent mutations via `Idempotency-Key`** on confirm/ship/cancel — spec-compliant.
3. **Telemetry planning:** The 5s toast-timer plan doubles as a telemetry hook: every toast can be recorded server-side via the `fetch` event (like `performance.intercept_origin`). Plan: `window.fetch` wrapper in `lib/api-client.ts` that calls `self.__toast_telemetry?.({ toastId, readMs, tone })` after auto-dismiss. This is the telemetry vehicle (Feature 019 precedent).
4. **print.css:** already hides toasts/sidebar — good.
5. **Attention-aware sidebar** — planned as #2c.

---

## Recommended first wave (if we want to implement later)

| # | Area | Effort | Risk |
|---|------|--------|------|
| 1 | Toast auto-dismiss + sticky stack (`toast.tsx`, new `toast-stack.tsx`, `AppShell`) | S | Low |
| 2 | Dashboard copy fix + KPI skeleton (`dashboard-page.tsx`) | S | Low |
| 3 | Order form: backend `productId` filter (schema) + frontend advisory reuse (`list-stock-balances.dto.ts`, `inventory-client.ts`, `order-form.tsx`) | S | Low |
| 4 | Sales form: typed product search in picker (`order-form.tsx`) | S | Low |
| 5 | Login: show-password + register strength meter (`login-page.tsx`, `register-page.tsx`) | M | Low |
| 6 | Command palette: add create actions (`command-palette.tsx`) | M | Low |
| 7 | `document-statuses` as table + drill-down (`document-statuses-page.tsx`) | M | Low |
| 8 | Order detail: localize `orderDate`, show version (`order-detail-page.tsx`) | M | Low |
| 9 | Sidebar attention badges (`sidebar.tsx`, `use-dashboard.ts`) | M | Low |

---

## Notes for plan-mode reviewers

- Anything touching `pushToast`/`dismissToast`/`useState` toast logic: migrating to the event-emitter
  store is a one-time refactor of 3-4 files.
- Items marked "S" (small) are self-contained in 1-3 files; "M" (medium) touch backend + frontend
  (4-8 files).
- The command-palette addition ("New Invoice") needs a backend route `POST /api/v1/invoicing` or a
  "Record payment" variant — invoice-from-order flow uses `/invoicing/:id` (from order detail).
- `document-statuses` drill-down: `/sales?status=...`, `/contacts?...` — check each tab's URL params.
- Telemetry (see #12c) is a prerequisite for A/B testing some of the micro-interactions later.

---

## Implementation status (completed 2026-11-22)

- [x] **1. Toast feedback lifecycle** — `useToasts` with tone-based auto-dismiss
      (success 4.5s / failure 15s / informational 15s) and a fixed `ToastStack`.
      All 14 page call sites migrated; 4 new unit tests added.
- [x] **2a. Dashboard copy** — stale "sample data / not connected yet" locale text replaced.
- [x] **2b. KPI flash-of-zero** — skeletons shown while the KPI query is pending.
- [x] **2c. Sidebar attention badges** — badges now on Overview, Invoicing, Sales,
      Purchasing and Inventory (per-path cached counts).
- [x] **3a. Order detail** — `orderDate` localized via `formatDate`; document version
      shown next to the status badge.
- [x] **4a. productId balance filter** — backend DTO + SQL (rows + count), frontend
      client, and per-line advisory fallback queries in the sales order form.
- [x] **4b. Sales form product search** — typed search queries the catalogue.
- [x] **4c. Orders tab link** — `<a href>` → `<Link>`.
- [x] **5a. Document statuses table** — structured table with drill-down links + raw toggle.
- [x] **6a/6b. Auth** — show/hide password toggle on login; password strength meter on register.
- [x] **7. Command palette** — already had Create actions; no change needed.
- [x] **8. Shortcuts** — added `g h/a/d/w`, profile reference updated.
- [x] **9. A11y** — pager aria-labels, `decorative` Badge prop used in table cells.
- [x] **5b. Reports refresh** — refresh button on document-statuses page.
- [x] **B4. Debounced list searches** — `useDebouncedValue` wired into
      contacts, sales (shipments/orders), inventory (balances/movements),
      purchasing (orders/receipts), products and audit pages.
- [x] **B5. DataTable page size** — `onPageSizeChange` + `pageSizeOptions` on
      the shared table; rows-per-page control visible; `data-table.spec.tsx`
      updated to assert the new "Go to page / of N" controls.
- [x] **B6. Default-landing preference** — profile writes to the
      `landing-page` store; login/register navigate to the stored page;
      `lib/landing-page.ts`.
- [x] **B7. Detail breadcrumbs** — extended `breadcrumb.tsx` with
      record-specific segment labels and their locale keys.
- [x] **B8. Focus trap** — `useFocusTrap` shared by `Dialog` and
      `ConfirmDialog`.
- [x] **C2. Stale-version recovery** — `STALE_VERSION` banner + reload on
      product edit and contact edit.
- [x] **C6. Notifications centre** — `lib/notifications.ts` store,
      `NotificationsBell` in the top bar (unread badge), panel with dismiss;
      wired into TopBar; i18n keys for en/ar.
- [x] **C7. CSV export** — `lib/csv.ts`; Export CSV button on the stock-on-hand
      report (`quantity` kept as raw string values).
- [x] **C8. Command palette grouping** — `ui.palette.commands` section label,
      `group` on items; palette renders section headers.
- [x] **D3. Stock health SQL** — `stockHealth()` rewritten as a single
      FILTER-aggregate query; the low-stock list is the same CTE, sorted and
      limited in SQL.
- [x] **D5. Statement timeout** — `SET statement_timeout` (env
      `PRISMA_STATEMENT_TIMEOUT_MS`, default 30s) applied on module init.
- [x] **E1. Route focus/scroll** — main region remounts by `key` on route
      change; route changes after the first paint also focus `#main-content`.
- [x] **E4. Forced colors** — `@media (forced-colors: active)` additions to
      `app.css` (system-coloured focus outlines, explicit disabled states).
- [x] **E5. Locale check** — new keys (palette.commands, shell.notifications,
      topBar.notifications, ui.table.rowsPerPage/goToPage/ofPages) added to both
      en and ar; `locales.spec.ts` passes.
- [x] **F1. Route loading** — authenticated feature pages and auth screens now
      load with `React.lazy`; the shell shows an accessible translated loading
      state while a route chunk arrives. Production output has separate route
      chunks; the bundle budget passes.
- [x] **F2. Stock reconciliation** — replaced the JSON dump with a semantic
      table, exact PostgreSQL numeric mismatch flags, localized quantities,
      and English/Arabic issue descriptions.
- [x] **F3. Select placeholder** — removed the React-only `selected` option
      attribute; uncontrolled selects now set an empty default value through the
      native select, avoiding controlled/uncontrolled warnings and preserving the
      required placeholder behavior.
- [x] **F4. Performance evidence** — refreshed the isolated-schema network-floor
      sample and added an integration harness for latency, query count, and
      payload size across 13 core read endpoints. The endpoint harness still
      needs a run from a shell configured with the reachable direct database URL.
- [x] **F5. Dashboard charts** — chart components and Recharts are now loaded
      only when their frames approach the viewport. The dashboard page chunk
      dropped from 45.15 KiB to 24.78 KiB raw in the production build; the
      Recharts chunk stays deferred and the chart's data tables remain available.
- [x] **F6. Date-resilient test** — the dashboard report-range assertion now
      derives the current month instead of failing when the calendar advances.

Out-of-scope items (#11) remain as documented. Frontend and backend typechecks,
the router suite, locale suite, quantity formatting tests, and select tests pass.
The full frontend run exposed four design-token checker subprocess failures when
Node's `os.userInfo()` returned `ENOMEM`; the checker itself could not be
validated in this environment. The endpoint baseline remains unrun because the
test process here resolves the unavailable pooler URL.
