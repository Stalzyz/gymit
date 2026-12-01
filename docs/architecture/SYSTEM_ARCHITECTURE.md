# System Architecture

Status: **Finalized; Phases 0–8 implemented and verified** · Owner: Platform Architecture · Last updated: 2026-11-30

This document defines the runtime topology, module boundaries and dependency rules for the
Gym SaaS platform. It is the reference for every later phase. Where a decision is not yet
settled it is listed in [Open decisions](#12-open-decisions) rather than assumed.

---

## 1. Product shape

One shared SaaS platform, many gym organizations. Not one deployment per gym.

| Dimension | Decision |
| --- | --- |
| Tenancy | Shared PostgreSQL database, shared schema, `organization_id` on every tenant-owned row |
| Isolation | Application enforcement + composite constraints + PostgreSQL RLS (see `MULTI_TENANCY.md`) |
| Backend | NestJS modular monolith, REST `/api/v1` |
| Frontend | Next.js App Router, one codebase, route groups per audience |
| Jobs | Redis + BullMQ, separate worker process |
| Payments | Razorpay platform account for gym payments and SaaS renewals; per-org credentials stay reserved |
| Messaging | Per-organization Meta WhatsApp Cloud API account; per-organization email provider |

Non-goals for v1: database-per-tenant, microservices, native mobile apps, franchise
hierarchy above organization, multi-currency accounting, offline-first attendance writes.

---

## 2. Runtime topology

```
                        ┌──────────────────────────────────────────┐
   Browser / PWA  ─────▶│  Nginx / edge (TLS, rate limit, routing) │
                        └───────────────┬──────────────────────────┘
                                        │
              ┌─────────────────────────┼─────────────────────────┐
              ▼                         ▼                         ▼
      ┌───────────────┐        ┌────────────────┐        ┌────────────────┐
      │ apps/admin    │        │ apps/member-pwa│        │ apps/api       │
      │ Next.js       │        │ Next.js        │        │ NestJS         │
      │ (RSC + BFF)   │        │ (PWA+BFF)      │        │ REST /api/v1   │
      └───────┬───────┘        └───────┬────────┘        └───┬────────┬───┘
              │  HTTPS (session cookie)│                     │        │
              └────────────┬───────────┘                     │        │
                           ▼                                 │        │
                    ┌──────────────┐                         │        │
                    │ apps/api     │◀────────────────────────┘        │
                    └──────┬───────┘                                  │
                           │                                          │
        ┌──────────────────┼───────────────────┬──────────────────────┘
        ▼                  ▼                   ▼
 ┌─────────────┐   ┌──────────────┐   ┌────────────────┐
 │ PostgreSQL  │   │ Redis        │   │ S3-compatible  │
 │ + RLS       │   │ cache/queues │   │ object storage │
 └─────────────┘   └──────┬───────┘   └────────────────┘
                          │
                          ▼
                  ┌───────────────┐        ┌──────────────────────────┐
                  │ apps/worker   │───────▶│ Meta WhatsApp Cloud API  │
                  │ BullMQ        │───────▶│ Resend / SMTP / SES      │
                  │ processors    │───────▶│ Razorpay                 │
                  └───────────────┘        └──────────────────────────┘
```

Rules that follow from this diagram:

- The worker never serves HTTP traffic and never holds a user session. It acts on
  `organizationId` carried in the job payload.
- Inbound webhooks (Meta, Razorpay gym payments, Razorpay platform renewals, email providers)
  terminate at `apps/api`, are verified, persisted, and only then enqueued. Webhook handlers must
  do no business work inline.
- Only `apps/api` and `apps/worker` touch the database. Next.js server components call the
  API; they do not import Prisma. Admin platform screens call the same-origin allowlisted BFF at
  `/api/platform/[...path]`; no platform token is exposed to JavaScript.
- The member PWA's same-origin BFF forwards only allowlisted `/member/...` requests and their
  httpOnly cookies, sets `Cache-Control: no-store`, and never returns a token to JavaScript.
  Its service worker caches only the install shell; member and API responses stay uncached.

---

## 3. Application boundaries

| App | Audience | Route group | Auth | Notes |
| --- | --- | --- | --- | --- |
| `apps/admin` | Gym owner, manager, reception, sales, accountant, trainer | `/(dashboard)` | Session cookie, org membership | One Next.js app, navigation and permissions differ by role |
| `apps/member-pwa` | Gym members | `/`, `/invite`, `/offline` | Distinct member httpOnly session | Installable manifest + shell-only offline cache; same-origin BFF; invitation password setup and email OTP login |
| `apps/api` | All clients | — | Cookie or bearer | Single authorization choke point |
| `apps/worker` | None | — | Internal only | No public port |

Trainer portal is a permission-scoped view inside `apps/admin` in v1. It becomes its own
route group only if the UX diverges enough to justify it.

Super Admin is a route group in `apps/admin` (`/super-admin`) guarded by a permission that
only platform staff hold. Phase 8 adds `/super-admin/login` and `/super-admin/mfa` screens behind
a same-origin allowlisted BFF at `/api/platform/[...path]`; `SUPER_ADMIN` requires TOTP MFA,
`SUPPORT` does not. It must not share a session cookie scope with tenant sessions if that can be
avoided; see `SECURITY.md` §4.3.

### Canonical UI routes and spec aliases

The product spec names role-oriented paths; the implementation keeps one canonical URL per
audience and adds redirects so the documented paths resolve without duplicating authorization.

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

There is deliberately no public role selector. The API resolves global identity, active
organization memberships, outlet grants and permissions from the httpOnly session. A single staff
member with two organizations gets an organization switcher rather than two logins.

### Authentication contract

Primary auth is email + password with mandatory email OTP verification, passwordless email OTP
login and email OTP password recovery. WhatsApp OTP verification/login is optional and limited to
previously verified/linked numbers via the official Meta WhatsApp Cloud API with an approved
`AUTHENTICATION` template; Google sign-in uses authorization code + PKCE. SMS OTP has no channel,
workflow or database field. OTP challenges are Redis records with hashed codes, five-minute
expiry, five attempts, a 60-second resend cooldown, single-use semantics, explicit rate limits and
audit events; they are never persisted in SQL tables.

| Audience | OTP routes (under `/api/v1`) | Google route |
| --- | --- | --- |
| Staff / global users | `/auth/otp/request`, `/auth/otp/resend`, `/auth/otp/verify` | `/auth/google/start` |
| Members | `/member/auth/otp/request`, `/member/auth/otp/resend`, `/member/auth/otp/verify` | `/member/auth/google/start` |
| Super admins | `/super-admin/otp/request`, `/super-admin/otp/resend`, `/super-admin/otp/verify` | — |

All variants share the request/verify shape. OTP routes are anonymous but fail closed behind
`AUTH_PASSWORD_LOGIN_ENABLED` (default `false` in production; CI/test opt in), which gates every
interactive auth flow, not only password login. Refresh, logout and `me` stay available for
session cleanup; WhatsApp and Google fail closed with `PROVIDER_NOT_CONFIGURED` without credentials
or the approved template.

### Frontend data flow

```
Client Component ──▶ typed api-client (packages/api-client)
Server Component ──▶ server-side fetch with forwarded cookie
                     └─▶ apps/api  (no direct DB access)
```

`packages/api-client` is generated from the OpenAPI document plus hand-written wrappers.
No component calls `fetch` directly with a hand-built URL.

---

## 4. Backend module map

```
apps/api/src/
├── platform/            # cross-cutting, no business rules
│   ├── config/          # typed env schema, fail-fast at boot
│   ├── database/        # PrismaService, tenant transaction helper
│   ├── tenant/          # TenantContext, resolver, guards
│   ├── authn/           # sessions, password, email/WhatsApp OTP, Google, MFA
│   ├── authz/           # permission guard, policy evaluation
│   ├── http/            # filters, interceptors, pagination, request id
│   ├── crypto/          # envelope encryption, hashing
│   ├── queue/           # BullMQ registration, job contracts
│   ├── events/          # domain event publisher + outbox
│   ├── storage/         # S3 presigned uploads
│   ├── audit/           # audit log writer
│   └── observability/   # logging, metrics, tracing
├── modules/
│   ├── organizations/   # org, settings, domains, branding
│   ├── outlets/
│   ├── users/           # global identities, invitations
│   ├── rbac/            # roles, permissions, assignments
│   ├── members/
│   ├── memberships/
│   ├── catalogue/
│   ├── attendance/
│   ├── devices/
│   ├── payments/
│   ├── invoices/
│   ├── finance/         # ledger, expenses, reports
│   ├── crm/             # enquiries, leads, tasks
│   ├── staff/
│   ├── fitness/         # trainers, workouts, diets, classes, measurements
│   ├── inventory/
│   ├── whatsapp/
│   ├── email/
│   ├── notifications/
│   ├── automation/
│   ├── campaigns/
│   ├── reports/
│   ├── referrals/
│   ├── saas-billing/    # plans, coupons, subscriptions, invoices, usage, platform ledger
│   └── super-admin/     # platform reads/writes, MFA, audit
└── webhooks/            # meta, razorpay gym + platform renewals, email providers (thin, verified, enqueue)
```

Each module contains `*.controller.ts`, `*.service.ts`, `*.repository.ts`, `dto/`,
`policies/`, `events/`, `*.spec.ts`. Controllers translate HTTP to service calls and do
nothing else.

### Dependency rules (enforced by lint)

1. `platform/*` may not import `modules/*`.
2. A module may import another module's **public port** (`modules/x/x.public.ts`) only,
   never its repository, entity or internal service.
3. Cyclic module imports are forbidden; if two modules need each other, extract the shared
   concept into `platform` or communicate through a domain event.
4. Only `platform/events` publishes; only `automation` and `notifications` subscribe to
   cross-domain events.
5. `whatsapp`, `email`, `notifications` never import `members`, `payments`, `crm`. They
   receive a resolved recipient + template + variables. This is what keeps the automation
   engine generic.
6. `super-admin` may read across tenants, but only through explicitly audited query
   methods, never through the normal tenant-scoped repository.

### Allowed dependency direction

```
automation ──▶ notifications ──▶ whatsapp / email
     │                │
     └──▶ members, payments, crm, attendance   (via public ports / events)
members ──▶ memberships ──▶ catalogue
payments ──▶ invoices ──▶ finance
everything ──▶ platform
```

Phase 6 implements the `fitness` module inside this boundary. It follows the same controller →
service → Prisma transaction pattern as the other modules: all writes use
`withTenantTransaction`, every query is scoped by `ctx.organizationId`, and mutations write an
outbox event plus an audit log in the same transaction. Class booking locks the
`class_schedules` row so concurrent requests cannot exceed capacity (the overflow becomes
`WAITLISTED`), while session creation locks the trainer row and rejects overlapping sessions
with `TRAINER_SESSION_CONFLICT`. Trainer-scoped member reads require an active
`trainer_assignments` row in addition to the normal role permission. The production build,
97-assertion live HTTP smoke, four real Postgres/Redis integration tests and the T21/T22 leak
matrix scenarios verify these boundaries.

Phase 8 implements `saas-billing` and the platform extensions of `super-admin` inside the same
boundary. `SubscriptionGuard` in `platform/tenant` reads subscription status, entitlements and
usage-limit metadata per route; `PAST_DUE` in grace keeps writes enabled and emits
`X-Subscription-Warning`, while after grace only read-only and billing routes marked
`@AllowWhenSubscriptionInactive()` are reachable. Platform writes use `gym_platform` and go through
`AuditService`; among the new billing tables, `gym_app` can read only `subscription_invoices` and
`usage_records`, and has no grant on `platform_ledger_entries` or `platform_webhook_events`.
Renewal webhooks are verified
(HMAC), deduplicated by event id and amount-checked before they write platform accounting, which
shares no rows with gym finance. Gym owner/staff MFA is optional; `SUPER_ADMIN` platform MFA is
mandatory and denials are audited. Phase 8 integration, tenant-isolation and production-readiness
verification are complete.

Phase 9 adds the tenant retail domain: `retail_products`, `inventory_balances` and append-only
`stock_movements` are organisation-scoped with composite foreign keys, fail-closed RLS, server
controlled pricing/tax fields and an audited stock-adjustment ledger. The next delivery increment is
the server-calculated POS order draft/checkout on top of that domain.

---

## 5. Request lifecycle

```
HTTP request
  │ 1. request id, structured log start
  ▼
Nest middleware
  │ 2. rate limit (per IP, per user, per org)
  │ 3. session/bearer authentication
  ▼
TenantResolver
  │ 4. read X-Organization-Id (or subdomain), verify membership
  │ 5. resolve active outlet, verify outlet access
  │ 6. load role → permissions
  │ 7. check subscription status + entitlement for the route
  ▼
PermissionGuard (route metadata: @RequirePermission('members.create'))
  ▼
ValidationPipe (class-validator DTO)
  ▼
Controller → Service → Repository
  │ 8. all queries run inside withTenantTransaction(ctx)
  │ 9. domain events written to outbox in the same transaction
  ▼
Response interceptor (envelope, request id)
  ▼
Exception filter (stable error code, no stack traces)
```

Failure at steps 3–7 returns 401/403 before any business query runs. Step 8 is the only
place that opens a database transaction for a request. Step 7 is the Phase 8 subscription check:
a 14-day trial applies unless the plan/coupon overrides it, failed renewal opens a 7-day grace
window with `X-Subscription-Warning`, and cancellation takes effect at period end. Legacy tenants
without a subscription row keep full access.

---

## 6. Event and automation boundary

Business services never call WhatsApp or email directly. They write a domain event.

```
service ──(same tx)──▶ domain_events (outbox)
                              │
                     relay (worker, 1s poll / LISTEN)
                              ▼
                      BullMQ "domain-events"
                              ▼
                 automation trigger matcher (per org)
                              ▼
              workflow execution graph (versioned, persisted)
                              ▼
          action nodes → notifications → provider adapters
```

Properties this buys us:

- No message is lost if Redis is down: the outbox row is committed with the business change.
- At-least-once delivery is safe because every action carries an idempotency key derived from
  `(executionId, nodeId)`.
- Automation can be rebuilt, replayed or paused without touching business modules.
- A provider outage delays messages, it does not fail member creation or payment capture.

The relay claims an outbox row in one transaction per organization, then resolves a real active
organization user as the automation actor; detached UUID actors are rejected by FK. BullMQ job ids
are sha256 hashes of composite keys (`:` is forbidden in a custom id). Delayed steps are persisted
as `WAITING` rows with a `dueAt` and are rescheduled from the database on worker boot, so a restart
does not lose a pending step. A step reaches DLQ after six attempts (fixed 1/5/30/120/360 minute
backoff); retry starts a fresh attempt for the same persisted step. A workflow cannot re-trigger
itself: publishing an execution blocks further executions for `(workflow, entity)` after ten in ten
minutes, and messaging/webhook actions are additionally limited per organization.

Event envelope (stable contract, versioned):

```json
{
  "id": "evt_01J...",
  "type": "membership.expiring",
  "version": 1,
  "occurredAt": "2026-11-29T10:15:00.000Z",
  "organizationId": "…",
  "outletId": "…",
  "entity": { "type": "member_membership", "id": "…" },
  "payload": { "daysUntilExpiry": 7 },
  "idempotencyKey": "membership.expiring:…:7d:2026-11-29"
}
```

The relay claims outbox rows with `FOR UPDATE SKIP LOCKED` so multiple workers do not
double-publish.

---

## 7. Infrastructure and environments

| Concern | Local | Staging | Production |
| --- | --- | --- | --- |
| Postgres | Docker, one instance, two roles | Managed, PITR on | Managed, PITR, read replica later |
| Redis | Docker | Managed | Managed, persistence on |
| Object storage | S3Mock (dev/test) | S3 bucket | S3 bucket, per-org prefix |
| Email capture | Mailpit | Real provider sandbox | Real provider |
| Secrets | `.env.local` (gitignored) | platform secret store | platform secret store + KMS |
| Deploy | docker compose | container platform | container platform behind Nginx |

Migrations run as the schema owner (`gym`), the app connects as `gym_app` (no `BYPASSRLS`), and
audited SaaS platform reads/writes use `gym_platform`. See `MULTI_TENANCY.md` §5 for the exact roles
and grants, including the absence of `gym_app` grants on `platform_ledger_entries` and
`platform_webhook_events`.

Observability baseline: structured JSON logs with `requestId`, `organizationId`, `userId`
(never tokens or PII payloads), RED metrics per route, queue depth and failure-rate alerts,
slow-query log at 200 ms, error tracking with release tagging.

---

## 8. Caching rules

| Data | Cache | Key | Invalidation |
| --- | --- | --- | --- |
| Permission set per (user, org) | Redis, 60 s | `org:{orgId}:perm:{userId}` | On role/assignment change, bump `org:{orgId}:perm:version` |
| Org settings/branding | Redis, 5 min | `org:{orgId}:settings` | On settings write |
| Dashboard aggregates | Redis, 60 s | `org:{orgId}:dash:{outletId}:{date}` | TTL only |
| Session | Redis | `sess:{sessionId}` | Logout / revocation |
| OTP challenge / attempts / resend / rate marker | Redis | `otp:challenge:{hash}`, `otp:recipient:{purpose}:{channel}:{hash}`, `otp:resend:{hash}`, `otp:rate:{hash}:{ip}` | Five-minute TTL, single use, consumed on verify or invalidated on resend |

Every key is namespaced by `organizationId` — a cache key without the tenant is a bug, not a
style choice. No cache of member PII or financial records beyond request-scoped memory.

---

## 9. Failure and degradation policy

| Dependency down | Behaviour |
| --- | --- |
| Redis | API keeps serving reads/writes; event relay and queues stall; `GET /health` reports `degraded` |
| Postgres | 503, no partial writes |
| WhatsApp / email provider | Messages queued with backoff, surface "delayed" status to staff |
| Razorpay | Checkout unavailable, existing invoices unaffected; webhook replay safe; local dev uses a mock checkout when credentials are absent, while platform renewal webhooks stay HMAC-verified and event-id deduped |
| WhatsApp / Google auth provider | Optional flows fail closed with `503 PROVIDER_NOT_CONFIGURED` when Cloud API credentials/template or OAuth credentials are absent; email OTP and email/password remain the primary paths; refresh/logout/me stay available |
| Object storage | Uploads fail fast; reads served from CDN if configured |

Queue policy: exponential backoff (1 m, 5 m, 30 m, 2 h, 6 h), max 6 attempts, then DLQ with
an operator-visible record and an alert. Automation executions have a hard timeout (30 s per
node, 10 min per execution) and are cancellable.

---

## 10. Architecture decision log

| # | Decision | Rationale | Reversible? |
| --- | --- | --- | --- |
| A1 | Modular monolith, not microservices | One team, shared transactions for money, low operational cost | Yes, module seams are the extraction points |
| A2 | Shared DB + RLS, not DB per tenant | Migration cost and cross-tenant analytics; RLS gives a hard backstop | Hard |
| A3 | Outbox for domain events | Prevents lost messages without 2PC | Yes |
| A4 | One Next.js app for admin/staff/trainer/super-admin | Shared design system, faster delivery; route groups keep boundaries | Yes |
| A5 | Separate app for member PWA | Different caching, manifest and threat model | Yes |
| A6 | Money as `numeric(14,2)` + Prisma Decimal | No float drift in ledgers | No |
| A7 | Per-org invoice numbering via locked counter row | Gapless, legally expected in India | Yes |
| A8 | Credentials encrypted with envelope encryption (KMS data key + per-record DEK) | Rotation without mass re-encryption of provider secrets | Yes |
| A9 | Separate platform accounting ledger and role (`gym_platform`) | Gym finance and SaaS billing must never share rows or grants; platform actions stay auditable | Hard |

---

## 11. Risks

| Risk | Impact | Mitigation |
| --- | --- | --- |
| A single missed `organization_id` filter leaks data | Severe, existential | RLS + composite FKs + automated cross-tenant test suite in CI |
| Prisma connection pooling + RLS `SET LOCAL` misuse | Severe | Single tenant-transaction helper, lint rule banning raw `prisma.*` in services, pool-reuse test |
| Meta Embedded Signup requires Tech Provider status | Blocks Phase 4 onboarding | Apply early; ship manual token connection as fallback |
| Gapless invoice numbering under concurrency | Compliance | Counter row locked in the same transaction; load test |
| WhatsApp template policy changes | Messaging breaks | Templates synced from Meta, no hardcoded names, per-org category mapping |
| Auth treated as SMS-style phone verification | Wrong channel, no delivery evidence | No SMS channel or field; email OTP primary, WhatsApp OTP only for previously verified/linked numbers with an approved `AUTHENTICATION` template |
| Automation runaway loops (workflow triggers itself) | Cost, spam | Per-org send rate limits, loop detection on `(workflow, entity)` within window |
| Financial immutability violated by "edit payment" requests | Audit failure | Corrections only via refund/credit-note/adjustment entries |

---

## 12. Open decisions

Phases 0–8 decisions are recorded as implemented and verified. Phase 9 deployment/security
decisions are recorded in `SECURITY.md` §9; optional items such as batch endpoints and read replicas
remain deferred until a measured need exists. Do not guess.

| # | Question | Options | Recommended / implemented | Blocks |
| --- | --- | --- | --- | --- |
| O1 | Session strategy for admin | httpOnly cookie vs bearer JWT | **Implemented in Phase 1**: cookie + rotating refresh, API on same registrable domain | Resolved |
| O2 | Member PWA login | Email/password vs OTP | **Resolved**: staff-issued email invite + password, passwordless email OTP login and optional WhatsApp OTP limited to previously verified/linked numbers; SMS OTP and magic links are removed | Resolved |
| O3 | Razorpay ownership | Platform account vs per-org accounts | **Implemented in Phase 3**: platform env credentials and webhook secret; resolve org from stored order/receipt; reserve `payment_gateway_accounts` schema only, no per-org credentials in use | Resolved |
| O4 | GST/invoice specifics | Inclusive vs exclusive tax, HSN/SAC, state-wise CGST/SGST/IGST | **Implemented in Phase 3**: exclusive prices; CGST+SGST intra-state, IGST inter-state from org vs customer state; item HSN/SAC; `taxRate` stored as a percent like `18.0000` | Resolved |
| O11 | WhatsApp onboarding | Embedded Signup OAuth vs manual token | **Manual token first (Phase 4)**: per-org WABA/phone-number/token with envelope encryption; Embedded Signup reserved | Resolved in Phase 4 |
| O12 | Email provider | Resend vs SMTP vs SES | **SMTP first (Phase 4)**: adapter interface with real SMTP; `RESEND`/`SES` schema-reserved | Resolved in Phase 4 |
| O13 | Sandbox delivery gate | Real sandbox vs mock for Phase 4 gate | **Gate stays open**: mock gateway + local Mailpit prove code paths; real Meta/hosted sandbox delivery pending credentials | Open — needs credentials |
| O14 | Messaging consent policy | Opt-in for all vs purpose-based | **Purpose-based (Phase 4)**: `MARKETING` needs `OPT_IN`; `UTILITY`/`AUTHENTICATION` do not; suppression blocks all; 24 h window rejects session messages, never auto-converts | Resolved in Phase 4 |
| O5 | Role model granularity | Role per org vs role per outlet | **Implemented in Phase 1**: role per org + outlet scope on assignment | Resolved |
| O6 | Freeze policy | Calendar-day extension vs fixed end date | **Implemented in Phase 2**: unfreeze extends expiry by the frozen days | Resolved |
| O7 | Biometric providers | Which vendor(s) first | **Implemented in Phase 2**: adapter interface + mock provider only; no vendor integration | Resolved for Phase 2 |
| O8 | Data retention | How long after org churn | **Implemented in Phase 8**: 90-day soft retention, then platform-audited export + purge | Resolved in Phase 8 |
| O9 | Currency | INR only vs multi | **Implemented in Phase 1**: INR only, `currency` column reserved | Resolved |
| O10 | Super Admin identity | Separate user table vs flag on users | **Implemented in Phase 1**: `platform_users` table | Resolved |
| O15 | Per-org custom domains | Custom domain vs slug subdomain | **Deferred in Phase 8**: slug-based subdomains only | Deferred |
| O16 | Authentication channels | Email-only vs phone/SMS vs multi-provider | **Resolved**: email + password, mandatory email OTP verification, passwordless email OTP login and email OTP recovery; optional WhatsApp OTP for linked numbers and Google sign-in; no SMS | Resolved |
| O17 | Auth fail-closed scope | Password routes only vs all interactive auth | **Resolved**: `AUTH_PASSWORD_LOGIN_ENABLED` gates password, OTP and Google flows for staff/member/platform; refresh/logout/me stay available | Resolved |

---

## 13. Related documents

- `MULTI_TENANCY.md` — isolation layers, RLS, leak test matrix
- `SECURITY.md` — threat model, authn/authz, secrets, compliance
- `../database/ENTITY_RELATIONSHIPS.md` — schema and constraints
- `../api/API_CONVENTIONS.md` — REST contract
- `../development/IMPLEMENTATION_ROADMAP.md` — phases, gates, checklist
