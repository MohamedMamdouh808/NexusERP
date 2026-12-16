# Error monitoring (Feature 020 Phase 6)

## Invariants
`AllExceptionsFilter` is single shape `{code,message,details,requestId}`. `INTERNAL_ERROR` safe message + `{requestId}`; never returns stack, query, path, secret. Request id `x-request-id`, `RequestIdMiddleware`, `getRequestId`. `unknown` only if no request id. No hidden actions. No weakening. 

## Backend
`Platform/ErrorMonitor` vendor-neutral `capture(event)`. `ConsoleErrorMonitor` logs `[requestId] code status route name message` + stack. `redactSecrets` removes `password=`, `token=`, `secret=`, `apikey=`, `Authorization: Bearer`, `postgresql://user:pass@`. No `SMTP_PASS`, `SESSION_SECRET`, `CSRF_SECRET`, reset/invitation raw token, password hash in event. `NODE_ENV=production` no query debug. `LOG_LEVEL`. Optional Sentry can implement `ErrorMonitor`; **not forced, no new dependency, no maker claim**. `PlatformModule` provides `ErrorMonitor`; `AllExceptionsFilter` `@Optional` injects. `@Catch()` still. 

## Frontend
`frontend/src/lib/error-monitoring.ts`: `setErrorReporter`, `reportError`, `redactSecrets`. No secrets; `requestId`. No vendor forced. `requestJson` `ApiFailure.requestId`. `SERVICE_UNAVAILABLE` transport + `unreachableFailure`. No cryptic unreadable 500 when API down. 

## Request-id correlation
Match UI `Reference ID` to API `requestId` + `x-request-id` + Pino logs. `X-Query-Count`, `Server-Timing`. No log secret. 

## Backup/restore
`docs/operations/backup-restore.md`. No P0 reduction. No commit without instruction.
