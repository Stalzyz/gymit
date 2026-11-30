# GYMIT QA Testing Strategy and Evidence Plan

Status: testing/evidence plan. This document defines the scope, commands and gates; executed results are recorded in `FINAL_AUDIT_REPORT.md`, `API_TEST_REPORT.md`, `BACKEND_TEST_REPORT.md`, `FRONTEND_TEST_REPORT.md`, `DATABASE_AUDIT_REPORT.md`, `TENANT_ISOLATION_REPORT.md`, `SECURITY_AUDIT_REPORT.md`, `INTEGRATION_TEST_REPORT.md`, `RETEST_REPORT.md` and `BUG_TRACKER.md`. Existing results in `docs/security/AUDIT_EVIDENCE.md` are prior records, not re-verified by this work.

All paths are relative to the repository root. All commands below run from the repository root unless noted otherwise.

---

## 1. Scope and environment contract

### 1.1 Product surfaces in scope

| Surface | Entry point | Test-relevant notes |
| --- | --- | --- |
| REST API | `apps/api/` (`@gym-saas/api`) | NestJS modular monolith; real Postgres/Redis/session/guard chain in integration harness. |
| Worker | `apps/worker/` (`@gym-saas/worker`) | BullMQ job contract unit test only; no dedicated worker integration harness found. |
| Staff/admin app | `apps/admin/` (`@gym-saas/admin`) | Built in CI and used by `scripts/phase8-smoke.mjs`; no spec files discovered under `apps/admin`. |
| Member PWA | `apps/member-pwa/` (`@gym-saas/member-pwa`) | Offline-safety static scan + live Phase 7 smoke against the built app on port `3100`. |
| Shared packages | `packages/` | `config`, `validation`, `api-client` have specs; `types`, `ui`, `permissions` have no spec files discovered. |
| Database | `apps/api/prisma/schema.prisma`, `scripts/verify-tenant-isolation.sql` | RLS/composite FK/trigger/role-grant gates are first-class tests. |
| Infrastructure | `docker-compose.yml`, `infrastructure/docker/`, `docs/runbooks/` | Compose services and deployment-time gates; only some are exercised by automated tests. |

### 1.2 Required environment inputs

Source template: `.env.example`. Production template: `.env.production.example`.

Integration tests boot the real `AppModule` and need:

- `DATABASE_URL` — schema owner (`gym`) used by Prisma CLI/migrations and test assertions.
- `APP_DATABASE_URL` — RLS-enforced runtime role (`gym_app`) used by the API/worker and raw isolation assertions.
- `PLATFORM_DATABASE_URL` — platform role (`gym_platform`) for Super Admin/billing paths.
- `REDIS_URL` — sessions, refresh tokens, OTP challenges, rate limits, BullMQ.
- `SMTP_URL`, `MAILPIT_WEB` — local SMTP capture for communications/member-invitation smokes.
- `API_BASE_URL`, `WEB_BASE_URL`, and for Phase 7/8 also `MEMBER_WEB_BASE_URL` / `ADMIN_WEB_BASE_URL`.
- `SESSION_SECRET`, `ENCRYPTION_MASTER_KEY` and other secrets from the config schema.
- `AUTH_PASSWORD_LOGIN_ENABLED=true` for test/local runs. `apps/api/src/test/setup-env.ts` sets it to `true` if unset; CI sets it explicitly. Production default is `false`.
- Provider-specific values for signed webhook/live-provider gates: `RAZORPAY_WEBHOOK_SECRET`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, `EMAIL_WEBHOOK_SECRET`.

`scripts/with-env.mjs` loads root `.env` gaps and runs commands with `cwd=apps/api`; real environment/CI variables win over `.env`. It is used by Prisma and smoke npm scripts. `apps/api/src/test/setup-env.ts` does the equivalent for Vitest.

### 1.3 Test execution characteristics

- `apps/api/vitest.config.ts` uses SWC via `unplugin-swc` for Nest decorator metadata, `setupFiles: ['./src/test/setup-env.ts']`, `testTimeout: 45_000`, `hookTimeout: 45_000`, and `fileParallelism: false` because integration specs share Postgres/Redis.
- `apps/api/src/test/test-app.ts#createTestHarness()` boots the real application middleware chain with real Postgres, Redis, sessions, guards and permissions; only outbound `MailService` is stubbed. It exposes `owner` (schema owner assertion client), `appRole` (RLS assertion client), `redis`, captured `mail`, and `registerOwner()`.
- `registerOwner()` creates a real tenant through `POST /api/v1/auth/register`, directly marks the user email verified for test convenience, logs in, and returns the session cookie. No demo/seed data is used.
- Test fixtures use random suffixes and `@example.invalid` emails. Webhook dedupe fixtures use fresh event IDs per run (`phase8` uses a `RUN_ID` suffix).

---

## 2. Exact commands

Use `corepack pnpm` where a global pnpm may differ; the repository pins `pnpm@9.15.9` and Node `>=22`.

### 2.1 Local/staging bootstrap

```bash
cp .env.example .env
docker compose up -d
docker compose ps
corepack pnpm install --frozen-lockfile
corepack pnpm prisma:validate
corepack pnpm prisma:generate
sh infrastructure/docker/postgres/init/01-app-role.sh
corepack pnpm prisma:deploy
corepack pnpm db:verify
```

