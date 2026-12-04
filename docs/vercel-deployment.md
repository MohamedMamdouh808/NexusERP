# Deploying NexusERP on Vercel Services

The root `vercel.json` deploys the NestJS API and Vite client as two services on
one Vercel project and domain. `/api/*` routes to the API; all other paths route
to the client. The browser uses same-origin `/api/v1` requests, so there is no
server-side service call that needs a Vercel binding.

## Vercel project setup

1. Import this repository and keep the Vercel project root directory at `.`.
2. Set the project framework preset to **Services**. The services configuration
   is ignored unless the project uses this preset.
3. Add the backend environment variables in Vercel Project Settings for Preview
   and Production:
   - `DATABASE_URL`: PostgreSQL connection string reachable from Vercel.
   - `NODE_ENV=production`.
   - `SESSION_SECRET` and `CSRF_SECRET`: independent secrets of at least 16
     characters each.
   - `TRUST_PROXY=1` so client IP handling recognizes the Vercel proxy.
4. Apply Prisma migrations to the production database as a separate release
   step before sending traffic to a deployment with schema changes. Do not run
   database migrations as part of either service's build.

The frontend and API share one origin, so browser requests remain first-party
and do not require a wildcard CORS policy. Keep `CORS_ORIGINS` restricted to
explicit origins if cross-origin access is added later.

## Local services mode

Use `vercel dev -L` from the repository root to exercise Vercel's service
routing locally. The normal app development scripts remain available for the
existing Vite proxy and NestJS workflow.
