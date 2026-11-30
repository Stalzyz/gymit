# Phase 9 security audit / pen-test evidence

Scope: executable Phase 9 production-readiness gates (`SECURITY.md` §8). This document records
results from the final local verification run. Deployment-time gates that require a real
production rollout (India residency evidence, TLS activation, ClamAV EICAR scan, production backup
restore, Meta authentication/message delivery and hosted-email delivery) remain `PENDING DEPLOYMENT`
and are specified in `docs/runbooks/`; no deployment-time PASS is claimed for them.

## Final run record

Environment: local Postgres 16, Redis 7, Mailpit and S3Mock were running. The production-compiled
API ran with `NODE_ENV=development` for local mock checkout/provider behavior; the compiled admin
app ran on port 3000 and the compiled member PWA on port 3100.

| Command | Result |
| --- | --- |
| `corepack pnpm check` | PASS — build:packages, lint, typecheck and 31 test files / 159 tests passed (26 files / 142 API tests) |
| `corepack pnpm lint` | PASS |
| `corepack pnpm prisma:generate` / `prisma:validate` | PASS — Prisma Client v6.19.3 generated; schema valid |
| `corepack pnpm prisma:deploy` against clean DB `gym_saas_phase9_fresh_1796015443` | PASS — all 16 migrations applied in order |
| `corepack pnpm db:verify` against the fresh DB and the primary DB | PASS |
| Backup/restore drill: `pg_dump -Fc` → clean DB `gym_saas_phase9_restore_1796015694` → `pg_restore` | PASS (local drill only) — dump SHA-256 `580355cd0e44696a93940cbdded1442646a248fd19f37137801bb87f87f1a18d`; source and restored DB both have 109 tables and 99 policies; `db:verify` passed on the restored DB. A production-backup restore remains `PENDING DEPLOYMENT` |
| `corepack pnpm audit --audit-level=high` | PASS (exit 0) — no high/critical advisories; 2 dev-only moderate advisories remain via `@nestjs/cli` → `glob`/`minimatch` |
| `NODE_ENV=production corepack pnpm --filter @gym-saas/{api,worker,admin,member-pwa} build` | PASS — all four apps built |
| `smoke:phase2` … `smoke:phase8` | PASS — 67, 90, 74, 52, 97, 123 and 104 assertions respectively |
| `corepack pnpm smoke:phase9` | PASS — 6 pass, 0 fail, 0 skip (including live `/health`, `/metrics` and `db:verify`) |
| `corepack pnpm load:test --url http://127.0.0.1:3001 --duration 10 --concurrency 10 --path /health --rps 50 --expect-status 200 --max-error-rate 0.01` | PASS — 480/480 successes, 0 errors, 47.82 req/s, p50 5.46 ms, p95 9.15 ms, p99 20.25 ms, max 82.97 ms |

## Gate evidence

