# API Conventions

Status: **Finalized; Phases 0–8 implemented and verified** · Last updated: 2026-11-30

Applies to every REST endpoint on `apps/api`. The OpenAPI document generated from NestJS
decorators is the machine-readable companion; this document explains the rules behind it.

---

## 1. Basics

- Base URL: `https://gymit.grekam.in/api/v1` (staff/admin origin; the member origin proxies
  `/api/member/`)
- Transport: HTTPS only, JSON (`application/json; charset=utf-8`)
- Resource names: plural kebab-case (`/membership-plans`, `/lead-sources`, `/whatsapp/campaigns`)
- Sub-resource depth ≤ 2: `/members/:id/memberships`, not `/members/:id/memberships/:mid/items`
- Methods: `GET` read, `POST` create/action, `PATCH` partial update, `DELETE` deactivate.
  `PUT` is reserved for full replacement and is not used in v1.
- Action endpoints use verbs after a colon-free path segment: `POST /memberships/:id/freeze`,
  `POST /payments/:id/refund`. Actions are always POST.
- Versioning: URL prefix `/api/v1`. Breaking changes require `/api/v2`; additive fields do not.
- Unversioned operational route: `GET /health` (excluded from the global prefix). It returns the
  standard envelope with `status` (`ok`/`degraded`), `version`, `uptimeSeconds` and probes for
  PostgreSQL and Redis. A failed probe returns HTTP 503 with `status: "degraded"`; no tenant data
  or secrets are exposed. Load balancers and uptime monitors use this route.
- Dates: ISO 8601 UTC (`2026-11-29T10:15:00.000Z`) for timestamps; `YYYY-MM-DD` for dates.
  Display timezone comes from org settings, never from the client clock.
- Money: JSON strings, not floats — `"amount": "1499.00"`. IDs are strings (UUID).
- Booleans are real booleans; null means "not set", never `""` or `"null"`.

---

## 2. Authentication and tenant headers

```
Cookie: session=<opaque-id>                      # admin/staff/trainer and member (distinct session types)
Authorization: Bearer <access-token>              # acceptable for server-to-server only
X-Organization-Id: 7f1e…                         # required when user has multiple orgs
X-Outlet-Id: 3c2a…                               # optional; active outlet
Idempotency-Key: 4f9b…                           # required for payment writes; recommended otherwise

Response: X-Subscription-Warning: grace          # PAST_DUE within the grace window
```

Rules:

- `X-Organization-Id` is a **selection**, not an authorization grant. Membership is always
  verified server-side (`SECURITY.md` §3).
- A body/query `organizationId` is rejected with `400 ORGANIZATION_ID_NOT_ALLOWED`; the selected
  tenant comes only from the session plus validated headers. Read filters may use `outletId`,
  `status`, dates, etc.
- `X-Outlet-Id` validates outlet access and sets the active outlet; it is not itself a read filter.
  Management lists use the explicit `?outletId=<uuid>` filter when narrowing results.
- Member PWA endpoints (`/member/*`) ignore all tenant/outlet headers and derive identity from
  the session.
- Webhook endpoints do not use user auth; they use provider signature verification.
- A `PAST_DUE` subscription inside its grace window keeps writes enabled and returns
  `X-Subscription-Warning`. After grace, `CANCELLED`/`SUSPENDED`/`PAST_DUE` allow only read-only
  and billing routes marked with `@AllowWhenSubscriptionInactive()`; entitlement and usage-limit
  metadata is enforced per route. A tenant with no subscription row keeps full access.
- Gym owner/staff MFA is optional (`/auth/mfa/*`); platform `SUPER_ADMIN` calls require MFA and
  return `MFA_REQUIRED` when the second factor is missing. `SUPPORT` is not MFA-gated.
- `AUTH_PASSWORD_LOGIN_ENABLED` (default `false` in production; CI/test opt in) gates **all**
  interactive auth flows — password login/registration/recovery, email OTP request/resend/verify
  and Google start — for staff, members and super admins, not just password login. OTP routes are
  anonymous but fail closed behind the same flag and apply explicit rate limits. `refresh`,
  `logout`, `logout-all`, `me` and MFA management remain available so sessions can be cleaned up.

---

## 3. Response envelope

Success:

```json
{
  "data": { "id": "…", "name": "Avenue Gym" },
  "meta": { "requestId": "req_01J…" }
}
```

List:

```json
{
  "data": [ /* items */ ],
  "meta": {
    "page": 1,
    "limit": 20,
    "total": 137,
    "totalPages": 7,
    "requestId": "req_01J…"
  }
}
```

Mutation returning an entity follows the same single-item envelope. Commands with no
resource to return use `{"data": {"success": true}, "meta": {...}}`.

Files (PDF/CSV) are the only non-enveloped responses.

### Pagination

- `page` (1-based, default 1), `limit` (default 20, max 100).
- `sort=createdAt:desc` or repeated `sort=name:asc&sort=createdAt:desc`.
- `search` is a plain string; the server defines which fields are searchable per resource.
- Filters are explicit query keys (`status=ACTIVE`, `outletId=<uuid>`, `from=`, `to=`).
  No generic `filter[field]` syntax in v1.
- Large exports use a separate async export endpoint returning a job id; the file is
  downloaded from a short-lived signed URL.

---

## 4. Errors

```json
{
  "error": {
    "code": "MEMBERSHIP_EXPIRED",
    "message": "The member's membership has expired.",
    "details": { "memberId": "…", "expiryDate": "2026-11-01" },
    "requestId": "req_01J…"
  }
}
```

- `code` is a stable UPPER_SNAKE_CASE string. Clients branch on `code`, never on `message`.
- `message` is human-readable, safe to show, and never contains SQL, stack traces, secrets
  or another tenant's data.
- `details` is optional and only contains values the caller is allowed to see.
- Never return 404 for an entity that exists in another tenant (return 404 as if absent).

| Status | Meaning | Example codes |
| --- | --- | --- |
| 400 | Malformed/invalid input | `VALIDATION_ERROR`, `INVALID_DATE_RANGE`, `OTP_INVALID`, `OTP_EXPIRED`, `OTP_ALREADY_USED`, `OTP_RESEND_COOLDOWN`, `OTP_TOO_MANY_ATTEMPTS` |
| 401 | Not authenticated or session expired | `UNAUTHENTICATED`, `SESSION_EXPIRED`, `INVALID_CREDENTIALS` |
| 403 | Authenticated but not allowed | `TENANT_ACCESS_DENIED`, `OUTLET_ACCESS_DENIED`, `PERMISSION_DENIED`, `SUBSCRIPTION_INACTIVE`, `MFA_REQUIRED`, `PASSWORD_LOGIN_DISABLED` |
| 404 | Not found in this tenant | `MEMBER_NOT_FOUND`, `INVOICE_NOT_FOUND` |
| 409 | Conflict with current state | `MEMBER_CODE_EXISTS`, `DUPLICATE_CHECKIN`, `MEMBERSHIP_STATE_INVALID`, `IDEMPOTENCY_CONFLICT` |
| 422 | Business rule failed | `INSUFFICIENT_PAYMENT`, `CLASS_FULL`, `TEMPLATE_NOT_APPROVED` |
| 429 | Rate limited | `RATE_LIMITED` |
| 500 | Unexpected | `INTERNAL_ERROR` (no details that aid an attacker) |
| 503 | Dependency unavailable / provider not configured | `SERVICE_UNAVAILABLE`, `PROVIDER_NOT_CONFIGURED`, `WHATSAPP_AUTH_PROVIDER_ERROR` |

A central exception filter maps domain errors to these codes. Controllers do not build error
responses by hand.

---

## 5. Idempotency and concurrency

- `POST /payments`, checkout creation, refunds, webhook handlers and automation actions
  require `Idempotency-Key`. Store `(organizationId, scope, key)` with the first response;
  replay returns the stored response instead of repeating the effect.
- A new request with the same key and a different body returns `409 IDEMPOTENCY_CONFLICT`.
- `PATCH` updates accept `If-Match: "<version>"` using an integer `version` column on
  mutable entities. Mismatch → `409 CONFLICT`. Applies to membership plans, roles, workflows,
  templates and settings.
- Deletes are idempotent: deleting an already-deleted resource returns 204.

---

## 6. Validation

- DTOs at the HTTP edge use `class-validator` + `class-transformer` with global
  `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`.
- Shared Zod schemas in `packages/validation` are used by the worker, webhook handlers and
  frontend forms. One schema per domain event and per job payload.
- Unknown fields are rejected, not ignored (except `organizationId`, which is rejected
  explicitly with a clear error).
- File uploads are validated by MIME **and** magic bytes, ≤10 MB, with randomized keys.
- All list dates use `from`/`to` UTC with `to` exclusive; a range > 366 days requires the
  export endpoint.