Do not use `corepack pnpm prisma:migrate` (`prisma migrate dev`) against staging/production data; use `prisma:deploy`.

### 2.2 Static, unit and integration suites

| Intent | Command | Implementation / behavior |
| --- | --- | --- |
| Lint | `corepack pnpm lint` | `node scripts/dev-tools.mjs lint` → `eslint .` from repo root. |
| Typecheck | `corepack pnpm typecheck` | `tsc -p tsconfig.json --noEmit` in each `packages/*` and `apps/*` project with a `tsconfig.json`. |
| Tests | `corepack pnpm test` | Vitest per project: `vitest run --passWithNoTests --exclude '**/dist/**'`. |
| Combined gate | `corepack pnpm check` | Order: `build:packages` → `lint` → `typecheck` → `test`. |
| Shared package build | `corepack pnpm build` or `corepack pnpm build:packages` | `tsc -p tsconfig.json` in `packages/types`, `packages/config`, `packages/validation`, `packages/ui`, `packages/permissions`, `packages/api-client`, in that dependency order. |
| API app build | `corepack pnpm --filter @gym-saas/api build` | `nest build`. |
| Worker app build | `corepack pnpm --filter @gym-saas/worker build` | Project build script. |
| Admin app build | `NODE_ENV=production corepack pnpm --filter @gym-saas/admin build` | Next.js build; CI sets `NODE_ENV=production`. |
| Member PWA build | `NODE_ENV=production corepack pnpm --filter @gym-saas/member-pwa build` | Next.js build; needed before Phase 7 smoke. |

`scripts/dev-tools.mjs` discovers projects from `packages/` and `apps/` that contain a `package.json`. The full test suite is therefore driven by one root command, but individual projects can also be inspected with their own package scripts.

### 2.3 Prisma and database gates

```bash
corepack pnpm prisma:generate
corepack pnpm prisma:validate
corepack pnpm prisma:deploy
corepack pnpm db:verify
```

`db:verify` expands to:

```bash
node scripts/with-env.mjs ./node_modules/.bin/prisma db execute \
  --file ../../scripts/verify-tenant-isolation.sql \
  --schema prisma/schema.prisma
```

`scripts/verify-tenant-isolation.sql` is read-only in effect: it introspects RLS/FORCE/policies, composite FKs, uniqueness constraints, triggers and role grants, then runs fail-closed isolation assertions inside a transaction that is rolled back. It deliberately excludes `platform_ledger_entries` from the tenant-table RLS check because platform accounting is outside tenant RLS by design.

### 2.4 Live HTTP smokes

All smoke commands load root `.env` via `scripts/with-env.mjs`. They require a server that is already running; they do not start servers themselves. Each creates throwaway records through public APIs; do not point them at production data.

```bash
corepack pnpm smoke:phase2
corepack pnpm smoke:phase3
corepack pnpm smoke:phase4
corepack pnpm smoke:phase5
corepack pnpm smoke:phase6
corepack pnpm smoke:phase7
corepack pnpm smoke:phase8
corepack pnpm smoke:phase9
```

| Smoke | Script | Requirements and coverage |
| --- | --- | --- |
| Phase 2 | `scripts/phase2-smoke.mjs` | Running API + real Postgres/Redis. Throwaway org lifecycle; members/memberships/attendance path. |
| Phase 3 | `scripts/phase3-smoke.mjs` | Running API + real Postgres/Redis. CRM → invoice/PDF → payments/refunds → Razorpay webhook integrity. Set `RAZORPAY_WEBHOOK_SECRET` on the API process to exercise signed replay; otherwise fail-closed gateway behavior is expected. |
| Phase 4 | `scripts/phase4-smoke.mjs` | Running API + Postgres/Redis/Mailpit; API must use `WHATSAPP_PROVIDER_MODE=mock` and the same `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, `EMAIL_WEBHOOK_SECRET` as the script for signed paths. Exercises consent/template policy, Meta/email webhook HMAC, and real local SMTP delivery. Explicitly reports live WhatsApp and hosted-email delivery as `UNVERIFIED`. |
| Phase 5 | `scripts/phase5-smoke.mjs` | Running API + real Postgres/Redis. Automation install/publish, dedupe, cancellation, tenant isolation and OpenAPI surface. |
| Phase 6 | `scripts/phase6-smoke.mjs` | Running API + real Postgres/Redis. Fitness lifecycle: capacity race, waitlist promotion, trainer conflicts, assigned-member-only reads, cross-tenant `404`s. Uses `staff`, `trainer`, `a`, `b` cookie jars. |
| Phase 7 | `scripts/phase7-smoke.mjs` | Running API + built member PWA (`MEMBER_WEB_BASE_URL`, default `http://localhost:3100`) + Postgres/Redis/Mailpit + `RAZORPAY_WEBHOOK_SECRET`. Member invitations, distinct member cookies, CSRF, member-scoped support/devices/notifications/referrals, signed 60 s QR, renewal webhook, BFF allowlist, installable PWA/offline shell, cross-tenant staff denial. |
| Phase 8 | `scripts/phase8-smoke.mjs` | Running API + built admin app (`ADMIN_WEB_BASE_URL`, default `http://localhost:3000`) + Postgres/Redis + `RAZORPAY_WEBHOOK_SECRET`. Creates platform users directly via Prisma/Argon2/otplib, tests Super Admin MFA/recovery, SUPPORT read-only, plans/coupons/subscriptions, signed renewal webhooks, grace/entitlements/limits, usage isolation, retention/export/purge, owner MFA and admin BFF allowlist. |
| Phase 9 | `scripts/phase9-smoke.mjs` | Live-only checks are `SKIP` when dependencies are absent; config-artifact checks are `FAIL` when missing. Checks `GET /health`, Prometheus-format `GET /metrics`, Nginx config, ClamAV config/service artifact, Grafana provisioning, and runs `db:verify` only if `DATABASE_URL` is reachable. |

