# Gym SaaS

Multi-tenant gym management platform: Next.js apps, NestJS modular monolith, PostgreSQL + Prisma,
Redis/BullMQ, per-organization WhatsApp and email integrations, Razorpay payments and a
reusable automation engine.

Configured production hostnames: `gymit.grekam.in` (staff/admin and path-proxied API) and
`member.gymit.grekam.in` (member PWA), sharing the cookie domain `.gymit.grekam.in`. TLS
activation and DNS evidence remain deployment-time gates.

**Current status: Phases 0–8 implemented and verified; Phase 9 implemented and locally verified (deployment-time gates pending rollout).** Phase 1 adds cookie-based auth with rotating refresh sessions,
organizations and outlets, RBAC with outlet scope, invitations, platform-admin MFA, tenant RLS
and the live leak-test matrix. Phase 2 adds members, plans with immutable price versions, the
membership lifecycle, attendance with signed QR check-in, reports and a mock-only device adapter.
Phase 3 adds CRM lead management, payments with FIFO allocation and idempotent Razorpay webhooks,
GST invoices with PDF, expenses and a double-entry ledger. Phase 4 adds consent-gated
communications, Phase 5 the automation engine, Phase 6 fitness operations and Phase 7 the
installable member PWA. Phase 8 adds SaaS billing defaults (14-day trial, 7-day grace after a
failed renewal, cancellation at period end), platform subscription administration, HMAC-signed
platform renewal webhooks, platform accounting isolation and optional MFA for gym users with
mandatory MFA for `SUPER_ADMIN` platform users. Actual business data lives in PostgreSQL; the
admin dashboard reads it through the typed API client. Phase 9 (production readiness) is
implemented and locally verified — see `docs/security/AUDIT_EVIDENCE.md` for final gate results
and `docs/runbooks/` for deployment-time procedures.