---

## 7. Endpoint map (v1)

Paths below are relative to `/api/v1`. This is the contract for Phase 1–8; the full
per-module detail is in the architecture brief.

### Auth and tenancy

```
POST   /auth/register                 POST /auth/login              POST /auth/logout
POST   /auth/logout-all               POST /auth/refresh            POST /auth/forgot-password
POST   /auth/reset-password           GET  /auth/me                 POST /auth/switch-organization
POST   /auth/otp/request               POST /auth/otp/resend        POST /auth/otp/verify
POST   /auth/google/start
POST   /auth/mfa/setup                 POST /auth/mfa/enable
POST   /auth/mfa/disable               # login accepts code / recoveryCode
GET    /organizations                 POST /organizations
GET    /organizations/:id             PATCH /organizations/:id
POST   /invitations                   POST /invitations/accept
GET    /outlets[?outletId=]           POST /outlets
GET    /outlets/:id                   PATCH /outlets/:id
GET    /roles                         POST /roles                   PATCH /roles/:id
GET    /permissions
```

`AUTH_PASSWORD_LOGIN_ENABLED` (default `false` in production; CI/test opt in) gates **all**
interactive auth flows, not just password login: password login/registration/recovery, the
anonymous OTP request/resend/verify routes and Google start for staff, members and super admins.
Blocked calls return `403 PASSWORD_LOGIN_DISABLED`. OTP routes are anonymous but fail closed behind
the same flag and enforce explicit per-recipient/IP rate limits plus a 60-second resend cooldown.
WhatsApp OTP and Google start fail closed with `503 PROVIDER_NOT_CONFIGURED` when platform
credentials or an approved `AUTHENTICATION` template are absent. Refresh, account details (`me`),
MFA management and all sign-out routes remain available so existing sessions can be cleaned up.
These are API paths; the UI route aliases are documented in
`docs/architecture/SYSTEM_ARCHITECTURE.md`.

Staff, member and platform OTP variants share one request/verify shape:
`POST .../otp/request` accepts
`{ audience: 'STAFF'|'MEMBER'|'PLATFORM', channel: 'EMAIL'|'WHATSAPP',
purpose: 'EMAIL_VERIFICATION'|'PASSWORDLESS_LOGIN'|'PASSWORD_RECOVERY'|'WHATSAPP_VERIFICATION'|'WHATSAPP_LOGIN',
email?, whatsappNumber? }` and returns `{ challengeId, maskedDestination, expiresAt, resendAt }`.
`POST .../otp/resend` accepts `{ challengeId }`; `POST .../otp/verify` accepts
`{ challengeId, code, mfaCode? }` (six-digit `code`; platform login also requires the existing
TOTP/recovery second factor). Verification returns `{ verified: true }`, a recovery
`{ accepted: true, resetToken }` or an issued session, depending on purpose. The plain code is
never returned or stored — codes are hashed in Redis, expire after five minutes, allow five
attempts and are single-use. Email is the primary recovery channel; WhatsApp is limited to
previously verified/linked numbers.

### Members and operations

```
GET/POST /members[?search=&status=&outletId=&page=&limit=]
GET/PATCH/DELETE /members/:id
GET  /members/:id/history             GET/PATCH /members/:id/profile
GET/POST /members/:id/notes           GET/POST /members/:id/tags
POST /members/tags                    GET/POST /members/:id/documents

GET/POST /membership-plans            GET /membership-plans/catalogue
GET/PATCH /membership-plans/:id       GET/POST /membership-plans/:id/versions

GET/POST /members/:id/memberships     GET /memberships[?memberId=&status=]
GET  /memberships/expiring[?days=]    GET /memberships/:id
POST /memberships/:id/activate        POST /memberships/:id/renew
POST /memberships/:id/freeze          POST /memberships/:id/unfreeze
POST /memberships/:id/cancel
// A membership detail response includes its `freezes` and `history` arrays.

GET  /attendance[?memberId=&outletId=&from=&to=&page=&limit=]
GET  /attendance/today                GET  /attendance/inside       GET /attendance/history
GET  /attendance/report[?from=&to=]   POST /attendance/check-in     POST /attendance/check-out
POST /attendance/qr/token             POST /attendance/qr/verify    POST /attendance/qr/check-in
GET/POST /attendance/devices          POST /attendance/devices/:id/test
POST /attendance/devices/:id/events   GET/PUT/PATCH /attendance/settings[?outletId=]
```

