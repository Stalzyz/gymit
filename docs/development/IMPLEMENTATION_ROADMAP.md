# Implementation Roadmap

Status: **Phases 0–8 implemented and verified; Phase 9 implemented and locally verified (deployment-time gates pending rollout); Phase 4 live-delivery gate open** · Last updated: 2026-11-30

This roadmap converts the finalized architecture into executable phases with hard gates.
A phase is **not** complete because screens exist. It is complete when persistence, APIs,
permissions, integrations and automated tests work.

---

## 1. Definition of Done (every phase)

- [ ] Prisma migration committed; no destructive resets, no hand-edited DB in dev
- [ ] API endpoints generate OpenAPI docs and are consumed through `packages/api-client`
- [ ] Every route has a permission decorator and a backend authorization test
- [ ] Every tenant-owned query is org-scoped; `MULTI_TENANCY.md` §7 matrix still green
- [ ] No hardcoded demo records in UI; data comes from PostgreSQL
- [ ] Zod/class-validator schemas shared between frontend and backend where applicable
- [ ] Tests: unit for services, integration against real Postgres/Redis for workflows
- [ ] Docs updated (`SYSTEM_ARCHITECTURE.md`, `ENTITY_RELATIONSHIPS.md`, `API_CONVENTIONS.md`)
- [ ] CI green on a clean checkout
- [ ] No secrets committed; `.env.example` updated if new config was introduced
- [ ] Interactive auth changes preserve the fail-closed flag, Redis-only OTP challenges and audit evidence; no SMS OTP path is introduced

---

## 2. Dependency map (critical path)

```
Phase 0 Foundation
   │  monorepo, Docker, Postgres, Redis, Prisma, CI, health endpoint
   ▼
Phase 1 SaaS core ────────────────┐
   │  auth, org, outlet, RBAC     │  tenant isolation must be stable here
   │  RLS, leak tests T1–T20      │
   ▼                              │
Phase 2 Gym operations            │
   │  members, plans, memberships │
   │  attendance, QR, devices     │
   ├──────────────▶ Phase 4 Communications (needs members + events)
   ▼                              │
Phase 3 CRM & finance ◀───────────┘
   │  leads, payments, invoices
   │  expenses, ledger
   ▼
Phase 5 Automation ◀── Phase 4 accounts + Phase 3 payment events
   │  engine, builder, reliability
   ▼
Phase 6 Fitness ──▶ Phase 7 Member PWA
   │                  (PWA also needs Phase 2/3/4)
   ▼
Phase 8 SaaS admin & subscriptions
   │  (needs entitlements from Phase 1 + billing from Phase 3 patterns)
   ▼
Phase 9 Production readiness
```

Cannot be parallelized safely: Phase 1 before any tenant module; Phase 3 before automation
payment actions; Phase 4 before automation messaging actions.

Can be parallelized after Phase 3: CRM/finance polish and trainer/fitness module work;
PWA UI shell and automation builder UI.

---

## 3. Phase gates

### Phase 0 — Foundation

| Deliverable | Gate |
| --- | --- |
| pnpm monorepo, shared tsconfig, lint/format | `pnpm install` + `pnpm lint` clean on clean checkout |
| Docker dev: Postgres 16, Redis 7, S3Mock, Mailpit | `docker compose up -d`, all health checks green |
| Prisma schema skeleton + migration | `prisma migrate deploy` succeeds from empty DB |
| Roles `gym`/`gym_app`/`gym_platform` + default grants | Runtime role cannot bypass RLS |
| NestJS app with `/health`, config validation | Health reports DB/Redis reachability |
| Next.js admin + member PWA shells | Both build and render from API health |
| CI: lint, typecheck, test, Prisma validate | Pipeline green on PR |
| `.env.example`, gitignore, README | No secret in git history |

### Phase 1 — SaaS core

| Deliverable | Gate |
| --- | --- |
| Global users, registration, login, refresh, reset | Auth integration tests incl. reuse detection |
| Organization provisioning, switcher, branding settings | Owner can create org and switch between two orgs |
| Outlets CRUD + active outlet selection | Outlet of another org → 403 |
| Invitations, staff onboarding | Accept flow creates `organization_users` + role |
| Roles, permissions, custom roles, outlet scope | Permission guard test per route |
| TenantResolver + subscription guard | `TENANT_REQUIRED`, `TENANT_ACCESS_DENIED` tested |
| RLS policies + composite FKs on all Phase 1 tables | Introspection test + T1–T20 green |
| Super Admin guard + `platform_users` + audit writer | Cross-tenant read without permission → 403 + audit |

**Hard stop:** do not continue until leak tests and pooled-connection test (T12) pass.

#### Phase 1 evidence (2026-11-29)

- **Migrations only:** `20261129120000_init`, `20261129131000_rls_empty_context` and
  `20261129143000_phase1_auth_rbac` deploy cleanly to a fresh database
  (`gym_saas_phase1_final`). No destructive reset or hand-edited row is used by a test.
- **Full check:** `corepack pnpm check` green — 24 active API tests plus 12 explicit future-phase
  todos, and 10 active package/worker tests. `corepack pnpm prisma:generate` and
  `corepack pnpm prisma:validate` pass.
- **Database isolation:** `corepack pnpm db:verify` passes on both the working database and the
  fresh database. `schema-isolation.spec.ts` checks FORCE RLS/policies, composite Phase 1
  FKs, pending-invitation uniqueness and `NOBYPASSRLS` on `gym_app`.
- **HTTP leak matrix:** active Phase 1 scenarios T5, T6, T7, T12, T15, T16, T17 and T18 are
  green against real Postgres and Redis; the remaining 12 scenarios are `it.todo` entries for
  later modules, not skipped Phase 1 work.
- **Live API smoke:** register → `/auth/me` → two organizations → outlet creation and switch →
  foreign outlet `403 OUTLET_ACCESS_DENIED` → `?outletId` filter → refresh rotation → reuse
  `401 REFRESH_TOKEN_REUSE` with family revocation → recovery login `200`. A body
  `organizationId` returns `400 ORGANIZATION_ID_NOT_ALLOWED`.
- **OpenAPI/client:** `GET /api/docs-json` exposes the Phase 1 auth, organization, outlet,
  invitation, role/permission and super-admin paths. `packages/api-client` has typed groups for
  every one of them and is covered by 3 unit tests.