Authentication is email-first: email + password, mandatory email OTP verification, passwordless
email OTP login and email OTP password recovery. WhatsApp OTP verification/login is optional and
only for previously verified/linked WhatsApp numbers (official Meta WhatsApp Cloud API with an
approved `AUTHENTICATION` template); Google sign-in is optional. There is no SMS channel, no SMS
workflow and no SMS OTP database field. OTP challenges are short-lived Redis records, never SQL
tables. See the [authentication contract](#authentication-contract) below.

## Repository layout

```
apps/
  admin/         Next.js gym admin / staff / trainer / super-admin shell
  member-pwa/    Next.js installable member PWA shell (offline shell only)
  api/           NestJS REST API, platform plumbing and /health
  worker/        BullMQ job processors (tenant-scoped job contract stub)
packages/
  ui/            shared Tailwind + shadcn/ui components
  types/         shared domain types, event and queue names
  validation/    shared Zod schemas
  api-client/    typed fetch API client
  config/        fail-fast env schema
  permissions/   RBAC key definitions and system roles
infrastructure/docker/  database bootstrap roles
scripts/        workspace task runner, tenant-isolation SQL, load test and Phase 2–9 HTTP smokes
docs/           architecture, database, api, development documentation
docker-compose.yml      local Postgres / Redis / S3Mock / Mailpit
```

## Documentation

| Topic | File |
| --- | --- |
| System topology, modules, decisions, risks | `docs/architecture/SYSTEM_ARCHITECTURE.md` |
| Tenant resolution, RLS, leak test matrix | `docs/architecture/MULTI_TENANCY.md` |
| AuthN/AuthZ, secrets, webhooks, compliance | `docs/architecture/SECURITY.md` |
| Schema, ERDs, constraints, indexes | `docs/database/ENTITY_RELATIONSHIPS.md` |
| REST contract, errors, pagination, endpoints | `docs/api/API_CONVENTIONS.md` |
| Phases, gates, sprints, checklist | `docs/development/IMPLEMENTATION_ROADMAP.md` |
| Phase 9 automated gate evidence | `docs/security/AUDIT_EVIDENCE.md` |
| Deployment, backup/restore, rollback, monitoring, security operations | `docs/runbooks/` |

### Canonical UI routes

The spec names role-oriented paths; the implementation keeps one canonical URL per audience and
adds redirects so the documented paths resolve without duplicating authorization.

| Spec path | Canonical path | Behaviour |
| --- | --- | --- |
| `/login` | `/login` | Staff sign-in; role is resolved by the API after authentication |
| `/register` | `/register` | Full name, email, password and optional WhatsApp number; email OTP verification is mandatory, WhatsApp verification offers a visible **Skip for now** and never blocks workspace provisioning |
| `/forgot-password`, `/reset-password` | same paths | Email OTP password recovery; interactive flows fail closed while `AUTH_PASSWORD_LOGIN_ENABLED=false` |
| `/verify-otp` | `/verify-otp` | Email OTP verification and passwordless email OTP login; WhatsApp OTP only for previously verified/linked numbers |
| `/preview` | `/preview` | Public read-only UI preview; no session, no API calls, no tenant data |
| `/super-admin/login`, `/super-admin/mfa` | same paths | Platform sign-in and MFA enrollment |
| `/super-admin/dashboard` | `/super-admin` | Redirect alias |
| `/app`, `/app/*`, `/workspace`, `/workspace/*` | `/`, `/*` | Redirect aliases into the permission-scoped admin dashboard |
| `/trainer` | `/fitness/trainers` | Redirect alias; Trainer remains a permission-scoped view |
| `/member`, `/member/login`, `/member/home` | `/` on the member PWA origin | Redirect aliases; members use `member.gymit.grekam.in` |

There is deliberately no public role selector. The API resolves identity, active memberships,
outlet grants and permissions from the httpOnly session.

### Authentication contract

| Audience | OTP routes (under `/api/v1`) | Google route |
| --- | --- | --- |
| Staff / global users | `/auth/otp/request`, `/auth/otp/resend`, `/auth/otp/verify` | `/auth/google/start` |
| Members | `/member/auth/otp/request`, `/member/auth/otp/resend`, `/member/auth/otp/verify` | `/member/auth/google/start` |
| Super admins | `/super-admin/otp/request`, `/super-admin/otp/resend`, `/super-admin/otp/verify` | — |

Staff, member and platform variants share the same request/verify shape. OTP routes are anonymous
but fail closed behind `AUTH_PASSWORD_LOGIN_ENABLED` (default `false` in production; CI/test opt
in) and enforce explicit rate limits; WhatsApp and Google routes fail closed with
`PROVIDER_NOT_CONFIGURED` when credentials or the approved template are absent. Refresh, logout
and `me` stay available for session cleanup. Codes are hashed before storage, expire in five
minutes, allow five attempts, have a 60-second resend cooldown and are single-use, with audit
events on every request/resend/verify/failure.

Open decisions are listed at the end of each architecture document and must be settled before
the phase that depends on them. Do not resolve them by inventing business rules in code.

## Local infrastructure

Requires Docker and Node ≥ 22. pnpm 9.15.9 is pinned in `package.json`. Use `corepack pnpm` for
every command below when a different global pnpm is installed (as on some developer machines);
CI uses `pnpm/action-setup` with the pinned version.

```bash
cp .env.example .env
docker compose up -d
docker compose ps              # all services should report healthy
corepack pnpm install
corepack pnpm prisma:generate
corepack pnpm prisma:deploy    # migrations only; never reset a database with real data
corepack pnpm db:verify        # RLS/constraint checks, rolls back its own test rows
corepack pnpm check            # build packages, lint, typecheck, unit tests
```

The API reads `.env` through `packages/config`; every variable there is required at boot unless a
default is declared. Start it with `pnpm dev` and check `http://localhost:3001/health`. Health is
unversioned and returns the standard `{ data, meta }` envelope with database and Redis probes.
With the API running, `corepack pnpm smoke:phase2` exercises the full Phase 2 lifecycle over HTTP
and creates one throwaway organization; it is not a seed script. `corepack pnpm smoke:phase3`
covers CRM → invoices/PDF → payments/refunds → signed webhook replay and also creates a throwaway
org; start the API with `RAZORPAY_WEBHOOK_SECRET` to exercise the signed replay path, otherwise
the smoke asserts fail-closed `503 PAYMENT_GATEWAY_UNAVAILABLE`. `corepack pnpm smoke:phase4`
exercises WhatsApp/email policy, signed webhooks and real local SMTP, and reports live sandbox
delivery as `UNVERIFIED` (the delivery gate itself is `PENDING DEPLOYMENT`); start the API with
`META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN` and
`EMAIL_WEBHOOK_SECRET` to cover the signed paths. `corepack pnpm smoke:phase5` exercises the
automation lifecycle, dedupe, cancellation, tenant isolation and OpenAPI with throwaway orgs;
restart recovery and retry-without-duplicate are covered by the real Postgres/Redis integration
tests. `corepack pnpm smoke:phase6` exercises the Fitness lifecycle over HTTP with throwaway orgs;
it proves the capacity race, waitlist promotion, trainer conflict rejection, assigned-member-only
trainer reads and cross-tenant `404`s. `corepack pnpm smoke:phase7` exercises member invitations,
the signed QR and renewal checkout against the production-built member PWA. Set `NODE_ENV=production` when building the Next.js apps
locally (as CI does); the dev `.env` value of `development` makes Next's production build fail
during prerendering.

Services:

| Service | Host port | Credentials from `.env` |
| --- | --- | --- |
| PostgreSQL 16 | 5433 (container 5432) | `POSTGRES_USER` / `POSTGRES_PASSWORD` |
| Redis 7 | 6379 | none (local only) |
| S3Mock (S3-compatible, dev/test only) | 9090 / 9191 | `S3_ACCESS_KEY` / `S3_SECRET_KEY` (dummy values accepted) |
| Mailpit | 1025 / 8025 | none |

Port 5433 is the default host port so a native PostgreSQL installation on 5432 cannot intercept
local connections. Set `POSTGRES_PORT` in `.env` before `docker compose up` to override it, and
keep the three database URLs in `.env` in sync.

Database bootstrap creates distinct runtime roles in addition to the schema owner:

- `gym` — schema owner, used by Prisma migrations only.
- `gym_app` — API/worker runtime, `NOBYPASSRLS`, DML grants only.
- `gym_platform` — audited Super Admin reads and SaaS billing writes, `BYPASSRLS`. Phase 8 platform
  ledger and webhook-event tables have no `gym_app` grant and no tenant RLS policy.

See `docs/architecture/MULTI_TENANCY.md` §5. The API connects with `APP_DATABASE_URL`; Prisma CLI
uses `DATABASE_URL`. Never point either at a tenant-independent owner connection in deployed code.

## Development rules

1. Inspect before changing; migrations only, never destructive resets.
2. Every tenant-owned row has `organizationId`; every query is tenant-scoped.
3. No hardcoded demo data; APIs write to PostgreSQL.
4. Business services publish events; they do not send WhatsApp/email directly.
5. Backend authorizes; UI hiding is not security.
6. Test each module; screens alone never complete a phase.

## Production readiness and remaining gates

Phase 9 production readiness is implemented and locally verified: security gate tests, dependency
audit, load-test tooling, Dockerfiles, Nginx, env templates, runbooks, Prometheus/Grafana
monitoring and the ClamAV sidecar are in place. Final results are in
`docs/security/AUDIT_EVIDENCE.md`; operator procedures are in `docs/runbooks/`. A real
`pg_dump`/`pg_restore` drill into a clean database passed locally; the production-backup restore
must still be repeated in the rollout ticket. Gates that require a production rollout — India data
residency evidence, TLS activation, ClamAV EICAR scan, production backup restore, Meta
authentication/message delivery and hosted-email delivery — remain `PENDING DEPLOYMENT`; none is
claimed as a deployment-time PASS. A prioritised follow-up backlog is in
`docs/development/IMPROVEMENT_SUGGESTIONS.md`.

Custom domains are deferred in favour of slug-based subdomains, and billing stays INR-only on a
platform Razorpay account; local development falls back to a mock checkout when Razorpay
credentials are absent. Real Meta sandbox delivery (including the WhatsApp OTP `AUTHENTICATION`
template) and hosted-email sandbox delivery remain `PENDING DEPLOYMENT` pending credentials;
local SMTP, consent policy and signed webhooks are verified. Leak-matrix
T1–T22 is green, including the Phase 4/5 T11/T13 scenarios; recorded results are in
`docs/security/AUDIT_EVIDENCE.md`. Phase 8 is implemented and verified: its integration tests,
live smoke, fresh deploy and all-app builds pass. See
`docs/development/IMPLEMENTATION_ROADMAP.md` §3 for evidence and §7 for decisions.
