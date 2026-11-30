# Security Architecture

Status: **Finalized; Phases 0–8 implemented and verified; Phase 9 implemented and locally verified (deployment-time gates pending rollout)** · Last updated: 2026-11-30

Scope: authentication, authorization, secret handling, provider trust boundaries, data
protection and the evidence required before a phase can be called done. Tenant isolation
mechanics live in `MULTI_TENANCY.md`.

---

## 1. Trust boundaries

```
                untrusted                    semi-trusted              trusted
          ┌──────────────────┐          ┌────────────────┐      ┌────────────────┐
          │ Browser / PWA    │          │ Meta / Razorpay│      │ apps/api       │
          │ Query, body,     │          │ email webhooks │      │ apps/worker    │
          │ headers, files   │          │ signed payloads│      │ Postgres / KMS  │
          └────────┬─────────┘          └───────┬────────┘      └────────────────┘
                   │  HTTPS only                 │ verify HMAC
                   ▼                             ▼
          ┌──────────────────────────────────────────────────┐
          │ Validation → AuthN → Tenant → AuthZ → Service     │
          └──────────────────────────────────────────────────┘
```

Assume every byte crossing the first two boundaries is hostile, including file names,
`Content-Type`, `phone_number_id`, payment notes and template variable values.

---

## 2. Authentication

### 2.1 Admin / staff / trainer

- Global `users` identity; `password_hash` via **Argon2id** (memory ≥ 64 MiB, iterations ≥ 3).
  No bcrypt for new records; no custom crypto.
- Login issues an opaque session id stored in Redis (`sess:{id}`, 12 h idle TTL) and sets a
  `HttpOnly; Secure; SameSite=Lax` cookie scoped to the registrable domain. Refresh token is
  rotating, single-use, stored hashed in Redis; reuse → revoke the whole session family and
  alert.
- API and apps are on subdomains of the same site (`app.example.com`, `api.example.com`) so
  `SameSite=Lax` cookies work. A truly cross-site deployment requires an explicit decision
  and `SameSite=None; Partitioned`; do not silently switch.
- Failed-login throttling per `(email, IP)` with exponential backoff; account lockout after
  10 failures in 15 min, unlock by time or admin.
- Super Admin (`platform_users`) requires MFA (TOTP) from day one; `SUPPORT` is not MFA-gated, and
  a `SUPER_ADMIN` login without a valid second factor returns `MFA_REQUIRED` and writes an audited
  denial. `PlatformGuard` enforces MFA on every protected platform route: a Super Admin session
  without `mfaEnabled` is denied with `MFA_REQUIRED` and audited as `platform.access.denied`.
  `/super-admin/mfa` is the enrollment/recovery screen; `/super-admin/mfa/{setup,enable}` are
  enrollment endpoints, not the login-time second-factor challenge. Recovery codes in
  `platform_recovery_codes` are hashed and single-use.
- Gym owners/staff may opt into MFA at `/auth/mfa/{setup,enable,disable}`; login accepts `code` or
  `recoveryCode`, and `user_recovery_codes` stores hashed single-use codes.
- Primary auth is email + password with mandatory email OTP verification, passwordless email OTP
  login and email OTP password recovery. Optional flows are WhatsApp OTP verification/login — only
  for previously verified/linked WhatsApp numbers, sent through the official Meta WhatsApp Cloud
  API with an approved `AUTHENTICATION` template — and Google sign-in via authorization code + PKCE.
  There is no SMS channel, no SMS workflow and no SMS OTP field; `/verify-otp` is the live
  email/WhatsApp OTP screen. No public role selector or demo login exists.
- OTP challenges live only in Redis (`otp:challenge:*`, `otp:recipient:*`, `otp:resend:*`,
  `otp:rate:*`): the code is hashed before storage, expires in five minutes, allows five attempts,
  enforces a 60-second resend cooldown and is single-use. Anonymous OTP request/resend/verify
  routes are rate limited and write `auth.otp.*` audit events on request, resend, verify, failure
  and rate-limit. There is no durable SQL OTP table. Email is the primary recovery channel.