- **CI:** `.github/workflows/ci.yml` runs validate/generate → `pnpm check` → role bootstrap →
  fresh `prisma:deploy` → `db:verify` → app builds → real `/health` smoke.

### Phase 2 — Core gym operations

Members CRUD/search/pagination, profiles, documents, notes, tags, history; plans with price
versions; membership activate/renew/freeze/unfreeze/cancel with state machine tests; catalogue;
attendance check-in/out, QR signed tokens, inside-now, reports; device adapter interface with
a mock provider (no real vendor integration until contracted).

Gate: all lifecycle transitions tested, duplicate active check-in blocked, QR replay rejected,
member code unique per org.

#### Phase 2 evidence (2026-11-29)

- **Migrations only:** `20261129160000_phase2_gym_operations` deploys after the three Phase 0/1
  migrations on fresh databases (`gym_saas_phase2_final` and `gym_saas_phase2_gate2`). No
  destructive reset or hand-edited row is used by a test or by the smoke script.
- **Full check:** `corepack pnpm check` and `corepack pnpm lint` green — 51 API tests passed with
  6 explicit future-phase todos, plus 13 active package/worker tests (api-client 4, config 3,
  validation 4, worker 2). `corepack pnpm prisma:generate` and `corepack pnpm prisma:validate`
  pass. Shared packages and all four apps build cleanly with `NODE_ENV=production`, matching CI.
- **Database isolation:** `schema-isolation.spec.ts` gates Phase 2 composite FKs, per-org member
  codes, device-event uniqueness and RLS on the new tables; `corepack pnpm db:verify` passes on
  both the working and fresh databases.
- **HTTP leak matrix:** Phase 2 scenarios T1–T4, T8 and T20 are active and green (cross-tenant
  member/membership reads and writes, foreign member/plan in a membership, phone search); six
  scenarios remain explicit `it.todo` entries for modules that do not exist yet.
- **Live API smoke:** `corepack pnpm smoke:phase2` passes 67 assertions against the running API:
  register → default outlet → member + profile → plan + immutable version → membership
  `PENDING_PAYMENT` → activate → freeze → unfreeze with expiry extended → duplicate active
  check-in rejected → check-out → inside/report → signed QR token/verify/check-in/replay `409` →
  mock device event/replay `200 duplicate:true` → body `organizationId` `400`.
- **OpenAPI/client:** `/api/docs-json` exposes the Phase 2 paths; `packages/api-client` has typed
  groups with 4 unit tests. Client routes match the server: profile has a `GET`, membership
  detail carries `freezes`/`history`, and `today`/`inside` take no outlet filter.
- **Admin UI:** dashboard pages read members, plans and attendance from PostgreSQL through the
  typed client with forwarded cookies; no hardcoded business records.
- **Phase 2 boundaries (deliberate, not deferred bugs):** no scheduled expiry job — a passed-expiry
  `ACTIVE` membership is non-checkin-able and listed by `/memberships/expiring` but its stored
  status is not auto-mutated; `@db.Date` values are computed in UTC; the device provider is a mock
  only; an open freeze keeps `endDate = startDate` until it is closed.

### Phase 3 — CRM & finance

Enquiries, sources, assignment, activities, follow-ups, tasks, trials, conversion;
payment records, allocations, partial/advance payments, refunds, outstanding dues derived;
Razorpay order + signature verification + idempotent webhook; GST-ready invoices with locked
counter numbering + PDF; expenses + attachments; ledger/journal double-entry; finance reports.

Gate: 5× duplicate webhook → one state change; partial payment allocation correct; refund does
not double-extend membership; posted journal entries immutable; gym accounting and SaaS
subscription accounting share no rows.

#### Phase 3 evidence

- **Migrations:** three additive migrations on top of Phases 0–2 —
  `20261129170000_phase3_crm_finance`, `20261129173000_phase3_payment_invoice_reference`,
  `20261129174000_phase3_invoice_issue_immutability`. A fresh `gym_saas_phase3_gate` database
  applied all 7 migrations in order; `prisma:generate` and `prisma:validate` pass. No seed or
  hardcoded business rows exist in any migration.
- **Automated tests:** `corepack pnpm check` passes lint, typecheck and all test suites: 79 active
  tests (66 API with 2 todos, 4 api-client, 3 config, 4 validation, 2 worker). New Phase 3
  integration tests cover CRM tenant
  isolation, FIFO partial allocation and advances, refund idempotency without membership expiry
  changes, posted-journal immutability, exclusive CGST/SGST vs IGST, signed webhook replay,
  unsigned-webhook rejection and accounting separation. Leak-matrix scenarios T9, T10, T14 and T19
  are active; the Phase 4/5 scenarios T11 and T13 were scheduled here and are active in their own phases.
- **Database isolation:** `schema-isolation.spec.ts` asserts FORCE RLS on every tenant-owned table,
  Phase 3 composite FKs, uniqueness, immutability/money-cap triggers, checks and role grants.
  `corepack pnpm db:verify` passes on the working database and on the fresh 7-migration database,
  including a rolled-back cross-tenant finance write attempt.
- **Live API smoke:** `corepack pnpm smoke:phase3` passes 90 assertions against the running API:
  enquiries/follow-ups/tasks/trials → expense posting and reversing entry → GST invoice numbering
  and PDF → FIFO payment and advance → idempotent manual refund with unchanged membership expiry →
  cross-tenant `404`s → 5 signed capture webhooks with one journal entry, one domain event and one
  claimed gateway event → 3 duplicate refund webhooks with one refund. The API must be started with
  `RAZORPAY_WEBHOOK_SECRET` for the signed replay section; without it the smoke asserts fail-closed
  `503 PAYMENT_GATEWAY_UNAVAILABLE`.
- **Live regression:** `corepack pnpm smoke:phase2` still passes all 67 assertions after Phase 3.
- **OpenAPI/client:** typed client groups cover enquiries, CRM dashboard, trials, expenses, finance,
  invoices (including PDF and by-number) and payments; all documented paths are present in
  `/api/docs-json`.