Recommended server startup for smoke sequence (from the CI health-smoke pattern):

```bash
NODE_ENV=production corepack pnpm --filter @gym-saas/api build
NODE_ENV=production corepack pnpm --filter @gym-saas/admin build
NODE_ENV=production corepack pnpm --filter @gym-saas/member-pwa build
(cd apps/api && node dist/main.js > /tmp/gym-api.log 2>&1) &
curl --retry 20 --retry-delay 1 --retry-connrefused --fail \
  http://127.0.0.1:3001/health -o /tmp/gym-health.json
```

### 2.5 Load test

Tool: `scripts/load-test.mjs`, Node 22 built-ins only. It never starts servers.

```bash
corepack pnpm load:test -- --url http://127.0.0.1:3001 \
  --duration 30 --concurrency 20 --path /health

node scripts/load-test.mjs \
  --url http://127.0.0.1:3001 \
  --duration 10 --concurrency 10 --path /health \
  --rps 50 --expect-status 200 --max-error-rate 0.01

node scripts/load-test.mjs \
  --url http://127.0.0.1:8080 \
  --path /health --expect-status 2xx --max-error-rate 0.01
```

Options: `--url`, `--duration`, `--concurrency`, `--path`, `--rps`, `--expect-status`, `--max-error-rate`, `--help`. Defaults: URL `http://127.0.0.1:3001`, duration `10`, concurrency `10`, path `/health`, RPS `0` (unlimited), max error rate `0.01`. Exit codes: `0` pass, `1` assertion/error-rate failure, `2` invalid arguments.

The current load tool accepts arbitrary paths but has no built-in login/token fixture. Authenticated/tenant-scoped load scenarios are a documented follow-up, not an implemented suite.

### 2.6 CI command order

Source: `.github/workflows/ci.yml`.

Services: `postgres:16-alpine`, `redis:7-alpine`, `axllent/mailpit:latest`.

Steps in order:

```bash
pnpm install --frozen-lockfile
pnpm audit --audit-level=high
pnpm prisma:validate
pnpm prisma:generate
sh infrastructure/docker/postgres/init/01-app-role.sh
pnpm prisma:deploy
pnpm db:verify
pnpm check
pnpm --filter @gym-saas/api build
pnpm --filter @gym-saas/worker build
pnpm --filter @gym-saas/admin build
pnpm --filter @gym-saas/member-pwa build
```

Then CI starts `apps/api/dist/main.js` and curls `/health`, asserting `data.status === 'ok'`, `data.checks.database.ok` and `data.checks.redis.ok`. CI does **not** run Phase 2–9 smokes, the load test, S3Mock, ClamAV, Prometheus/Grafana, or deployment-time gates.

---

## 3. Suite-by-suite inventory

### 3.1 API unit / service / metadata suites

| File | Type | Coverage | External dependency |
| --- | --- | --- | --- |
| `apps/api/src/platform/auth/password.service.spec.ts` | Unit | Argon2id prefix/parameters, verify true/false, no passphrase or hash in logs. | None. |
| `apps/api/src/platform/auth/otp.service.spec.ts` | Unit/service | Hashed challenge storage, opaque challenge hashes, expiry, single use, five attempts, resend cooldown/rotation, per recipient/IP send cap, non-delivering structurally identical challenge for unknown recipients. In-memory Redis; audit/mail mocked. | None. |
| `apps/api/src/platform/access-control/password-login.guard.spec.ts` | Unit | Password routes allowed only with explicit opt-in; fail-closed for password, OTP and Google interactive routes; session cleanup routes remain available. | None. |
| `apps/api/src/platform/access-control/route-permission-coverage.spec.ts` | Metadata gate | Discovers registered Nest controller routes via `Reflector`; requires explicit public/auth/platform/tenant/guard metadata; rejects empty permission lists and unguarded password-bearing routes. | Nest app metadata only. |
| `apps/api/src/platform/database/schema-isolation.spec.ts` | DB shape gate | FORCE RLS + full policy on tenant tables, composite org FKs, uniqueness constraints, posted-journal/issued-invoice/money-cap triggers, runtime role cannot bypass RLS and has correct DML/platform-grant separation. | Real migrated Postgres. |
| `apps/api/src/platform/uploads/upload-validation.service.spec.ts` | Unit | MIME/magic-byte/extension agreement, wrong bytes, contradictory extension, 10 MB cap and exact-limit acceptance. | None. |
| `apps/api/src/platform/uploads/clamav.service.spec.ts` | Unit with fake endpoints | REST `INFECTED`, native `FOUND`, clean verdict, unknown verdict, unavailable scanner, thrown request all fail/presign behavior; sends file bytes to configured endpoint. | Local fake HTTP/TCP server; no real ClamAV. |
| `apps/api/src/platform/health/health.service.spec.ts` | Unit | `ok` when DB/Redis respond, `degraded` when Redis down, no throw when DB down. | Mocked Prisma/Redis. |
| `apps/api/src/platform/metrics/metrics.service.spec.ts` | Unit/Nest test app | Prometheus rendering, label escaping, bounded series, route-template normalization, success/exception interceptor cleanup, raw `/metrics` controller and public/raw-response metadata. | Nest test app; no external DB. |
| `apps/api/src/platform/http/all-exceptions.filter.spec.ts` | Unit | Stable error codes for known statuses; `INTERNAL_ERROR` fallback. | None. |
| `apps/api/src/modules/attendance/qr.service.spec.ts` | Unit | Expired/bad/cross-org token rejection, caller TTL, verify does not consume nonce, check-in consumes once. | None. |
| `apps/api/src/modules/fitness/fitness-mapping.spec.ts` | Unit | Strict date-only parsing, duration without mutation, explicit trainer-role recognition, trainer profile mapping without tenant leakage, workout/diet assignment distinction. | None. |
| `apps/api/src/modules/memberships/membership-mapping.spec.ts` | Unit | Calendar month clamping, days remaining, check-in permission, money/response mapping. | None. |
| `apps/api/src/modules/automation/automation.graph.spec.ts` | Unit | Valid graph, cycles/unreachable/missing branches, fixed condition operators (no arbitrary code), schedule interval advancement. | None. |