- `AUTH_PASSWORD_LOGIN_ENABLED` defaults to `false` in production (CI/test opt in) and fails closed
  on **all** interactive auth flows — password, email OTP, WhatsApp OTP and Google start — not just
  password login. Anonymous OTP routes sit behind the same flag with explicit rate limits;
  refresh/logout/logout-all/me and MFA management remain available for session cleanup. WhatsApp
  and Google return `503 PROVIDER_NOT_CONFIGURED` when platform credentials or the approved
  template are absent.
- Auth API surfaces: `/api/v1/auth/otp/{request,resend,verify}` and `/api/v1/auth/google/start`
  (staff), `/api/v1/member/auth/otp/{request,resend,verify}` and `/api/v1/member/auth/google/start`
  (members), and `/api/v1/super-admin/otp/{request,resend,verify}` (platform). All OTP variants
  share the request/verify shape.
- Logout deletes the current session and refresh; `POST /auth/logout-all` revokes every family
  for the signed-in user and records `auth.logout_all` in `audit_logs`. Both routes remain available
  while password sign-in is paused so sessions can always be cleaned up.
- Platform sign-out (`POST /super-admin/logout`) revokes the platform cookie session and records
  `platform.logout`; non-MFA users can still sign out because the route is MFA-exempt.

### 2.2 Member PWA

- Member identity comes only from `MemberGuard`, which trusts the distinct httpOnly member
  cookie session. Query strings, headers and bodies are never used to select the member.
- First credential is a staff-issued, single-use email invitation that links an existing
  `members` row to a new portal user and lets the member choose a password. Member login also
  supports passwordless email OTP and WhatsApp OTP only for previously verified/linked numbers;
  email is the primary recovery channel. SMS OTP and magic links are not implemented.
- Access and refresh cookies are `HttpOnly`, `SameSite=Lax` and rotate on refresh. Tokens
  never enter JavaScript or device storage; the PWA talks only to its same-origin BFF.
- Offline storage is a shell-only service worker cache (`/`, `/offline`, manifest, icons and
  hashed `/_next/static/` assets). `/api/`, auth routes and member data are never cached.
- Member check-in QR tokens are HMAC-signed, org/member-bound, single-use and short-lived
  (`MEMBER_QR_TTL_SECONDS`, default 60 s). Verification enforces signature, expiry, tenant
  and atomic nonce consumption; replay returns `409 QR_TOKEN_REPLAY`.

### 2.3 Passwords and reset

- Reset tokens: 32 random bytes, hashed at rest, 30 min expiry, single use, invalidated on
  use or password change.
- Reset email must never reveal whether an account exists (uniform response + uniform timing
  where practical).
- New password invalidates all sessions and refresh tokens.
- Registration collects full name, email, password and WhatsApp number; email verification is
  mandatory, while WhatsApp verification is optional with a visible **Skip for now** that never
  blocks workspace provisioning. Recovery is email-first through the same OTP service.

---

## 3. Authorization

### 3.1 Model

Permission keys are `resource.action`, e.g. `members.view`, `payments.refund`,
`automation.manage`. A role is organization-scoped; a user's effective permission set is the
union of their assigned roles, further narrowed by `user_outlet_access` for outlet-scoped
resources.

```
User → OrganizationUser → Role → RolePermission → Permission
                              ↘ Role.outlet_scope / user_outlet_access
```

- System roles cannot be deleted, only cloned into custom roles.
- A user may hold different roles in different organizations. The effective role set is
  computed from `ctx.organizationId` only.
- Outlet-scoped check: if `ctx.allowedOutletIds !== 'ALL'` and the record's `outletId` is not
  in the list → 404. This is applied at the service level after the tenant filter.
- Menu hiding is not authorization. Every route handler declares `@RequirePermission(...)`;
  a route without a permission decorator fails a CI test unless explicitly marked public.

### 3.2 Guard order