- **Phase 3 boundary (deliberate, not deferred bugs):** Razorpay is a platform account only — the
  per-org credential table is schema-reserved; without gateway credentials checkout fails closed
  with `503 PAYMENT_GATEWAY_UNAVAILABLE`. Refunds do not reverse invoice allocations; corrections
  use credit notes and reversing entries. `relatedType`/`itemType` values remain limited to the
  types implemented in this phase. Checkout stays on `page`/`limit` pagination.

### Phase 4 — Communications

Per-org WhatsApp account connection (Embedded Signup or manual token fallback), encrypted
credentials, template sync, approved-template send, 24 h window enforcement; Meta webhook
verification + idempotency; inbox/conversations/assignment; Resend/SMTP/SES accounts, template
editor, campaigns, scheduling, delivery events, bounces; consent + suppression; unified
notification service.

Gate: real sandbox account messages delivered (no simulated success), forged signatures
rejected, tenant A cannot send with tenant B's credentials, no token in API/log.

#### Phase 4 decisions (approved before implementation)

- WhatsApp onboarding uses the **manual token path** first: per-org WABA id, phone number id and
  access token, envelope-encrypted at rest. Embedded Signup OAuth is schema-reserved but not
  implemented, so no Meta Tech Provider status is required.
- Email uses **SMTP first** through a provider-agnostic adapter; `RESEND` and `SES` values are
  accepted by the schema but their live adapters are reserved for a later phase.
- The real-sandbox delivery gate stays **open** until sandbox credentials are supplied. The
  implementation is proved with a mock WhatsApp gateway and real SMTP against local Mailpit;
  `phase4-smoke` must report the live-delivery gate as unverified rather than simulate success.
- Send policy: `MARKETING` requires recorded `OPT_IN`; `UTILITY` and `AUTHENTICATION` do not;
  suppression blocks every send; non-template WhatsApp messages outside the 24 h inbound window
  are rejected with `WHATSAPP_WINDOW_CLOSED` (never silently converted to a template).
- A synced WhatsApp template's approved Meta category is authoritative: a caller cannot declare a
  marketing template as `UTILITY` to bypass the recorded opt-in check.

#### Phase 4 evidence

- **Migration:** nine ordered migrations deploy cleanly. Phase 4 adds 16 tenant-owned communication
  tables with fail-closed `FORCE ROW LEVEL SECURITY`, org-scoped policies and composite FKs; the
  follow-up migration indexes `email_events.providerMessageId` for webhook dedupe. `db:verify`
  checks the Phase 4 shapes, grants and cross-tenant write rejection.
- **Automated tests:** `corepack pnpm --filter @gym-saas/api test` passes 75 active tests. The nine
  Phase 4 gates cover verification-token equality, encrypted credentials with no token or secret in
  an API response, marketing opt-in, org-scoped idempotent sends, the 24 h session window opened by
  a signed inbound webhook, forged-signature rejection, exactly-once webhook replay, phone-number-id
  tenant routing, tenant B's failed use of tenant A's account id, and real SMTP delivery to Mailpit
  followed by a signed bounce and suppression.
- **Live API smoke:** `corepack pnpm smoke:phase4` passes 74 assertions over HTTP with a throwaway
  organization and prints the live-delivery gates as `UNVERIFIED` rather than simulating a successful
  Meta or hosted-email sandbox delivery.
- **Gate status:** code paths, policy, signature checks, tenant isolation and real local SMTP
  delivery are verified. **Real Meta sandbox message delivery and hosted-email sandbox delivery are
  PENDING DEPLOYMENT** until per-org WABA/phone-number/token and hosted sandbox credentials are
  supplied; the smoke prints them as `UNVERIFIED` and does not simulate success. The API defaults
  to the mock WhatsApp gateway; production must explicitly opt into `live`.

### Phase 5 — Automation

Event publisher + outbox relay; trigger matcher per org; graph validator + versioned executor;
condition/delay/messaging/task/payment-link/member-update/webhook nodes; drag-and-drop builder;
publish/pause/duplicate; execution history, retries with backoff, DLQ, per-org rate limits,
timeouts, cancellation; 10 default workflows.

Gate: duplicate event → one execution; delayed steps survive worker restart; failed action
retries without duplicate message; workflow cannot trigger itself in a loop; execution logs
persist and are org-scoped.

#### Phase 5 decisions (approved before implementation)

- Ten paused defaults are installed per organization: `member.created`, `membership.expiring`,
  `membership.expired`, `payment.received`, `payment.failed`, `invoice.issued`, `refund.completed`,
  `attendance.inactivity_detected`, `enquiry.followup_due`, `enquiry.converted`. Publishing is explicit.
- Webhook nodes call an HMAC-signed URL with a per-node envelope-encrypted shared secret; the raw
  body signature is `sha256=<hex HMAC>` in `X-Gym-SaaS-Signature`, with standard retries and dedupe.
- Loop guard: after ten executions for the same `(workflow, entity)` within ten minutes, further
  executions are blocked. Messaging and webhook actions also use per-org token buckets; the public
  API keeps its existing sliding window.
- `POST /automation/executions/:id/cancel` and schedule CRUD (`GET`/`POST .../schedules`,
  `PATCH`/`DELETE /schedules/:id`) are first-class routes; `POST .../validate` returns `200`.
- BullMQ job ids are sha256 hashes of composite keys because custom ids cannot contain `:`.
- Relayed domain events resolve a real active organization user as actor (FK-safe). `duplicate`
  means an automation/outbox event already exists, not merely that an execution row exists.
- Workflow graph data is validated and versioned; conditions use a fixed operator registry, never
  arbitrary code evaluation.

#### Phase 5 evidence

- **Migration:** eleven ordered migrations deploy cleanly on a fresh database. Phase 5 adds ten
  tenant-owned automation tables with `FORCE ROW LEVEL SECURITY`, composite org-scoped FKs and
  uniqueness indexes; the follow-up migration pins two index names that exceeded PostgreSQL's
  63-byte identifier limit. `db:verify` passes on both the fresh and primary databases.
- **Automated tests:** `corepack pnpm check` passes 87 active API tests (one Phase 4 `it.todo`
  remains; T13 is active in the automation suite), the two worker contract tests and lint/typecheck.
  The twelve Phase 5 tests cover ten default workflows, graph validation/schedules, duplicate event
  → one execution, delayed-step redelivery after a queue reset, webhook HMAC, retry to DLQ and back
  without a second message, cancellation, loop blocking at eleven events, and org-scoped execution
  logs. `schema-isolation.spec.ts` checks the Phase 5 FKs, indexes, grants and no-context rejection.