Phase 2 notes: a repeated `POST /attendance/devices/:id/events` with the same `eventId` returns
`200` with the stored result and `duplicate: true`; a replayed QR token returns
`409 QR_TOKEN_REPLAY`. Membership creation starts at `PENDING_PAYMENT`; the explicit
`activate` endpoint is the only transition into `ACTIVE` because no payment verification is
invented in this phase. Phase 3 adds idempotent payment writes: `POST /payments` and refunds require
an `Idempotency-Key`, manual verify and webhook capture share a scope, and signed
`POST /webhooks/razorpay` returns `{ data: { duplicate } }` with one state change for 5× replay.
Invoices are created as `DRAFT`, items are frozen on `ISSUE`, and GST is exclusive.

### CRM, finance, staff

```
GET/POST /enquiries                   GET/PATCH /enquiries/:id
POST /enquiries/:id/assign            POST /enquiries/:id/follow-ups
POST /enquiries/:id/activities        POST /enquiries/:id/convert
GET /crm/pipeline                     GET /crm/tasks
GET/POST /payments                    GET /payments/:id             POST /payments/:id/refund
GET/POST /invoices                    GET /invoices/:id/pdf
GET /finance/overview                 GET /finance/ledger
GET/POST /expenses                    PATCH /expenses/:id           GET /finance/reports
GET/POST /staff                       PATCH /staff/:id
POST /staff/:id/invite                PATCH /staff/:id/permissions
```

### Retail inventory and stock foundations

```
GET /inventory/products[?outletId=&status=&search=]
GET /inventory/products/:id
POST /inventory/products
PATCH /inventory/products/:id
DELETE /inventory/products/:id
POST /inventory/products/:id/stock-adjustments
GET /inventory/balances[?outletId=]
GET /inventory/movements[?outletId=&productId=&from=&to=]
```

Products are tenant-owned and unique per organization by normalized SKU. Prices, tax rates and
low-stock thresholds are server-controlled decimal values; balances are outlet-owned; movements are
append-only and record the resulting balance. Stock adjustments are permission-gated with
`inventory.manage`, and all reads use the tenant session context.

### Communication and automation

```
GET/POST/DELETE /integrations/whatsapp[/connect|/test|/disconnect]
GET /whatsapp/templates               POST /whatsapp/templates/sync
GET/POST /whatsapp/campaigns          POST /whatsapp/campaigns/:id/schedule
POST /whatsapp/campaigns/:id/cancel
GET /whatsapp/conversations           GET/POST /whatsapp/conversations/:id/messages
GET/POST /integrations/email[/connect|/test]
GET/POST /email/templates             PATCH /email/templates/:id
GET/POST /email/campaigns             POST /email/campaigns/:id/schedule
POST /email/campaigns/:id/send        GET /email/events
GET/POST /automation/workflows        GET/PATCH /automation/workflows/:id
POST /automation/workflows/:id/validate|/test|/publish|/pause|/duplicate
GET /automation/workflows/:id/schedules POST /automation/workflows/:id/schedules
PATCH/DELETE /automation/schedules/:id
POST /automation/workflows/:id/webhook-secret
GET /automation/executions            GET /automation/executions/:id
POST /automation/executions/:id/cancel|/retry
POST /automation/events               GET /automation/triggers|/actions|/templates
```

Automation writes require `Idempotency-Key`; `PATCH /automation/workflows/:id` additionally requires
`If-Match` with the current version. All reads and writes are org-scoped by the session tenant, and
every route checks `automation.view` or `automation.manage`. `POST /automation/workflows/:id/validate`
returns `200` with `{ valid, code?, issues }` and does not write; it can be called with a draft id.

### Fitness operations

```
GET/POST /fitness/trainers                 GET/PATCH /fitness/trainers/:id
GET/POST /fitness/trainers/:id/availability  DELETE /fitness/availability/:id
GET/POST /fitness/trainers/:id/assignments   DELETE /fitness/assignments/:id
GET/POST /fitness/sessions                 POST /fitness/sessions/:id/cancel|/complete
GET/POST /fitness/exercises
GET/POST /fitness/workout-plans           GET /fitness/workout-plans/:id
PUT /fitness/workout-plans/:id/items      POST /fitness/workout-plans/:id/assign
GET/POST /fitness/diet-plans              GET /fitness/diet-plans/:id
PUT /fitness/diet-plans/:id/meals         POST /fitness/diet-plans/:id/assign
GET /fitness/members/:id                 GET/POST /fitness/members/:id/measurements
GET /fitness/members/:id/plans
GET/POST /fitness/classes                 GET /fitness/classes/:id
GET/POST /fitness/classes/:id/bookings    GET /fitness/classes/:id/waitlist
DELETE /fitness/bookings/:id
```