```
RateLimit → AuthN → TenantResolver → SubscriptionGuard → PermissionGuard → Validation → Handler
```

Checking permission before tenant resolution is a bug: it may reveal that a route exists to
an unauthenticated user. Checking tenant before permission is fine and strictly better.
`SubscriptionGuard` is the Phase 8 tenant check: `TRIALING`/`ACTIVE` have full access, `PAST_DUE`
inside grace keeps writes and emits `X-Subscription-Warning`, and after grace only read-only and
billing routes (marked `@AllowWhenSubscriptionInactive()`) are reachable. Entitlement and usage
limits are checked per route; tenants with no subscription row keep the historical full-access
default.

### 3.3 Enforcement points

| Resource class | Rule |
| --- | --- |
| Member-owned data (PWA) | Only the authenticated member's own rows; permission `member.self:*` |
| Trainer data | Role permission (`trainers.view` / `fitness.view`) plus an active `trainer_assignments` row; unassigned members return `403 MEMBER_NOT_ASSIGNED` (T22) |
| Fitness concurrency | Booking locks the class row and never exceeds capacity; session creation locks the trainer row and rejects overlaps; foreign-tenant class reads/bookings return `404` (T21) |
| Finance | Org-wide, never outlet-only; `finance.view`, `payments.refund` |
| Settings / integrations | `settings.manage`, `whatsapp.manage`, `email.manage` |
| Automation | `automation.manage` |
| SaaS billing | `TRIALING`/`ACTIVE` full access; `PAST_DUE` in grace allows writes + `X-Subscription-Warning`; after grace read-only + billing routes (`@AllowWhenSubscriptionInactive()`); per-route entitlement/usage limits |
| Super Admin | `platform.*` on `platform_users`, separate guard + mandatory `SUPER_ADMIN` MFA + audit |

### 3.4 Permission caching

Redis cache of `(userId, organizationId) → Set<PermissionKey>`, TTL 60 s, version key
`org:{id}:perm:version`. Any role/permission/assignment write bumps the version → all cached
sets invalidate. Do not cache denials longer than 60 s.

---

## 4. Secret and credential handling

### 4.1 Provider credentials

WhatsApp tokens, Razorpay secrets, SMTP passwords, SES keys and S3 secrets are encrypted with
**envelope encryption**:

```
KMS master key (per environment, rotated annually)
        │ encrypts
        ▼
per-record data encryption key (DEK), 32 bytes
        │ AES-256-GCM encrypts
        ▼
ciphertext + nonce + auth tag + encrypted DEK stored in *_credentials table
```

- Column names: `encrypted_access_token`, `encrypted_dek`, `nonce`, `auth_tag`.
- Never return a credential field from any API response: DTOs explicitly whitelist output,
  and a response-serialization test asserts that no `encrypted_*`, `token`, `secret`,
  `password` or `api_key` field appears.
- Never log secrets. Structured logging allowlists fields; request bodies are logged only as
  schema keys, never values, for auth/payment/integration routes.
- Rotation: new DEK on write; background job re-wraps DEKs when the master key version
  changes. Old key versions stay available for decrypt until the migration completes.
- Access to decrypt is an internal service capability, not a controller method. Only
  `whatsapp`, `email` and payment adapters may call it, with the org id as a parameter.
- The platform Razorpay account and webhook secret are configured from env; there are no per-org
  gateway credentials. Without credentials, local development uses a mock checkout and production
  fails closed with `503 PAYMENT_GATEWAY_UNAVAILABLE`.

### 4.2 Environment secrets

- Typed config schema (Zod) parsed at boot; missing/invalid secret → process exits, no fallback
  to example values.
- `.env.example` contains names and placeholders only. `.env*` files are gitignored except
  `.env.example`.
- CI uses scoped secrets; no production secret is available to pull-request builds.

### 4.3 Platform admin separation

- `platform_users` table, separate login route (`/super-admin/login`), MFA required for
  `SUPER_ADMIN` (login `code`/`recoveryCode`); `SUPPORT` is not MFA-gated.