- **Live API smoke:** `corepack pnpm smoke:phase5` passes 52 assertions over HTTP with throwaway
  organizations: defaults, graph validation, task execution, dedupe, execution detail/logs, T13
  foreign-entity rejection, cancellation, tenant reads and OpenAPI paths. Restart recovery and
  retry-without-duplicate are proven in the real Postgres/Redis/BullMQ integration tests.
- **Builds:** shared packages, API, worker, admin (including the automation builder route) and
  member PWA production builds all pass. Phase 2 (67), Phase 3 (90) and Phase 4 (74) live smokes
  still pass. Phase 4's real Meta and hosted-email sandbox deliveries remain `PENDING DEPLOYMENT`.

### Phase 6 — Fitness operations

Trainers, availability, assignments, PT sessions with conflict prevention; exercise library;
workout/diet plan builders and assignments; measurements/progress charts; class schedules,
booking capacity and waitlists. Trainer sees only assigned members.

Gate: two concurrent bookings cannot exceed capacity; overlapping trainer sessions rejected;
trainer role cannot read unassigned member data.

#### Phase 6 decisions (approved before implementation)

- The public class schedule endpoint stays deferred in v1; class reads require member/staff auth.
- `POST /fitness/sessions` names the trainer explicitly in the body; the trainer is not inferred
  from the caller because owners and managers may book on a trainer's calendar.
- Session creation and class booking require `Idempotency-Key`; retries return the stored row.
- Class booking locks the `class_schedules` row, so a full class returns `WAITLISTED` instead of
  exceeding capacity. Cancelling a booking promotes the earliest waiting member in the same
  transaction. Session creation locks the trainer row and rejects overlapping `SCHEDULED`
  sessions with `TRAINER_SESSION_CONFLICT`.
- Trainer-scoped reads check the seeded `Trainer` role plus an active `trainer_assignments` row;
  unassigned member data returns `403 MEMBER_NOT_ASSIGNED`.

#### Phase 6 evidence

- **Migration:** twelve ordered migrations deploy cleanly on a fresh database. Phase 6 adds the
  fitness tables with `FORCE ROW LEVEL SECURITY`, 23 composite org-scoped foreign keys, 13
  uniqueness indexes and 7 domain check constraints; no demo rows are inserted.
- **Automated tests:** `corepack pnpm check` passes lint, typecheck, 18 API test files with
  98 passing API tests plus one intentional Phase 4 `it.todo`, the two worker contract tests, and
  the shared-package suites. Four Phase 6 tests use real Postgres/Redis for the capacity race,
  trainer overlap/idempotency, assigned-member-only trainer reads and tenant isolation; five
  mapping tests and shared-schema validation tests cover the contracts. Leak-matrix T21 (foreign
  class read/booking) and T22 (trainer assignment boundary) are active.
- **Database isolation:** `schema-isolation.spec.ts` and `corepack pnpm db:verify` assert the Phase 6
  FKs, indexes, checks, grants, fail-closed RLS reads and a rejected cross-tenant booking write.
  Both pass on the primary database and on a fresh 12-migration database.
- **Live API smoke:** `corepack pnpm smoke:phase6` passes 97 assertions over HTTP with throwaway
  organizations: trainer onboarding, availability/assignments, capacity race with waitlist
  promotion, overlapping-session rejection, plans/measurements, unassigned-member denial,
  cross-tenant `404`s and OpenAPI paths. The smoke runs against the production-compiled API, which
  also caught and verified the DTO metadata fix for runtime body/query validation.
- **Regressions and builds:** Phase 2 (67), Phase 3 (90), Phase 4 (74) and Phase 5 (52) live
  smokes still pass. Shared packages, API, worker, admin (including the Fitness routes) and
  member PWA production builds all pass. Phase 4's real Meta and hosted-email sandbox deliveries
  remain `PENDING DEPLOYMENT`.

### Phase 7 — Member PWA

Installable manifest, service worker, offline shell (no PII cached), push device registration;
member login provisioned by a staff-issued signed email invite (extended by email OTP login;
see §7 "Current auth contract"), digital card,
signed QR, membership validity, renewal checkout, payments/invoices, attendance history,
workouts/diet/progress, class booking, notifications, support and referral links.

Gate: PWA installs on Android/iOS; member A cannot read member B by ID manipulation; no
sensitive data in offline storage; QR expires.

#### Phase 7 evidence

- **Migration:** thirteen ordered migrations deploy cleanly on a fresh database
  (`gym_saas_phase7_fresh_1795981179`). Phase 7 adds the member invitation/device/support/referral
  tables with `FORCE ROW LEVEL SECURITY`, member↔user uniqueness, five composite org-scoped
  foreign keys and fourteen uniqueness/lookup indexes; no demo rows are inserted.
- **Automated tests:** `corepack pnpm check` passes lint, typecheck, 19 API test files with
  103 passing API tests plus one intentional Phase 4 `it.todo`, the two PWA offline-safety tests,
  the two worker contract tests and the shared-package suites. Four Phase 7 integration tests
  use real Postgres/Redis/SMTP for the invite/session boundary, member-ID smuggling denial,
  member-bound QR/replay and owned renewal checkout. The service QR unit suite also proves
  expiration, signature tampering, foreign-tenant rejection and replay.
- **Database isolation:** `schema-isolation.spec.ts` and `corepack pnpm db:verify` assert the
  Phase 7 tables, FKs, indexes, grants, fail-closed RLS reads and a rejected cross-tenant support
  write. Both pass on the primary database and on the fresh 13-migration database.
- **Live API smoke:** `corepack pnpm smoke:phase7` passes 123 assertions against the
  production-compiled API and the production-built member PWA. It verifies real Mailpit SMTP
  delivery and a single-use invite link pointing at the member PWA, distinct httpOnly member
  cookies, staff-token rejection, CSRF rejection, query/header/body `memberId` and tenant
  smuggling denial, member-scoped support/device/notification/invoice reads, a 3-second signed
  QR that is consumed once and then rejected with `QR_TOKEN_EXPIRED`, mock renewal checkout
  captured by the signed Razorpay webhook (replay reported duplicate), the BFF allowlist/no-store
  behaviour, install manifest/icons, offline shell and no cookies or member data in rendered HTML.
