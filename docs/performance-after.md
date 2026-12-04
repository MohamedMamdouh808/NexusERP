# Performance after (Feature 019)

## Per-request context

| Metric | Before | After |
|---|---|---|
| Context queries per authenticated request | 5-8 | 2 |
| Authorization effect delay | next request | next request (unchanged) |

## Network floor

Refreshed on 2026-12-04 against `nexuserp_test` with 100 sequential `SELECT 1`
round trips (warm-up excluded): median **341.778 ms**, p95 **432.962 ms**,
min 327.207 ms, max 650.992 ms. The previous baseline was median 370.6 ms,
p95 667.7 ms; this single run is an observed improvement, not evidence of a
hosting change or a stable long-term trend. Repeat under comparable network
conditions before attributing the difference.

## Bundle size

- Route components now load through `React.lazy` and a translated, accessible
  suspense state. The production build emits separate chunks for dashboard,
  reports, inventory, sales, purchasing, invoicing, and detail screens.
- Dashboard chart code is now deferred until each chart approaches the viewport;
  its accessible data table remains immediately available. The dashboard route
  chunk fell from 45.15 KiB to 24.78 KiB raw (13.44 KiB to 6.73 KiB gzip).
- Current production output: 1,377.1 KiB across all JavaScript chunks; the entry
  chunk is 618.0 KiB (179.1 KiB gzip). Recharts remains a 399.15 KiB chunk
  (115.73 KiB gzip), deferred until chart content is needed and kept below its
  new 450 KiB chart-chunk budget.
- The existing bundle budget checker passes on this build. The normal frontend
  build command still stops in its first design-token check with a Node
  `uv_os_get_passwd` ENOMEM error; Vite build and the budget checker were run
  directly after the frontend typecheck passed.

## Non-improvements

- The network round-trip floor remains substantial. The refreshed sample is
  lower than the original baseline, but no hosting/region change was made and
  one sample cannot establish a sustained improvement.
- Password hashing parameters are unchanged (security requirement).
- No Redis or in-memory business-data caching was added (out of scope).

## Where the remaining time goes

Recommendations only, not changes made by this feature:

1. **Network floor (refreshed sample: 342 ms median, 433 ms p95):** the database
   round trip still dominates. Compare repeated measurements from the deployed
   API host before deciding whether region placement or pooler configuration is
   the best lever.
2. **Cold starts:** the first request after idle pays connection setup.
   Pool warm-up (`SELECT 1` on `OnModuleInit`) is implemented; further gains
   require an always-warm host.
3. **Hosting regions:** frontend and API are in different regions from the
   database; co-locating them would remove a hop.
4. **Frontend request reuse:** route splitting is now in place and reference
   data uses a five-minute stale time. Measure duplicate `/auth/me` and
   reference-data requests during navigation before adding conditional requests.
5. ** ORM/schema:** list endpoints still issue up to 3 queries; further
   reduction needs query rewriting, out of scope for this pass.