| Gate (`SECURITY.md` §8) | Status | Executable evidence |
| --- | --- | --- |
| Tenant leak matrix T1–T22 green, including T11 | PASS | `apps/api/src/platform/tenant/leak-matrix.spec.ts` — T11 signs a webhook for tenant B's stored `phone_number_id` and asserts only B gets the conversation/message/event claim. Full leak matrix ran in the final `pnpm check`. |
| Permission decorator coverage — no undocumented route | PASS | `apps/api/src/platform/access-control/route-permission-coverage.spec.ts` — discovers registered Nest controllers, reads metadata with `Reflector`, allows only explicit public/anonymous/auth-only/platform/tenant/guard metadata and rejects empty permission lists. |
| Password hashes are Argon2id and never logged | PASS | `apps/api/src/platform/auth/password.service.spec.ts` — `$argon2id$v=19$m=65536,t=3,p=1$` prefix, verify true/false, console and `Logger` spies see no passphrase/hash. |
| Fail-closed flag gates all interactive auth flows | PASS (local guard gate) | `apps/api/src/platform/access-control/password-login.guard.spec.ts` and CI env opt-in; with the flag off, password, OTP and Google interactive flows are denied while refresh/logout/me remain available. Live rollout evidence is recorded in the change ticket. |
| OTP codes hashed, expiring, single-use and rate limited in Redis | PASS (local service gate) | `apps/api/src/platform/auth/otp.service.spec.ts` — hashed challenge storage, five-minute expiry, five attempts, 60-second resend cooldown, replay rejection and `auth.otp.*` audit events. No SQL OTP table exists. |
| WhatsApp and Google fail closed without credentials | PASS (local provider gate) | `apps/api/src/platform/auth/whatsapp-auth.client.ts` and `google-auth.service.ts` return `PROVIDER_NOT_CONFIGURED` when Cloud API token/template or OAuth client config is absent; no simulated delivery is counted as a pass. |
| Session reuse revokes the refresh family | PASS | `apps/api/src/platform/auth/auth.integration.spec.ts` — rotation, reuse detection, family revocation and relogin. |
| Meta / Razorpay / email forged HMAC rejection | PASS | `communications.integration.spec.ts` (Meta and forged email HMAC), `payments.integration.spec.ts` (Razorpay), `saas-billing.integration.spec.ts` (platform renewal HMAC). All ran in the final `pnpm check`. |
| Duplicate webhook produces one state change | PASS | 5× Meta replay and 5× Razorpay replay produce one state change; platform renewal event dedupe in `saas-billing.integration.spec.ts`. |
| No secret in API response or log | PASS | WhatsApp credential-response assertions, automation ciphertext assertions, password/log spies and Phase 7 invite/accept response assertions. |
| RLS policies introspected on every tenant table | PASS | `apps/api/src/platform/database/schema-isolation.spec.ts` plus `scripts/verify-tenant-isolation.sql` via `pnpm db:verify` (fresh, primary and restored databases). |
| Rate limits trigger before abuse thresholds | PASS | `apps/api/src/platform/auth/rate-limit.integration.spec.ts` — 10 failed logins then 429 `RATE_LIMITED`; per-org automation bucket blocks at capacity 10 and refills. Live load test also stayed below error threshold. |
| File upload rejects wrong magic bytes and oversize | PASS | `apps/api/src/platform/uploads/upload-validation.service.spec.ts` — MIME/magic-byte agreement, extension agreement and 10 MB cap. No presign endpoint exists yet; `apps/api/src/platform/uploads/README.md` documents validation + scan as mandatory before any presign URL is issued. |
| ClamAV scan hook fails closed | PASS | `apps/api/src/platform/uploads/clamav.service.spec.ts` — native `FOUND` and REST `INFECTED` reject; unavailable/unknown verdicts fail closed; clean verdict permits. |
| Super Admin action writes audit row | PASS | `leak-matrix.spec.ts` T18 and `saas-billing.integration.spec.ts` MFA/permission denial audit assertions. |
| Expired-subscription access rules per route | PASS | `saas-billing.integration.spec.ts` (grace warning header, post-grace read-only, billing allowlist) and the 104-assertion `smoke:phase8`. |
| Platform ledger/webhook rows unreachable from `gym_app` | PASS | Role/grant introspection in `schema-isolation.spec.ts`, live SQL in `verify-tenant-isolation.sql`, and `smoke:phase8` API assertions. |
| Platform renewal webhook rejects forged signature and duplicate event | PASS | `saas-billing.integration.spec.ts` HMAC, amount-mismatch and event-id dedupe tests; `smoke:phase8` signed webhook replay. |
| Production backup restored to a clean instance | PENDING DEPLOYMENT (local drill PASS) | Real `pg_dump`/`pg_restore` into a clean throwaway database; matching 109 tables / 99 policies and `db:verify` PASS locally. The production-backup restore must still be repeated in the rollout change ticket per `docs/runbooks/BACKUP_RESTORE.md`; no deployment-time PASS is claimed. |
| Live `/metrics` Prometheus scrape | PASS | `smoke:phase9` fetched `GET /metrics` from the running API and validated Prometheus exposition format. Config/rules were validated with `docker compose config`, `promtool check config` and `promtool check rules` (8 rules). |
| No known critical/high dependency finding | PASS | `pnpm audit --audit-level=high` exit 0 after upgrades. Two dev-only moderate advisories remain and are tracked by Dependabot; no high/critical is open. |
| S4 India data residency review | PENDING DEPLOYMENT | `docs/runbooks/DEPLOYMENT.md` §0 and `docs/runbooks/SECURITY_OPERATIONS.md` §1 require provider region evidence plus approver before rollout. |
| TLS activation with real certificates | PENDING DEPLOYMENT | `docs/runbooks/DEPLOYMENT.md` §2 and `docs/runbooks/SECURITY_OPERATIONS.md` §5 (`nginx -t`, certificate dates/issuer). |
| S5 ClamAV sidecar deployment health / EICAR | PENDING DEPLOYMENT | `docs/runbooks/SECURITY_OPERATIONS.md` §2 — sidecar health, clean `OK`, EICAR `FOUND`, `CLAMAV_FAIL_CLOSED=true`. Unit gates for the scan hook are PASS. |
| Live Meta / hosted-email sandbox delivery (including WhatsApp OTP `AUTHENTICATION` template) | PENDING DEPLOYMENT | No sandbox credentials or approved auth template were supplied; local SMTP delivery, consent policy and signed webhooks are verified. No deployment-time PASS is claimed. |

## Decisions

### S4 — India data residency

Data residency is a **deployment-time constraint**, not an application flag. Postgres, object
storage, Redis and monitoring/Alertmanager state must be provisioned in an India region with no
cross-region replicas or DR targets. Enforcement is the deployment review in
`docs/runbooks/DEPLOYMENT.md` §0 and `docs/runbooks/SECURITY_OPERATIONS.md` §1 (region output plus
approver evidence); the same check repeats on rollback. Application code cannot assert a
provider's region, so this gate stays `PENDING DEPLOYMENT` until that evidence exists.

### S5 — Malware scanning of uploads

ClamAV is the sidecar malware scanner. `CLAMAV_URL=tcp://clamav:3310` uses clamd's native
`zINSTREAM` protocol; only `OK` is accepted, and `FOUND`, errors, timeouts and connection failures
fail closed (`CLAMAV_FAIL_CLOSED=true` in the deployment contract). `UploadValidationService` and
`ClamAvService` are documented in `apps/api/src/platform/uploads/README.md` as the mandatory
validation-then-scan gate **before** any presigned PUT URL is issued; there is no presign endpoint
in this codebase yet, so no HTTP wiring claim is made. Sidecar health and EICAR verification remain
deployment-time evidence.

## Notes

- The email-first auth contract (mandatory email OTP verification, passwordless email OTP login,
  email OTP recovery, optional linked-number WhatsApp OTP via an approved Meta `AUTHENTICATION`
  template, and optional Google sign-in) is evidenced here only at local unit/service level.
  There is no SMS OTP channel or field and no SQL OTP table. Meta delivery, hosted-email delivery
  and the production backup restore stay `PENDING DEPLOYMENT`.
- Dependency remediation for the audit gate upgraded NestJS to 11, Next.js to 16, Vitest to 4 and
  Zod to 4. Source fixes in `packages/validation/src/index.ts` and the test runner's `dist`
  exclusion were required and are covered by the final `pnpm check` run.
- No high or critical dependency finding remains open. The two dev-only moderate advisories are
  not part of the §8 gate, but Dependabot and recurring audit evidence keep them visible.