- **Regressions and builds:** Phase 2 (67), Phase 3 (90), Phase 4 (74), Phase 5 (52) and Phase 6
  (97) live smokes still pass. Shared packages, API, worker, admin and member PWA production
  builds all pass. Phase 4's real Meta and hosted-email sandbox deliveries remain `PENDING DEPLOYMENT`.

### Phase 8 — SaaS admin & subscriptions

Platform login + MFA; org list/search/usage; plans with monthly/quarterly/yearly pricing, trial,
entitlements, limits and coupons; subscription invoices, renewal/failure/grace/cancellation;
MRR/ARR/churn and usage dashboards; entitlement enforcement in the Phase 1 guard; HMAC-signed
platform renewal webhooks; org suspend/reactivate/soft-delete/restore/export/purge.

Gate: expired subscription access rules verified per route; platform accounting isolated;
all platform actions audited.

#### Phase 8 decisions (approved before implementation)

- Billing defaults: a 14-day trial unless the plan or coupon overrides it; a 7-day grace period
  after a failed renewal; cancellation takes effect at period end. `TRIALING`/`ACTIVE` have full
  access; `PAST_DUE` within grace keeps writes enabled and emits `X-Subscription-Warning`; after
  grace, `CANCELLED`, `SUSPENDED` and `PAST_DUE` allow read-only and billing routes only
  (`@AllowWhenSubscriptionInactive()`).
- `SubscriptionGuard` enforces entitlement and usage-limit metadata per route. Tenants with no
  subscription row keep the historical full-access default.
- Platform routes live under `/api/v1/super-admin/*` for organizations, plans, coupons,
  subscriptions, invoices, revenue, usage and lifecycle actions, plus
  `PATCH /super-admin/organizations/:id/suspend`. Lifecycle actions are reactivate, soft-delete,
  restore, export and purge with a 90-day retention window. Tenant billing reads are
  `GET /api/v1/billing/invoices` and `GET /api/v1/billing/usage`.
- Platform Razorpay renewal webhooks arrive at `POST /api/v1/webhooks/razorpay/platform`: HMAC
  signature, event-id dedupe and amount verification. The platform gateway account is configured
  from env; local development uses a mock checkout when Razorpay credentials are absent. Billing
  stays INR-only.
- Platform accounting is isolated: `platform_ledger_entries` and `platform_webhook_events` have
  no tenant RLS policy and no `gym_app` grant; `gym_app` may read only `subscription_invoices` and
  `usage_records` (RLS-protected, read-only), while `gym_platform` writes coupons, invoices,
  usage, ledger and webhook events. Every platform action writes an `AuditService` row.
- Gym owner/staff MFA is optional via `/api/v1/auth/mfa/{setup,enable,disable}` and login
  `code`/`recoveryCode`. `SUPER_ADMIN` platform users must have MFA (`MFA_REQUIRED` plus an audited
  denial when absent); `SUPPORT` is not MFA-gated. Platform MFA uses
  `/api/v1/super-admin/mfa/{setup,enable}` and the login second factor. Recovery codes in
  `user_recovery_codes` / `platform_recovery_codes` are hashed and single-use.
- The typed API client adds `api.platform.*`, `api.platform.billing.*`, `api.billing.*` and
  `auth.mfa` methods. The admin UI adds `/super-admin`, `/super-admin/login` and `/super-admin/mfa`
  behind a same-origin allowlisted BFF at `/api/platform/[...path]`.

#### Phase 8 status (implemented and verified)

- **Migrations:** three additive migrations after the Phase 7 baseline —
  `20261130020000_phase8_saas_billing`, `20261130021000_phase8_owner_mfa` and
  `20261130022000_phase8_platform_grants`. A fresh migration deploy now applies 16 migrations in
  order. New models: `Coupon`, `SubscriptionInvoice`, `UsageRecord`, `PlatformLedgerEntry`,
  `PlatformWebhookEvent`, `UserRecoveryCode`; new enums: `BillingInterval`,
  `SubscriptionInvoiceStatus`, `CouponStatus`, `PlatformLedgerEntryType`; new fields on
  `organizations`, `subscription_plans`, `subscriptions`, `users`, `platform_users` and
  `platform_recovery_codes`.
- **Verified:** `corepack pnpm check`, `pnpm lint`, `prisma:generate`, `prisma:validate`, a fresh
  `prisma:deploy` (16 migrations), `db:verify`, schema-isolation tests, the Phase 8 integration test
  (9 tests), all four app builds, and live Phase 2–8 smokes (67/90/74/52/97/123/104 assertions).
  Phase 4's live Meta and hosted-email sandbox deliveries remain `PENDING DEPLOYMENT`.
- **Deferred:** custom domains (slug-based subdomains only) and optional Phase 9 follow-ups such as
  batch endpoints/read replicas until a measured need exists.

### Phase 9 — Production readiness

Security audit, tenant pen test, permission matrix test, load tests, index tuning, backup/restore
drill, Dockerfiles, Nginx config, env templates, runbooks, monitoring/alerting, rollback plan.

Gate: every security acceptance item in `SECURITY.md` §8 evidenced; restore tested; no known
critical/high finding open.

#### Phase 9 status (implemented and locally verified)

Implemented: security gate tests (T1–T22 including T11, route coverage, password/log checks,
forged email HMAC rejection, rate-limit gates, upload validation and ClamAV hook), API `/metrics`,
production Dockerfiles, Nginx reverse proxy, ClamAV/Prometheus/Grafana/Alertmanager compose
services, env templates, runbooks, rollback plan, dependency audit CI step, and a live
`smoke:phase9` script. Evidence is recorded in `docs/security/AUDIT_EVIDENCE.md` and the runbooks.

S4 (India data residency) is a deployment-time constraint: use India-region Postgres/object
storage/monitoring and verify it during deployment review. S5 (upload malware scanning) uses the
ClamAV sidecar with production-equivalent guidance in the runbook.