- Different cookie name and path from tenant sessions; a tenant session can never satisfy a
  platform guard. The admin `/super-admin*` screens talk only to a same-origin allowlisted BFF at
  `/api/platform/[...path]`, which forwards cookies but never exposes tokens to JavaScript.
- Every platform action writes an immutable `audit_logs` row through `AuditService`. Writes require
  a `reason` field. Monthly access review of platform users.
- Platform accounting writes use `gym_platform` (BYPASSRLS), never the tenant runtime role;
  `platform_ledger_entries` and `platform_webhook_events` have no tenant RLS policy and no
  `gym_app` grant.

---

## 5. External provider trust

### 5.1 Meta webhooks

- Subscription setup: verify `hub.mode=subscribe`, `hub.challenge`, `hub.verify_token`
  (constant-time compare) and return the challenge only on match.
- Every POST: validate `X-Hub-Signature-256` = `sha256=` + HMAC-SHA256 of the raw request body
  using the app secret, compared in constant time. Verify **before** JSON parsing; preserve
  the raw body.
- Tenant resolution: `entry.changes[].value.phone_number_id` → `whatsapp_accounts` row. If
  unknown → 200 + log (do not leak whether a number is registered). Never use an org id from
  the payload.
- Persist `whatsapp_webhook_events` with `UNIQUE (account_id, event_key)` before enqueueing;
  duplicate deliveries return 200 immediately.
- Meta expects a 2xx within a few seconds; all work after signature check and persistence is
  asynchronous.

### 5.2 Razorpay webhooks

- Verify `X-Razorpay-Signature` with HMAC-SHA256 over the raw body using the platform webhook
  secret (O3, implemented in Phase 3). Without a configured secret the endpoint fails closed with
  `503 PAYMENT_GATEWAY_UNAVAILABLE`; per-org secrets remain a later paid feature.
- Resolve tenant from a stored `gatewayOrderId`/`gatewayPaymentId`/receipt through the platform
  (BYPASSRLS) client, **never** from `notes.organization_id`; the smoke signs a payload that names
  another tenant to assert this.
- `payment_gateway_events` `UNIQUE (organization_id, gateway, event_id)` is claimed with
  `INSERT … ON CONFLICT DO NOTHING` before processing. A duplicate `payment.captured` must not
  extend a membership twice.
- Webhook processing is idempotent and transaction-safe: allocate payment → mark event
  processed → publish `payment.received` outbox row in one DB transaction. The 5× replay smoke
  asserts exactly one journal entry, one domain event and one claimed gateway event row.
- Manual "verify payment" endpoint is also signature-verified (checkout form) and shares the
  same idempotency key with the webhook path so either order of arrival is safe.
- SaaS subscription renewals use a separate platform webhook at
  `POST /webhooks/razorpay/platform`: verify the platform HMAC signature over the raw body, dedupe
  on `platform_webhook_events` event id, and verify the amount before posting an invoice or
  platform ledger entry. Payload-supplied org ids are never trusted. Gym accounting and platform
  accounting share no invoice sequence, journal or payment rows.

### 5.3 Email provider webhooks

- Resend: verify `svix` signature headers. SMTP: no webhook (delivery via SMTP events/log).
  SES: SNS subscription with signature verification and topic ARN allowlist.
- Bounce/complaint → suppression list with reason; unsubscribe links signed per
  `(organizationId, recipient, purpose)` and single-purpose.

### 5.4 Device events

- Dedicated authenticated provider endpoint with per-device API key or signed payload; no
  user session required. **Phase 2 exception:** only the mock adapter exists, so
  `POST /attendance/devices/:id/events` currently uses the normal session plus
  `attendance.checkin` permission. Real provider authentication is added with the contracted
  vendor; the adapter seam is already in place.
- `device_events` `UNIQUE (organization_id, device_id, event_id)` for idempotency.
- Duplicate active check-ins are rejected: at most one `attendance_records` row with
  `check_out IS NULL` per `(organization_id, member_id)`.