Trainer routes use `trainers.view`/`trainers.manage`, classes use `classes.view`/`classes.manage`,
and the remaining fitness routes use `fitness.view`/`fitness.manage`. `POST /fitness/sessions`
requires `trainerId`; session creation and class booking require `Idempotency-Key`. Trainer callers
can read only members with an active assignment; otherwise the API returns `403 MEMBER_NOT_ASSIGNED`.
A class booking at capacity returns `201` with `status: "WAITLISTED"`; cancellation promotes the
oldest waiting member. Overlapping trainer sessions return `409 TRAINER_SESSION_CONFLICT`. The public
class schedule endpoint is deferred in v1, so all fitness reads require authentication.

### Member PWA and platform

```
POST /member-invitations             POST /member-invitations/accept
POST /member/auth/login|/refresh|/logout   GET /member/auth/me
POST /member/auth/otp/request|/resend|/verify   POST /member/auth/google/start
GET/PATCH /member/profile            GET /member/card                 POST /member/qr
GET /member/membership               GET /member/attendance           GET /member/payments
GET /member/invoices                 POST /member/renewal/checkout
GET /member/workouts|/diet|/progress|/classes|/notifications
POST /member/classes/:id/book
GET/POST /member/devices             DELETE /member/devices/:id
GET/POST /member/support             GET/POST /member/referrals
POST /super-admin/login               POST /super-admin/logout         POST /super-admin/mfa/setup
POST /super-admin/otp/request|/resend|/verify
POST /super-admin/mfa/enable          GET  /super-admin/organizations  GET /super-admin/audit-logs
PATCH /super-admin/organizations/:id/suspend
POST /super-admin/organizations/:id/reactivate|/soft-delete|/restore|/purge
GET  /super-admin/organizations/:id/usage|/export
GET/POST /super-admin/plans           PATCH /super-admin/plans/:id
GET/POST /super-admin/coupons
GET/POST /super-admin/subscriptions   GET /super-admin/subscriptions/:id
POST /super-admin/subscriptions/:id/cancel|/resume|/checkout
GET  /super-admin/invoices            GET /super-admin/invoices/:id
GET  /super-admin/revenue             GET/POST /super-admin/usage
GET  /billing/invoices                GET /billing/usage
```

Member routes are authenticated only by the distinct `gym_member_access`/`gym_member_refresh`
httpOnly cookies; `MemberGuard` is the sole identity source and ignores `memberId`,
`organizationId` and outlet headers supplied by the client. Staff tokens get `401
MEMBER_AUTH_REQUIRED`, member tokens cannot reach staff routes, and mutating requests are
CSRF-checked against the configured staff/member/API origins. Creation of the first credential is
an authenticated staff action with `members.update`; `POST /member-invitations/accept` is anonymous
but single-use and sends its token only by email. The browser talks exclusively to the PWA's
same-origin `/api/member/...` BFF, which forwards cookies, sets `Cache-Control: no-store` and
allowlists only member paths. Member QR tokens expire in `MEMBER_QR_TTL_SECONDS` (default 60 s);
replay returns `409 QR_TOKEN_REPLAY` and expiry returns `401 QR_TOKEN_EXPIRED`.

Phase 8 notes: all protected `/super-admin/*` routes require platform permissions and, for
`SUPER_ADMIN`, MFA; `SUPPORT` is not MFA-gated. `PlatformGuard` is the enforcement point, and
login-time MFA challenge is separate from the enrollment screen. `/super-admin/login` and
`/super-admin/mfa/{setup,enable}` are anonymous or session-scoped as marked; `/super-admin/logout`
is MFA-exempt so a Super Admin without MFA can still end a session. Admin screens call a
same-origin allowlisted BFF at `/api/platform/[...path]` rather than a hand-built cross-origin URL. Billing defaults are a
14-day trial unless plan/coupon overrides it, a 7-day grace after failed renewal, and cancellation
at period end; `TRIALING`/`ACTIVE` have full access, `PAST_DUE` in grace emits
`X-Subscription-Warning`, and after grace only read-only and billing routes are reachable.
Tenant billing reads are restricted to `/billing/invoices` and `/billing/usage`. Platform org
lifecycle actions (reactivate/soft-delete/restore/export/purge) require a `reason` and use a
90-day retention window; custom domains remain deferred in favour of slug-based subdomains.