### 3.2 API integration suites (real Postgres/Redis and production middleware)

| File | Coverage | Notes |
| --- | --- | --- |
| `apps/api/src/platform/auth/auth.integration.spec.ts` | Registration, org membership listing/switching, refresh rotation/reuse family revocation, logout with stale access cookie, logout-all, password reset session invalidation. | Real session cookies via Supertest. |
| `apps/api/src/platform/auth/auth-otp.integration.spec.ts` | Email OTP unlock of password login, passwordless staff OTP, fifth-attempt lockout, single-use codes, resend cooldown, WhatsApp skip on registration, unverified member WhatsApp denial. | `MailService` stubbed; Redis real. |
| `apps/api/src/platform/auth/rate-limit.integration.spec.ts` | Login threshold → `429 RATE_LIMITED` and reset; per-org automation bucket capacity/refill. | Redis real. |
| `apps/api/src/platform/tenant/phase1-rbac.integration.spec.ts` | Foreign org/outlet header rejection, invitation into Trainer role and route enforcement, cached permissions/outlet-list isolation under concurrency, audited SUPPORT denial. | Owner + Trainer + SUPPORT actors. |
| `apps/api/src/platform/tenant/leak-matrix.spec.ts` | T1–T22 cross-tenant leak matrix: member CRUD/list, body/header smuggling, concurrency pool reuse, cache poisoning, RLS fail-closed/explicit-context reads, audited platform write, membership/invoice/PDF/webhook/guess/report/phone/fitness/trainer cases. | Two complete real tenants. |
| `apps/api/src/modules/members/members.integration.spec.ts` | Member create/find/update/soft-delete with org-scoped codes; profile/notes/tags/documents/audit history. | Owner session. |
| `apps/api/src/modules/memberships/memberships.integration.spec.ts` | Plan versions, create → activate → freeze → unfreeze expiry extension, terminal cancellation, freeze close on cancel, one active membership, invalid price, renew active/cancelled, foreign member/plan version rejection. | Uses a custom harness adding the real modules to the real module graph. |
| `apps/api/src/modules/attendance/attendance.integration.spec.ts` | Duplicate open check-in, close/report, QR verify without consume then replay rejection, membership/existence checks, mock device adapter, `organizationId` rejection, device event dedupe. | Mock provider only. |
| `apps/api/src/modules/payments/payments.integration.spec.ts` | FIFO allocation/advance, refunds without expiry extension, posted journal immutability, GST split, five signed webhook replays as one state change, unsigned webhook rejection, finance/platform separation, permission-gated reads. | HMAC secret set in test process. |
| `apps/api/src/modules/crm/crm.integration.spec.ts` | Cross-tenant enquiry isolation, active assignment replacement, atomic conversion with pending membership, activities/events/pipeline. | Owner + second tenant. |
| `apps/api/src/modules/whatsapp/communications.integration.spec.ts` | Meta challenge constant-time verify, encrypted credentials with no secret in responses, consent-gated idempotent template send, 24 h session window/inbound opening, forged Meta signature and replay dedupe, phone-number-id routing, tenant credential misuse, real SMTP delivery to Mailpit and signed bounce, forged email HMAC rejection, suppression on unified notifications. | Sets `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, `EMAIL_WEBHOOK_SECRET`, `WHATSAPP_PROVIDER_MODE=mock`. |
| `apps/api/src/modules/automation/automation.integration.spec.ts` | Ten paused defaults, publish once per event, org scope and `automation.manage`, signed webhook node, T13 foreign entity event, self-loop rejection, delayed-step redelivery after restart, failed webhook retry without duplicate + DLQ, cancellation with org-scoped logs. | Real Postgres/Redis/BullMQ; local HTTP server for signed webhook. |
| `apps/api/src/modules/fitness/fitness.integration.spec.ts` | Capacity under concurrency, waitlist promotion, overlapping trainer sessions/idempotent replay, trainer assigned-member-only reads (`MEMBER_NOT_ASSIGNED`), cross-tenant fitness isolation. | Owner + invited Trainer. |
| `apps/api/src/modules/member-portal/member-portal.integration.spec.ts` | Distinct member-only session, single-use invitations, session-derived self-service reads/writes, member QR binding and single use, renewal checkout owned by signed-in member. | Member cookie jars; staff cookie cannot use member routes. |
| `apps/api/src/platform/saas-billing/saas-billing.integration.spec.ts` | Super Admin mandatory MFA and audited denials, SUPPORT read-only, plans/coupons/subscriptions, INR checkout and tenant billing isolation, signed Razorpay renewal webhooks/ledger/dedupe, grace warnings and post-grace read-only, entitlements/limits, usage isolation/audit, 90-day retention/export/purge, owner MFA, platform logout. | Creates real `platform_users`; uses `otplib`. |

### 3.3 Non-API suites

| File | Coverage | Notes |
| --- | --- | --- |
| `apps/worker/src/job-contract.spec.ts` | `hasTenantScope` accepts a job with `organizationId`, rejects missing/empty/null tenant. | Worker's only discovered spec. |
| `apps/member-pwa/tests/offline-safety.spec.ts` | Static scan of `app/`, `lib/`, `public/` for forbidden device storage APIs; checks cache list contains only app shell/static assets and no API/auth routes. | Source scan, no browser runtime. |
| `packages/config/src/index.spec.ts` | Development defaults, explicit `AUTH_PASSWORD_LOGIN_ENABLED=true`, missing required values, short secrets. | Pure config. |
| `packages/validation/src/index.spec.ts` | Pagination coercion/bounds, strong password, tenant-id body smuggling rejection, money/date/token shapes, fitness inputs, WhatsApp skip, OTP channels (no SMS), six-digit code/opaque challenge. | Pure Zod schemas. |
| `packages/api-client/src/index.spec.ts` | Data-envelope unwrapping, tenant selection headers, typed `ApiError`, tenant switch, Phase 2 route groups, Phase 8 platform/billing/MFA routes, self-service session revocation routes. | Fetch mocked. |

No spec files were discovered for `apps/admin`, `packages/types`, `packages/ui`, or `packages/permissions`.

---

## 4. Role coverage matrix and gaps

System roles are defined in `packages/permissions/src/index.ts`; platform roles are in `apps/api/prisma/schema.prisma`.

| Role / actor | Coverage found | Gaps to close in the audit |
| --- | --- | --- |
| `GYM_OWNER` / owner | Heavily covered via `registerOwner()` in nearly every API integration suite and every live smoke. Full tenant permission set exercised implicitly. | No single dedicated owner-vs-every-permission matrix; owner is mostly the "allowed" baseline rather than an explicit role-under-test. |
| `GYM_MANAGER` | None found. Permission set removes `settings.manage`, `organizations.manage`, `roles.manage`. | Add explicit positive tests for allowed management routes and negative tests for the three denied permissions; verify outlet scope behavior. |
| `RECEPTIONIST` | None found. Defined with member/membership/attendance/payment-create/enquiry/class permissions. | Add role-specific tests: allowed front-desk flows, denial of finance export/refunds/settings/roles, and outlet-scoped reads. |
| `SALES_EXECUTIVE` | None found. Defined with enquiry/CRM assignment/member-create/view permissions. | Add CRM conversion/assignment tests and negative tests for payments, finance, fitness and settings. |
| `TRAINER` | Invited and asserted in `phase1-rbac.integration.spec.ts`, `fitness.integration.spec.ts`, `automation.integration.spec.ts`, leak matrix T22, and Phase 6 smoke. Assigned-member-only access (`MEMBER_NOT_ASSIGNED`), cross-tenant assignment rejection, and denial of `/api/v1/roles` are covered. | No full permission matrix for the Trainer role; `fitness.manage`/`classes.manage` boundaries and medical-note denial are not explicitly role-tested. |
| `ACCOUNTANT` | None found. Defined with payments/finance/expenses/reports permissions. | Add finance/report/export positive tests and negative tests for member writes, CRM, fitness, settings and role management. |
| `MEMBER` (PWA) | Covered in `member-portal.integration.spec.ts` and `smoke:phase7`: invitations, session-derived reads, support/devices/notifications/referrals isolation, signed QR, renewal, BFF allowlist, offline shell. | Member OTP/Google live provider flows are not covered end to end; unverified WhatsApp denial is covered. No browser-level E2E suite. |
| `SUPER_ADMIN` (platform) | Covered in `saas-billing.integration.spec.ts` and `smoke:phase8`: MFA enrollment/login/recovery, audited denial without MFA, plans/coupons/subscriptions, revenue/usage, retention/export/purge, logout, BFF screens. | No test for real authenticator clock drift/reset workflow; live production audit retention/export is deployment evidence. |
| `SUPPORT` (platform) | Covered as read-only: can list organizations but is denied plan/billing management with `PERMISSION_DENIED`; `phase1-rbac` and leak matrix T18 assert audited denial. | No exhaustive `platform.*` permission matrix for SUPPORT. |
| `gym` (DB owner) | Used by Prisma migrations and by test assertions. | Owner connection must never be used by runtime code; enforced by config/docs and role introspection, but no dedicated "API booted with wrong URL" negative test was found. |
| `gym_app` (runtime) | Asserted in `schema-isolation.spec.ts` and `db:verify`: no `BYPASSRLS`, DML grants, cannot read platform ledger/coupons/webhook events or write billing platform rows. | None material. |
| `gym_platform` | Asserted in `schema-isolation.spec.ts` and `db:verify`: read tenant finance/communications, write platform billing rows, cannot write tenant finance rows. | None material. |
| `gym_readonly` | Documented in `docs/architecture/MULTI_TENANCY.md` for future BI. | No role/grant assertions found; treat as unimplemented for this audit. |
| Staff profile enum (`TRAINER`, `RECEPTIONIST`, `SALES`, `ACCOUNTANT`) | `TRAINER` exercised in fitness/leak suites. | `RECEPTIONIST`, `SALES`, `ACCOUNTANT` staff-profile behavior has no dedicated test. |

Priority gap: add a parameterized RBAC matrix spec that iterates `SYSTEM_ROLES` and asserts one allowed and one denied route per distinct permission boundary, with owner/trainer/member cases reused as controls.

---

## 5. Tooling: configured vs requested

| Tool / capability | Status | Evidence |
| --- | --- | --- |
| Vitest 4.1.12 | Configured and primary runner. | `vitest` in every app/package with a spec; `apps/api/vitest.config.ts`; root `pnpm test`. |
| Supertest 7.3.2 | Configured. | `apps/api/package.json`; used by `apps/api/src/test/test-app.ts` and integration specs. |
| Prisma CLI/Client 6.19.3 | Configured. | Root and `apps/api` scripts; `prisma/schema.prisma`; generated client. |
| ESLint 9 / TypeScript 5 | Configured. | `package.json`, `scripts/dev-tools.mjs`. |
| Custom Node HTTP load tester | Configured. | `scripts/load-test.mjs`, `pnpm load:test`. No external load dependency. |
| Postgres 16 / Redis 7 / Mailpit | Configured in CI and Compose. | `.github/workflows/ci.yml`, `docker-compose.yml`. CI services are these three only. |
| S3Mock | Configured in Compose. | `docker-compose.yml`, `.env.example`. No presign endpoint/test in this codebase. |
| Prometheus + Alertmanager + Grafana + Blackbox exporter | Configured as deployment assets; not a Vitest suite. | `docker-compose.yml`, `infrastructure/docker/prometheus/`, `infrastructure/docker/grafana/`, `docs/runbooks/MONITORING.md`. `smoke:phase9` checks live `/metrics` and config artifacts only. |
| ClamAV sidecar | Configured as deployment asset; unit hook tests use fakes. | `docker-compose.yml`, `infrastructure/docker/clamav/clamd.conf.example`, `apps/api/src/platform/uploads/clamav.service.spec.ts`. |
| Playwright | Requested, not configured as a test tool. | `docs/development/IMPROVEMENT_SUGGESTIONS.md` P2-3 asks for five E2E flows. No `@playwright/test` dependency, config or spec file found; lockfile only shows it as an optional peer of Next.js and a Vitest browser-provider optional. |
| k6 | Requested/expected load tool, not configured. | No k6 dependency, script or config found. The custom Node load tester is the configured alternative. |
| Authenticated/tenant-scoped load scenarios | Requested, not implemented. | `IMPROVEMENT_SUGGESTIONS.md` P2-2. `scripts/load-test.mjs` can hit arbitrary paths but has no auth fixture or tenant token setup. |
| Postman / Newman | Not configured. | No collection, environment or Newman dependency found. Live equivalents are the Phase 2–9 smoke scripts. |
| OWASP ZAP | Not configured. | No dependency, config, workflow or evidence file found. HMAC/auth/tenant gates are covered by integration specs, not dynamic scanning. |
| Redis monitoring UI (e.g. RedisInsight) | Not configured. | Redis availability is observed through API `/health` and the `RedisUnavailable` Prometheus alert; no RedisInsight tooling found. |
| Public-hostname Blackbox probes | Requested, not implemented. | `IMPROVEMENT_SUGGESTIONS.md` P2-4. `infrastructure/docker/prometheus/blackbox.yml` exists but the two production public host probes are listed as follow-up. |
| Jest | Not configured as a runner. | `jest-worker` appears transitively via Next.js in `pnpm-lock.yaml`; no Jest config or Jest specs found. |

---

## 6. Recommended audit order

This is the order to execute during the QA audit. It is deliberately static-first, then database shape, then runtime integration, then live HTTP, then deployment evidence.

1. **Capture baseline metadata** into the evidence directory: Node version, pinned pnpm version, resolved dependency versions, environment variable *names* only.
2. **Static gate**: `corepack pnpm lint`, `corepack pnpm typecheck`, `corepack pnpm build`.
3. **Database bootstrap on a disposable/staging DB**: `corepack pnpm prisma:validate`, `prisma:generate`, `prisma:deploy`, `db:verify`.
4. **Unit + integration gate**: `corepack pnpm test` with Postgres/Redis/Mailpit running. Use `corepack pnpm check` when a single reproducible command is needed. Integration specs are serial by design.
5. **App builds**: API, worker, admin, member PWA with `NODE_ENV=production`.
6. **Live API smoke sequence**: Phase 2 → 3 → 4 → 5 → 6 with only the API running; add built admin app for Phase 8 and built member PWA for Phase 7; Phase 9 last because it checks config artifacts and `db:verify` and tolerates absent live services as `SKIP`.
7. **Load gate**: `pnpm load:test` against the API and, if available, the Nginx edge. Record status distribution and latency percentiles; do not infer DB-heavy capacity from `/health` alone.
8. **Security/deployment gates**: dependency audit, monitoring config/targets, residency, TLS, ClamAV EICAR, production backup restore, provider delivery. Mark unavailable items `UNVERIFIED`, not `PASS`.

Why this order: CI runs `db:verify` before `pnpm check` because integration specs assert migrated constraints/triggers and use runtime DB roles. Smokes require a built/running API and, for Phases 7/8, built front ends. Deployment evidence cannot be produced by local unit tests.

---

## 7. Staging fixtures and data rules

1. **Never seed demo/business data.** Use disposable orgs created through `POST /api/v1/auth/register` or `registerOwner()`. Both integration and smoke suites already follow this rule.
2. **Use `@example.invalid` identities** and random suffixes. `registerOwner()` uses label + 8-char UUID suffix and `TEST_PASSWORD = 'StrongPassword!123'`. Smoke scripts use their own passphrases and suffixes.
3. **Create tenants in pairs** for isolation work: tenant A and B with separate owner cookie jars. `leak-matrix.spec.ts` and Phases 5/6/7/8 already use two or more jars.
4. **Staff fixtures**: invite a real user into the `Trainer` role via `/api/v1/invitations` after finding the role through `/api/v1/roles`. Do not assert trainer behavior by mutating DB rows only.
5. **Member fixtures**: create members via `/api/v1/members`, issue invitations via `/api/v1/member-invitations`, read tokens from Mailpit (`MAILPIT_WEB/api/v1/messages`), and accept via `/api/v1/member-invitations/accept` with `MEMBER_WEB_BASE_URL` origin.
6. **Finance fixtures**: create plan/invoice/payment rows through APIs; use fresh Razorpay event IDs per run. Signed webhook tests need the API and script to share `RAZORPAY_WEBHOOK_SECRET`.
7. **Automation fixtures**: rely on the ten paused defaults installed by the API; use unique event IDs to avoid dedupe collisions across reruns.
8. **Platform fixtures**: Phase 8 creates platform users directly with Argon2id and `otplib` secrets. Use a disposable staging DB; never create platform users in production as test fixtures.
9. **DB verification fixtures** in `scripts/verify-tenant-isolation.sql` use fixed UUIDs inside a transaction that is rolled back; do not treat them as persistent seed data.
10. **Cleanup**: prefer a throwaway staging database per audit run. If reuse is unavoidable, track created org/user/member IDs in the evidence directory and remove them through supported APIs where available.

---

## 8. Evidence capture plan

Existing runbook convention is `.infra/evidence/<UTC-stamp>/`. Use the same location so deployment and QA evidence stay together.

```bash
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p ".infra/evidence/$STAMP"