Final local verification: `pnpm check` (31 files / 159 tests), `pnpm audit --audit-level=high`
(exit 0, no high/critical), a fresh 16-migration deploy with `db:verify`, a real
`pg_dump`/`pg_restore` drill into a clean database, all four app builds, live Phase 2–9 smokes
(67/90/74/52/97/123/104 assertions plus Phase 9 6/6), and a 480-request load test with zero
errors. Results are in `docs/security/AUDIT_EVIDENCE.md`. Deployment-time gates (India residency
evidence, TLS activation, ClamAV EICAR scan, production backup restore, Meta authentication/message
delivery and hosted-email delivery) remain `PENDING DEPLOYMENT`.

---

## 4. Immediate next steps (after approval)

### Sprint 1 — Phase 0

1. Confirm open decisions O1, O3, O9, O10, S3 (they affect Phase 1 code).
2. Create workspace manifests: root `package.json`, `pnpm-workspace.yaml`, `tsconfig.base.json`.
3. Create app skeletons: `apps/api` (NestJS), `apps/admin` and `apps/member-pwa` (Next.js),
   `apps/worker` (BullMQ), `packages/*`.
4. Add `docker-compose.yml` + Postgres init roles script from `MULTI_TENANCY.md` §5.
5. Add typed config schema and `/health` (DB + Redis checks).
6. Add initial Prisma migration with global/platform tables and role/grant SQL.
7. Add CI workflow: install → lint → typecheck → test → prisma validate.
8. Verify from a clean clone: install, compose up, migrate, health, CI.

### Sprint 2 — Phase 1 part A

1. `users`, `platform_users`, `authn` (register/login/refresh/reset), session storage.
2. `organizations`, `organization_users`, onboarding, organization switcher.
3. `outlets` CRUD + active outlet header validation.
4. `rbac` tables, permission guard, system role seed.
5. `TenantContext`, `TenantResolver`, `withTenantTransaction`.
6. Leak tests T1–T20 harness with two seeded tenants.
7. Subscription status guard stub (entitlements default from plan).

### Sprint 3 — Phase 1 part B

1. RLS policies + composite FKs for all Phase 1 tables; introspection test.
2. Invitations + staff onboarding; custom roles; outlet-scoped permissions.
3. Organization settings/branding; subscription guard enforcement.
4. Super Admin guard, audit logging, platform user MFA.
5. Frontend: login, registration, onboarding, outlet creation, switcher, role management.
6. Full Phase 1 gate review before Phase 2 begins.

---

## 5. Repository checklist mapped to phases

| # | Checklist item | Phase | Evidence |
| --- | --- | --- | --- |
| 1 | Repository architecture & documentation | 0 | These six docs + README |
| 2 | Multi-tenant database & RLS | 1 | Migration + introspection test + T1–T20 |
| 3 | Authentication and role permissions | 1 | Auth/RBAC integration tests |
| 4 | Organization and outlet management | 1 | E2E onboarding flow |
| 5 | Members and membership management | 2 | Lifecycle state-machine tests |
| 6 | Plans and catalogue | 2 | CRUD + version tests |
| 7 | QR and biometric attendance | 2 | QR expiry + device adapter tests |
| 8 | Enquiries and CRM | 3 | Conversion + follow-up tests |
| 9 | Payments and GST invoices | 3 | Webhook replay + numbering tests |
| 10 | Expenses and finance | 3 | Ledger balance tests |
| 11 | Staff and trainer management | 1/6 | Permission + assignment tests |
| 12 | WhatsApp Cloud API per gym | 4 | Sandbox delivery + signature tests |
| 13 | Email integration per gym | 4 | Provider sandbox + bounce tests |
| 14 | Shared communication inbox | 4 | Conversation threading tests |
| 15 | Visual automation builder | 5 | Graph validation + execution tests |
| 16 | Workout, diet and class management | 6 | Capacity + conflict tests |
| 17 | Member PWA | 7 | Install + access-control tests |
| 18 | Super Admin and SaaS billing | 8 | Entitlement + audit integration tests; Phase 8 live smoke (104 assertions) |
| 19 | Reports and exports | 3/8/9 | Export isolation test (T19) |
| 20 | Security and production testing | 9 | `SECURITY.md` §8 evidence |

---

## 6. Risk register

| Risk | Phase | Mitigation |
| --- | --- | --- |
| Meta Tech Provider status not granted | 4 | Start application during Phase 0; manual token fallback |
| RLS added late forces query rewrites | 1 | Add from the first tenant table, not retroactively |
| Automation grows into a hardcoded reminder system | 5 | Outbox + generic action registry; no messaging imports in business modules |
| Invoice numbering gaps under load | 3 | Locked counter row, load test |
| PWA caches sensitive data | 7 | Cache allowlist test, no user data in service worker cache |
| Scope creep into separate deployments per gym | 1 | Reject any code path keyed on "current deployment's gym" |
| Test suite becomes mock-only | 1+ | CI requires real Postgres + Redis services for integration jobs |

---

## 7. Phase decisions

| ID | Status | Decision |
| --- | --- | --- |
| O1 | Resolved in Phase 1 | HttpOnly cookie sessions with rotating refresh tokens and family-reuse revocation |
| O5 | Resolved in Phase 1 | One role set per org; outlet grants and active-outlet selection on top |
| O9 | Resolved in Phase 1 | INR only in v1; `currency` column reserved |
| O10 | Resolved in Phase 1 | Separate `platform_users` table and login route |
| S3 | Resolved in Phase 1 | Same-site `app.<domain>` / `api.<domain>` cookie configuration |
| M2 | Resolved in Phase 1 | Platform identity is separate from gym identities and audited |
| A2 | Resolved in Phase 1 | Body `organizationId` returns `400 ORGANIZATION_ID_NOT_ALLOWED` |
| O3 | Resolved in Phase 3 | Razorpay platform account first; reserve per-org credential table schema only; resolve tenant from stored order/receipt |
| O4 | Resolved in Phase 3 | Exclusive GST, CGST/SGST intra-state and IGST inter-state from org vs customer state, HSN/SAC per item, rate stored as percent |
| O6 | Resolved in Phase 2 | Unfreeze extends membership expiry by the frozen days |
| O7 | Resolved for Phase 2 | Adapter interface + mock provider only; no vendor until contracted |
| O8 | Resolved in Phase 8 | 90-day soft retention after churn, then audited export and purge; platform staff only |
| AUTH-1 | Resolved | Email + password and email OTP are primary; WhatsApp OTP only for previously verified/linked numbers via approved Meta template; Google sign-in optional; SMS OTP removed |
| AUTH-2 | Resolved | `AUTH_PASSWORD_LOGIN_ENABLED=false` default in production, CI/test opt in; gates all interactive auth flows, not just password login; refresh/logout/me stay available |