- Device credentials are AES-256-GCM encrypted with a key derived from `ENCRYPTION_MASTER_KEY`;
  ciphertext, nonce and auth tag are stored, plaintext is never logged or returned.

---

## 6. Application-level controls

| Control | Rule |
| --- | --- |
| TLS | HTTPS only in staging/prod; HSTS; TLS 1.2+; redirect HTTP |
| Security headers | CSP (no `unsafe-inline` except Next.js nonce where needed), `X-Content-Type-Options`, `Referrer-Policy`, `frame-ancestors 'none'` |
| CORS | Allowlist of exact app origins; credentials allowed only for those; no wildcard with credentials |
| CSRF | SameSite cookies + `Origin`/`Sec-Fetch-Site` check on all cookie-authenticated mutations; double-submit token if cross-site mode is adopted |
| Rate limiting | Per IP (staff/member login, invite acceptance), per recipient+IP (OTP request/resend/verify), per user (general), per org (messaging/automation) with Redis sliding window |
| File upload | ≤10 MB, allowlisted MIME + magic-byte check, random storage key, no execution; no presign endpoint exists yet, but Phase 9 adds a mandatory validation + ClamAV scan gate before any future presigned PUT (sidecar/EICAR gate remains deployment-time) |
| SQL injection | Prisma parameterized queries only; raw SQL via tagged templates + allowlisted identifiers; no string interpolation |
| XSS | React escaping; no `dangerouslySetInnerHTML` for user content; email templates rendered server-side and sanitized |
| Response errors | Stable code + message + `requestId`; no stack traces, SQL, stack, environment or secret values |
| Open redirects | Allowlist post-login destinations; no user-controlled redirect host |
| Dependencies | `pnpm audit` in CI,Dependabot-style update PRs, lockfile committed |

---

## 7. Data protection

### 7.1 Data classification

| Class | Examples | Handling |
| --- | --- | --- |
| Secret | Provider tokens, passwords, API keys | Encrypted (§4), never logged, never returned |
| Sensitive PII | Phone, email, DOB, address, medical notes, biometric mappings | Encrypted at rest by DB, RBAC, minimal export, audit reads where practical |
| Financial | Invoices, payments, ledger, refunds | Immutable after posting, audited; gym and SaaS platform billing share no rows |
| Operational | Attendance, classes, workouts | Tenant-scoped, soft delete |
| Public | Org name, logo, published class schedule | Branding isolated per org |

### 7.2 privacy / compliance baseline

- Consent records per `(member, channel, purpose)`: `communication_consents`. No WhatsApp or
  email campaign without `OPT_IN` for that channel and purpose.
- Suppression list checked before every send; unsubscribe is honored platform-wide within
  the organization.
- Medical notes visible only to roles with `members.medical_notes.view`; never sent to
  WhatsApp/email or cached in the PWA offline store.
- Member PWA offline cache: app shell + static assets only. No member profile, payment,
  invoice, medical or attendance data in IndexedDB/localStorage.
- Data export and deletion request flow (India DPDP Act): export within 30 days, delete after
  retention window with financial records preserved by legal requirement.
- Audit log retention ≥ 1 year; immutable (`INSERT` only), no update/delete API.

### 7.3 Logging rules

Structured fields: `requestId`, `userId`, `organizationId`, `route`, `status`, `durationMs`,
`errorCode`. Never: request/response bodies on auth/payments/integrations, tokens, OTPs, full
phone numbers (store last 4 in logs), file contents, decrypted credentials.

---

## 8. Security acceptance gates