node -v > ".infra/evidence/$STAMP/node-version.txt"
corepack pnpm -v > ".infra/evidence/$STAMP/pnpm-version.txt"
env | cut -d= -f1 | sort > ".infra/evidence/$STAMP/env-keys.txt"

corepack pnpm install --frozen-lockfile 2>&1 | tee ".infra/evidence/$STAMP/install.log"
corepack pnpm prisma:validate 2>&1 | tee ".infra/evidence/$STAMP/prisma-validate.log"
corepack pnpm prisma:generate 2>&1 | tee ".infra/evidence/$STAMP/prisma-generate.log"
corepack pnpm prisma:deploy 2>&1 | tee ".infra/evidence/$STAMP/prisma-deploy.log"
corepack pnpm db:verify 2>&1 | tee ".infra/evidence/$STAMP/db-verify.log"
corepack pnpm check 2>&1 | tee ".infra/evidence/$STAMP/check.log"
corepack pnpm audit --audit-level=high 2>&1 | tee ".infra/evidence/$STAMP/pnpm-audit.txt"
```

Per-phase evidence:

```bash
corepack pnpm smoke:phase2 2>&1 | tee ".infra/evidence/$STAMP/smoke-phase2.log"
# ... through phase9
corepack pnpm load:test -- --url http://127.0.0.1:3001 \
  --duration 30 --concurrency 20 --path /health \
  --rps 50 --expect-status 200 --max-error-rate 0.01 \
  2>&1 | tee ".infra/evidence/$STAMP/load-health.log"