Phase 2 contract decisions (approved before implementation, not invented in code):

- Membership creation starts at `PENDING_PAYMENT`; only the explicit `activate` endpoint moves it
  to `ACTIVE`, because no payment verification exists in this phase.
- The permission catalogue has no `plans.*` keys, so plan routes use `memberships.view`/`manage`.
- A repeated device event with the same `eventId` returns `200` with the stored result and
  `duplicate: true`; a repeated QR token returns `409 QR_TOKEN_REPLAY`.
- `X-Outlet-Id` validates scope and sets the active outlet but is not a read filter; lists use an
  explicit `?outletId=`.

Phase 3 contract decisions (approved before implementation, not invented in code):

- Razorpay uses the platform account from env. Checkout receipts embed the org and local invoice;
  webhooks resolve the tenant only from a stored order/receipt, never from payload notes.
- Invoices use exclusive GST: CGST+SGST for intra-state and IGST for inter-state based on the
  organization state and the customer state. HSN/SAC is stored per line and `taxRate` is a percent.
- Invoice numbers come from a locked per-org/per-FY/per-prefix counter in the Indian FY format
  `INV/<FY>/<prefix>/NNNNNN`; lists stay on page/limit pagination.
- The default org chart posts payment receipts, refunds and expenses to double-entry journals.
  `POSTED` lines are immutable; corrections are reversing entries only.
- Payments allocate oldest unpaid invoices first; overpayments remain unallocated advances.
  Refunds come only from captured payments and never mutate membership expiry.
- Idempotency keys remain org-scoped `(organizationId, scope, key)` under RLS; webhook and manual
  verification share the same scope.

Phase 6 contract decisions (approved before implementation, not invented in code):

- Trainers are staff profiles linked to an org user and outlet; their permissions come from the
  normal role catalogue, and member data access is additionally gated on an active assignment.
- `POST /fitness/sessions` requires `trainerId`; session and class booking writes require an
  `Idempotency-Key`. The public schedule endpoint is deferred, so v1 readers are authenticated.
- A class booking at capacity becomes `WAITLISTED` rather than failing; cancellation promotes the
  oldest waiting member. Overlapping trainer sessions are rejected, not silently rescheduled.

Phase 7 contract decisions (approved before implementation, not invented in code):

- The Phase 7 baseline gave a member a first credential only through a staff-issued, signed email
  invite that links an existing member row to a user and lets the member set a password. That
  baseline is extended by the current auth contract below; phone/SMS OTP was never implemented and
  is removed, and magic links are not used.
- Member sessions use the same httpOnly rotating-cookie pattern as staff, with a distinct member
  session type; tokens are never exposed to JavaScript.
- Renewal checkout reuses the Phase 3 Razorpay platform account and signed webhook; the mock gateway
  remains available for local smokes. Per-org gateway credentials are still out of scope.
- Push permission, support tickets and referral-link tracking get real tenant-scoped APIs and UI in
  this phase. Actual push delivery uses a reserved adapter, not a contracted vendor.

Phase 8 contract decisions (approved before implementation, not invented in code):

- A 14-day trial applies unless a plan or coupon overrides it; a failed renewal grants a 7-day
  grace window, and cancellation is effective at period end rather than immediately.
- `PAST_DUE` in grace is a warning state, not a lockout: writes continue and responses carry
  `X-Subscription-Warning`. Only after grace do `CANCELLED`/`SUSPENDED`/`PAST_DUE` restrict callers
  to read-only and billing routes marked with `@AllowWhenSubscriptionInactive()`.
- Entitlement and usage-limit metadata is checked per route, not once per session. Legacy tenants
  without a subscription row retain the historical full-access behaviour.
- Platform writes go through `gym_platform` and are audited; tenant roles have no grant on the
  platform ledger or webhook-event tables and only read invoices/usage through RLS.

### Current auth contract (email-first)

This contract replaces the earlier reserved-phone/OTP assumptions; it is documentation of the
target behaviour, not a claim that rollout gates have passed.

- Primary: email + password, mandatory email OTP verification, passwordless email OTP login and
  email OTP password recovery. Registration collects full name, email, password and WhatsApp
  number; WhatsApp verification is optional with a visible **Skip for now** and skipping never
  blocks workspace provisioning.
- Optional: WhatsApp OTP verification/login only for previously verified/linked numbers, using
  the official Meta WhatsApp Cloud API with an approved `AUTHENTICATION` template; Google sign-in
  by authorization code + PKCE. Both fail closed with `503 PROVIDER_NOT_CONFIGURED` when
  credentials/templates are absent.
- Removed: SMS OTP as a channel, workflow or database field. OTP challenges live in Redis with
  hashed codes, five-minute expiry, five attempts, a 60-second resend cooldown, single-use
  consumption, rate limits and audit events. No durable SQL OTP table.
- Fail-closed: `AUTH_PASSWORD_LOGIN_ENABLED` defaults to `false` in production (CI/test opt in)
  and gates all interactive auth flows, not just password login. Anonymous OTP routes are behind
  the same flag plus explicit rate limits; refresh/logout/me stay available for session cleanup.
- API paths: `/api/v1/auth/otp/request|resend|verify`, `/api/v1/auth/google/start`,
  `/api/v1/member/auth/otp/request|resend|verify`, `/api/v1/member/auth/google/start` and
  `/api/v1/super-admin/otp/request|resend|verify`; all OTP variants share one request/verify shape.
- UI paths: `/login`, `/super-admin/login`, `/register`, `/verify-otp`, `/forgot-password`,
  `/reset-password` and `/preview` (canonical aliases preserved).
- Database: global `users` gains `email_verified_at`, `whatsapp_number`, `whatsapp_verified_at`
  and `google_subject`; tenant `members` gains the equivalent email/WhatsApp verification columns.