A phase may not be marked complete until these pass. Phase 9 automated gates were executed through
`pnpm check`, a fresh `pnpm prisma:deploy`, `pnpm db:verify`, `pnpm audit --audit-level=high`, a
real `pg_dump`/`pg_restore` drill, the load-test script, all four app builds and the live
`pnpm smoke:phase9` script. Recorded results are in `docs/security/AUDIT_EVIDENCE.md`. Gates that
require a production rollout (India residency evidence, TLS activation, ClamAV EICAR scan,
production backup restore, Meta authentication/message delivery and hosted-email delivery) remain
`PENDING DEPLOYMENT`; no deployment-time PASS is claimed for them. See `docs/runbooks/` for the
deployment, backup/restore, rollback, monitoring and security-operations procedures.

| Gate | Evidence |
| --- | --- |
| Tenant leak matrix T1–T22 green (`MULTI_TENANCY.md` §7) | CI job against real Postgres; T1–T22 active including T11 |
| Permission decorator coverage | CI test: no undocumented route |
| Password hashes are Argon2id and never logged | Unit + log inspection test |
| Password routes stay disabled until production sign-off | `PasswordLoginGuard` unit test + CI env opt-in; refresh/logout/logout-all/me remain available |
| Fail-closed flag gates all interactive auth flows | Guard tests with the flag off: password, email OTP, WhatsApp OTP and Google start denied; refresh/logout/me available; CI/test opt in |
| OTP codes hashed, expiring, single-use and rate limited in Redis | Unit/integration gate: five-minute expiry, five attempts, 60-second resend cooldown, replay rejection and `auth.otp.*` audit rows |
| WhatsApp and Google fail closed without credentials | Provider tests return `PROVIDER_NOT_CONFIGURED` when token/template or OAuth client config is absent |
| Session reuse detection revokes family | Integration test |
| Meta/Razorpay/email signature verification rejects forged payloads | Integration tests with valid + invalid HMAC |
| Duplicate webhook produces one state change | Integration test, 5x replay |
| No secret in any API response or log | Snapshot/assertion test |
| RLS policies introspected on every tenant table | CI SQL assertion |
| Rate limits trigger before abuse thresholds | Deterministic integration/unit gate; load-test script |
| File upload rejects wrong magic bytes and oversize | Validation gate + ClamAV sidecar scan hook |
| Super Admin action writes audit row | Integration test |
| Expired-subscription access rules per route | Guard tests: grace warning header, post-grace read-only + billing allowlist |
| Platform ledger/webhook rows unreachable from `gym_app` | Role/grant introspection + schema-isolation test |
| Platform renewal webhook rejects forged signature and duplicate event | HMAC + event-id dedupe test |
| Production backup restored to a clean instance | Runbook + recorded result |

---

## 9. Open decisions

| # | Question | Recommended | Blocks |
| --- | --- | --- | --- |
| S1 | OTP delivery channel | **Resolved for the current auth contract**: email OTP is primary and mandatory at registration, with passwordless email OTP login and recovery; WhatsApp OTP is optional and only for previously verified/linked numbers via an approved Meta `AUTHENTICATION` template; SMS OTP is removed entirely | Resolved |
| S2 | MFA for gym owners | **Resolved in Phase 8**: optional for gym owners/staff via `/auth/mfa/{setup,enable,disable}`; mandatory only for `SUPER_ADMIN` platform users, not `SUPPORT` | Resolved in Phase 8 |
| S3 | Final cookie domain / cross-site strategy | **Implemented in Phases 1 and 7**: same-site subdomains with distinct staff and member httpOnly rotating cookies; member OTP is email-first with optional linked-WhatsApp OTP and no SMS channel | Resolved |
| S4 | Data residency requirement for India | Deployment-time constraint: provision Postgres, object storage and monitoring in an India region; enforced via deployment review and `.env.production.example`, not application config | Resolved for Phase 9 deployment |
| S5 | Malware scanning of uploads | ClamAV sidecar wired into deployment and upload validation flow; production equivalents documented | Resolved in Phase 9 |
| S6 | Google sign-in | **Optional**: authorization code + PKCE with Redis state, linked by `google_subject`; fails closed with `PROVIDER_NOT_CONFIGURED` without OAuth credentials; browser-supplied ID tokens are not accepted | Resolved |