```

Preserve the CI-style health payload and API log:

```bash
curl --retry 20 --retry-delay 1 --retry-connrefused --fail \
  http://127.0.0.1:3001/health \
  -o ".infra/evidence/$STAMP/health.json"
```

Recommended additional files in the evidence directory:

| File | Source |
| --- | --- |
| `app-builds.log` | Four `@gym-saas/*` app builds. |
| `api.log` | API process stdout/stderr (equivalent to CI `/tmp/gym-api.log`). |
| `smoke-phaseN.log` | Each live smoke's assertion-by-assertion output. |
| `load-*.log` | Load-test summary with latency percentiles and error rate. |
| `monitoring/prometheus-config.txt`, `monitoring/prometheus-rules.txt` | `promtool` commands from `docs/runbooks/MONITORING.md`. |
| `monitoring/targets.json`, `monitoring/alerts.json`, `monitoring/alertmanager-status.json` | Prometheus/Alertmanager API output from `MONITORING.md`. |
| `residency.txt`, `s3-region.json` | `SECURITY_OPERATIONS.md` §1. |
| `clamav-env.txt`, `clamav-health.txt`, `clamav-version.txt`, `clamav-clean.txt`, `clamav-eicar.txt` | `SECURITY_OPERATIONS.md` §2. |
| `tls-*.txt`, `nginx-test.txt`, `metrics-blocked.txt` | `SECURITY_OPERATIONS.md` §5. |
| `backup-restore.log` | `docs/runbooks/BACKUP_RESTORE.md` drill. |

Never write secret values, invitation tokens, OTP codes, password hashes or decrypted credentials into evidence files. Store key names only, as shown for `env-keys.txt`.

Existing prior-run summary: `docs/security/AUDIT_EVIDENCE.md`. Treat it as a historical record to compare against, not as evidence produced by this plan.

---

## 9. Tests and gates that cannot run without external credentials, hardware or production evidence

These items must be recorded as `UNVERIFIED` or `PENDING DEPLOYMENT` when their dependency is absent. Local mocks/stubs are not substitutes for these gates.

| Gate / test | Missing dependency | Local substitute that exists |
| --- | --- | --- |
| Live Razorpay checkout and real capture | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`; a real gateway account. | Mock checkout in local/dev; signed webhook replay can be exercised with `RAZORPAY_WEBHOOK_SECRET` only. |
| Signed Razorpay/platform webhook replay in smokes | `RAZORPAY_WEBHOOK_SECRET` on both API process and smoke script. | Integration specs set their own secret; without it the smoke expects fail-closed gateway behavior. |
| Live Meta WhatsApp delivery, including approved `AUTHENTICATION` OTP template | `META_APP_ID`, `META_APP_SECRET`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_AUTH_TEMPLATE_NAME`, `WHATSAPP_PROVIDER_MODE=live`. | `WHATSAPP_PROVIDER_MODE=mock`, consent/template policy tests, signed Meta webhook tests; `smoke:phase4` explicitly prints `UNVERIFIED`. |
| Hosted email sandbox/production delivery | Real `SMTP_URL` credentials or `RESEND_API_KEY` / AWS SES configuration. | Mailpit local SMTP delivery and signed email webhook suppression tests. |
| Live Google sign-in | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`. | Fail-closed guard/route metadata only; no end-to-end OAuth suite. |
| Real ClamAV sidecar scanning and EICAR signature check | Running `clamav` service with loaded signatures; `CLAMAV_URL=tcp://clamav:3310`, `CLAMAV_FAIL_CLOSED=true`. | Unit tests use fake REST/TCP endpoints; `smoke:phase9` only checks config/service artifacts. |
| Real biometric/attendance device provider events | Contracted vendor hardware/API credentials. | Mock device adapter and session-authenticated device-event dedupe tests only. |
| Real S3-compatible storage / presigned upload end-to-end | Real S3 credentials and a presign endpoint. | S3Mock configured in Compose; no presign endpoint exists yet, so no HTTP wiring can be claimed. |
| Production backup restore | Real production backup artifact and checksum, clean restore target. | Local `pg_dump`/`pg_restore` drill into a throwaway DB is documented as a local drill only. |
| India data residency | Provider region output for Postgres, object storage, Redis, backups, logs and monitoring; named approver. | Cannot be asserted by application code; deployment review only. |
| TLS activation and public DNS | DNS for `gymit.grekam.in` / `member.gymit.grekam.in`, real certificates, deployed Nginx. | Local `localhost`/Compose Nginx config; no live certificate evidence. |
| Public-hostname Blackbox probes | Deployed public endpoints and probe config from P2-4. | Internal Blackbox/Compose assets exist; public probes are a follow-up. |
| Live Prometheus/Grafana/Alertmanager operational check | Deployed stack plus `.env.grafana` credentials. | `smoke:phase9` live `/metrics` scrape + config artifact checks; runbook `promtool`/API commands are manual. |
| Secret rotation and no-secret-in-logs check against production | Access to production logs/secret manager. | Local log spies in `password.service.spec.ts` and env-key-only evidence pattern. |
| Browser-level E2E for five critical flows | Playwright browsers/browser tooling (requested in P2-3). | Live Phase 7/8 HTTP smokes and static PWA source scan. |

---

## 10. Deliverables for the audit

At completion, the QA audit should produce:

1. A filled evidence directory at `.infra/evidence/<UTC-stamp>/` following Section 8.
2. A command-to-result index mapping each Section 2 command to its log file and observed exit status.
3. The role matrix from Section 4 updated with observed evidence per role, with explicit `UNVERIFIED` for Manager/Receptionist/Sales/Accountant and `gym_readonly` until matrix tests are added.
4. A tool-gap register from Section 5, with Playwright/k6/authenticated load/Postman/ZAP/public probes tracked separately from configured gates.
5. A deployment-gate register from Section 9 with `PENDING DEPLOYMENT` / `UNVERIFIED` entries left untouched unless the required external evidence is supplied.

This plan intentionally makes no pass/fail assertions about the current repository state.