### Webhooks (no user auth, signature-verified)

```
GET/POST /webhooks/meta               POST /webhooks/razorpay
POST /webhooks/razorpay/platform      # SaaS renewal webhook; see §8
POST /webhooks/email/:provider        POST /webhooks/devices/:provider
```

---

## 8. Webhook contract

- Respond `200`/`204` quickly (≤2 s) after verification and persistence. Heavy work goes to
  BullMQ. Invalid signature → `401` with no body detail.
- Duplicate event → `200` with `{"data":{"duplicate":true}}`; never reprocess.
- Tenant is resolved from provider identifiers, never from payload-supplied org ids.
- Webhook requests are logged with provider, event id, tenant id, signature result and
  processing outcome — but never raw payloads containing secrets.
- `POST /webhooks/razorpay/platform` verifies the platform HMAC signature, deduplicates by event id
  in `platform_webhook_events`, and verifies the amount before posting a subscription invoice or
  platform ledger entry. It never resolves the tenant from payload notes. Platform accounting is
  isolated from gym finance and written only through `gym_platform`.

---

## 9. Documentation and generated clients

- NestJS Swagger decorators expose `GET /api/docs-json` at runtime.
- `packages/api-client` is a typed wrapper maintained against that document (cookie credentials,
  tenant headers, typed error codes). Phase 8 adds `api.platform.*` and `api.platform.billing.*`
  for platform administration, `api.billing.*` for tenant billing reads and `auth.mfa` for gym
  owner/staff MFA.
- `packages/types` holds shared domain enums and DTO shapes; `packages/validation` holds Zod
  schemas. Domain types are declared once and imported everywhere.
- Every endpoint has a short description, permission key, example request/response and error
  codes in its decorator metadata.

---

## 10. Deprecation policy

- Additive change: no version bump.
- Breaking change: new `/api/v2` route; `/api/v1` kept for 6 months with `Deprecation` and
  `Sunset` headers.
- Removal requires a migration note in `docs/api/` and a failing client test in CI to confirm
  consumers moved.

---

## 11. Open API decisions

| # | Question | Recommended | Blocks |
| --- | --- | --- | --- |
| A1 | Cursor pagination for large lists | **Approved for Phase 3**: keep page/limit; cursor may be added for `/attendance` and `/payments` in Phase 9 | Resolved for Phase 3 |
| A2 | `organizationId` in body rejection vs ignore | **Implemented in Phase 1**: reject with `ORGANIZATION_ID_NOT_ALLOWED` | Resolved |
| A3 | Batch endpoints | Defer until measured need | Phase 9 |
| A4 | GraphQL | Not planned | — |
| A5 | Public class schedule endpoint | **Deferred in Phase 6**: all fitness reads require authentication | Resolved in Phase 6 |
| A6 | WhatsApp onboarding in Phase 4 | Manual token; Embedded Signup OAuth reserved with a schema placeholder | Resolved in Phase 4 |
| A7 | Email send path in Phase 4 | SMTP against local Mailpit; Resend/SES adapters reserved | Resolved in Phase 4 |
| A8 | Messaging idempotency | Org-scoped `Idempotency-Key` on unified send and campaign sends; webhook event keys claimed in one tenant transaction | Resolved in Phase 4 |
| A9 | Super Admin browser transport | Same-origin allowlisted BFF at `/api/platform/[...path]` for `/super-admin*` screens; no token to JavaScript | Resolved in Phase 8 |
| A10 | Subscription warning channel | `X-Subscription-Warning` response header during `PAST_DUE` grace; no write lockout until grace ends | Resolved in Phase 8 |
| A11 | Authentication channels | Email + password with mandatory email OTP verification, passwordless email OTP login and email OTP recovery; optional WhatsApp OTP only for previously verified/linked numbers and optional Google sign-in; no SMS OTP channel or field | Resolved for the current auth contract |
| A12 | Auth fail-closed gate | `AUTH_PASSWORD_LOGIN_ENABLED=false` by default in production (CI/test opt in) gates all interactive auth flows, not only password login; refresh/logout/me remain available | Resolved for the current auth contract |