- Rollout evidence remains `PENDING DEPLOYMENT` for India residency, TLS activation, ClamAV EICAR,
  production backup restore, Meta delivery and hosted-email delivery.

Full decision list and later-phase items: `SYSTEM_ARCHITECTURE.md` §12, `MULTI_TENANCY.md` §10,
`SECURITY.md` §9, `ENTITY_RELATIONSHIPS.md` §13, `API_CONVENTIONS.md` §11.

---

## 8. Phase evidence index

| Phase | Evidence |
| --- | --- |
| 0 Foundation | §3 phase gate; fresh database migration deploy, health check and CI in `README.md` |
| 1 SaaS core | §3 "Phase 1 evidence" — migrations, 24 active API tests, leak matrix T5–T18, live auth/outlet smoke |
| 2 Gym operations | §3 "Phase 2 evidence" — 51 active API tests, leak matrix T1–T4/T8/T20, 67-assertion live smoke, fresh migration deploy, all app builds |
| 3 CRM & finance | §3 "Phase 3 evidence" — 66 active API tests, leak matrix T9/T10/T14/T19, 90-assertion live smoke with signed webhook replay, 7-migration fresh deploy, RLS/immutability DB gates |
| 4 Communications | §3 "Phase 4 evidence" — 75 active API tests, nine signed-webhook/consent/isolation/SMTP gates, 74-assertion live HTTP smoke with explicit unverified-delivery report, 9-migration deploy, RLS/grant DB gates; real sandbox delivery still open |
| 5 Automation | §3 "Phase 5 evidence" — default workflows, graph validation, real Postgres/Redis/BullMQ integration tests for dedupe, restart recovery, retry/DLQ, cancellation, loop guard and org-scoped logs, 11-migration fresh deploy, RLS/index DB gates, live HTTP smoke with T13 isolation |
| 6 Fitness | §3 "Phase 6 evidence" — trainer assignment and role boundary (T21/T22), capacity-race and trainer-conflict integration tests, 23 composite FKs/13 indexes/7 checks, 12-migration fresh deploy, 97-assertion live HTTP smoke, all app builds and Phase 2–5 regression smokes |
| 7 Member PWA | §3 "Phase 7 evidence" — invite/session and member-ID smuggling integration tests, short-TTL QR expiry/replay, PWA offline-safety tests, 5 composite FKs/14 indexes, 13-migration fresh deploy, 123-assertion live API+PWA smoke with real SMTP, signed webhook and install/offline gates, all app builds and Phase 2–6 regression smokes |
| 8 SaaS admin & subscriptions | §3 "Phase 8 status" — implemented with three migrations (16 total), trial/grace/cancellation and per-route entitlement rules, platform route/BFF/MFA and accounting-isolation decisions; 9 Phase 8 integration tests, 104-assertion live smoke, `check`, lint, generate/validate, fresh deploy, `db:verify`, schema isolation and all four app builds passing |
| 9 Production readiness | §3 "Phase 9 status" and `SECURITY.md` §8 — **implemented and locally verified**: security gate tests (T1–T22, decorator coverage, HMAC/secret/log checks, rate limits, upload validation and ClamAV hook), `pnpm audit --audit-level=high` (exit 0, no high/critical), `pnpm load:test` (480 requests, zero errors), real `pg_dump`/`pg_restore` drill into a clean DB, production Dockerfiles + Nginx + Prometheus/Grafana/Alertmanager + ClamAV assets, env templates, rollback/monitoring/security runbooks, all four app builds, and live Phase 2–9 smokes. Results: `docs/security/AUDIT_EVIDENCE.md`; procedures: `docs/runbooks/`. India residency, TLS activation, ClamAV EICAR, production backup restore, Meta delivery and hosted-email delivery remain `PENDING DEPLOYMENT` |

Reproduce the gates with a running API and the Docker services up:

```
corepack pnpm check
corepack pnpm prisma:generate
corepack pnpm prisma:validate
corepack pnpm prisma:deploy       # against a fresh database to prove migration ordering
corepack pnpm db:verify
corepack pnpm build               # shared packages
NODE_ENV=production corepack pnpm --filter @gym-saas/api build
NODE_ENV=production corepack pnpm --filter @gym-saas/worker build
NODE_ENV=production corepack pnpm --filter @gym-saas/admin build
NODE_ENV=production corepack pnpm --filter @gym-saas/member-pwa build
corepack pnpm smoke:phase2        # API must be running; creates one throwaway org
RAZORPAY_WEBHOOK_SECRET=test-secret corepack pnpm smoke:phase3  # API process needs the same secret
META_APP_SECRET=test-secret META_WEBHOOK_VERIFY_TOKEN=verify-token \
  EMAIL_WEBHOOK_SECRET=test-secret corepack pnpm smoke:phase4  # API process needs the same secrets
corepack pnpm smoke:phase5        # API must be running; real Postgres + Redis, throwaway org
corepack pnpm smoke:phase6        # API must be running; capacity race + trainer boundary smoke
RAZORPAY_WEBHOOK_SECRET=test-secret corepack pnpm smoke:phase7  # API + member PWA must be running
RAZORPAY_WEBHOOK_SECRET=test-secret corepack pnpm smoke:phase8  # API + admin app must be running
corepack pnpm smoke:phase9        # final Phase 9 verification run; record results in docs/security/AUDIT_EVIDENCE.md
corepack pnpm audit               # dependency gate; record in docs/security/AUDIT_EVIDENCE.md
corepack pnpm load:test           # load gate; see docs/runbooks/ for diagnostics
```

`smoke:phase4` requires the API to run with `WHATSAPP_PROVIDER_MODE=mock`. It intentionally does not
claim Meta or hosted-email delivery: those gates remain open until sandbox credentials are supplied.
`smoke:phase7` needs the member PWA on `MEMBER_WEB_BASE_URL`, Mailpit on `SMTP_URL`, and a mock
gateway-capable API (`RAZORPAY_WEBHOOK_SECRET` must match the API process); production-compiled
apps are used, but the API process runs with `NODE_ENV=development` so the local-only mock renewal
checkout remains available.

`NODE_ENV=production` is required for the Next.js builds (the dev `.env` sets `development`);
this matches CI. All four app builds and the shared package builds pass, including the final Phase 9
verification run.
