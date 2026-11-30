# Multi-Tenancy and Tenant Isolation

Status: **Finalized; Phases 0–8 implemented and verified** · Last updated: 2026-11-30

Tenant isolation is the single most important property of this product. A leak is not a bug
report, it is a breach. This document specifies three independent layers so that no single
mistake is sufficient to leak data.

---

## 1. Tenant model

```
Organization (tenant)            ← billing, branding, integrations, WhatsApp account
├── Outlet                       ← physical location; attendance, devices, staff posting
│   ├── Staff assignment
│   └── Attendance device
├── OrganizationUser             ← membership of a global User in this org
│   ├── Role (org-scoped, custom or system)
│   └── Outlet access (optional restriction)
├── Member                       ← belongs to exactly one org; assigned to one outlet
│   └── Membership, payments, attendance, documents, workouts
├── MembershipPlan / Product / Service
├── Enquiry / Lead
├── Invoice / Payment / Expense / LedgerAccount
├── AutomationWorkflow / Execution
└── WhatsAppAccount / EmailAccount / Templates / Conversations
```

- `User` is a **global identity** (email/phone unique platform-wide). It holds no tenant data.
- `OrganizationUser` is the tenancy edge. One user, many orgs, one login.
- `Member` is **not** a user in v1. A member may later be linked to a `User` for PWA access
  via `member.user_id`, but member records never live outside their org.
- An outlet never spans organizations. `outlet.organization_id` is immutable.

---

## 2. Identification on every request

The client may *request* a tenant; the server *derives* it. The request carries:

```
Cookie: session=…                    (or Authorization: Bearer …)
X-Organization-Id: <uuid>            (optional; required if user has >1 org)
X-Outlet-Id: <uuid>                  (optional; active outlet for outlet-scoped work)
Idempotency-Key: <uuid>              (mutating requests, optional but enforced for payments)
```

Resolution order:

1. Authenticate → `userId`, session id, platform-admin flag.
2. If `X-Organization-Id` present, load `organization_users` for `(userId, orgId)` where
   `status = ACTIVE`. Missing row → **403 `TENANT_ACCESS_DENIED`**, never 404-with-details.
3. If absent, use the user's single active org; if multiple, return **400
   `TENANT_REQUIRED`** with the accessible org list.
4. If `X-Outlet-Id` present, verify it belongs to that org and that the user has access
   (`user_outlet_access` row, or an org-wide role). Otherwise **403 `OUTLET_ACCESS_DENIED`**.
5. Load role → permission set (cached ≤60 s, versioned per org).
6. Load subscription status and entitlements in `SubscriptionGuard`. `TRIALING`/`ACTIVE` have full
   access; `PAST_DUE` within grace keeps writes enabled and adds `X-Subscription-Warning`. After
   grace, `CANCELLED`/`SUSPENDED`/`PAST_DUE` permit read-only and billing routes marked
   `@AllowWhenSubscriptionInactive()` only. Entitlement and usage-limit metadata is enforced per
   route; a tenant with no subscription row keeps the historical full-access default.

The resulting object is the only source of truth for the rest of the request:

```ts
export interface TenantContext {
  requestId: string;
  userId: string;
  organizationId: string;
  organizationSlug: string;
  outletId?: string;
  allowedOutletIds: string[] | 'ALL';
  roleKeys: string[];
  permissions: ReadonlySet<PermissionKey>;
  subscription: { status: SubscriptionStatus; entitlements: string[]; usageLimits: Record<string, number> };
  isPlatformAdmin: boolean;      // separate, audited path
  timezone: string;              // org timezone, for date bucketing
  currency: string;
}
```

**Never** accept `organizationId` from a body, query string or path for authorization
purposes. A path `:id` is always re-scoped: `where: { id, organizationId: ctx.organizationId }`.

---

## 3. Layer 1 — application enforcement

### 3.1 Single data-access entry point

Every tenant-owned query goes through `withTenantTransaction`. There is no other supported
way to reach Prisma from a service.

```ts
// apps/api/src/platform/database/tenant-transaction.ts
export async function withTenantTransaction<T>(
  ctx: TenantContext,
  fn: (tx: TenantPrismaClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(
    async (tx) => {
      // transaction-local: automatically reset on COMMIT/ROLLBACK, pool-safe
      await tx.$executeRaw`SELECT set_config('app.organization_id', ${ctx.organizationId}, true)`;
      await tx.$executeRaw`SELECT set_config('app.user_id', ${ctx.userId}, true)`;
      await tx.$executeRaw`SELECT set_config('app.is_platform_admin', ${String(ctx.isPlatformAdmin)}, true)`;
      return fn(tx as TenantPrismaClient);
    },
    { timeout: 10_000, maxWait: 5_000 },
  );
}
```

`set_config(..., true)` is transaction-scoped. It cannot leak to the next request that
reuses the pooled connection, even in PgBouncer transaction mode.

### 3.2 Guard rails

- ESLint rule: `modules/**` may not import `PrismaClient` or `PrismaService` directly; only
  `withTenantTransaction` and repository base classes are allowed.
- Repository base class injects `organizationId` into every `where` and every `create`:

```ts
protected scoped(ctx: TenantContext) {
  return {
    where: { organizationId: ctx.organizationId },
    create: { organizationId: ctx.organizationId },
  };
}
```

- Path params are never trusted: `findFirst({ where: { id, organizationId } })`, not
  `findUnique({ where: { id } })`. A `findUnique` by id alone is rejected in review.
- Bulk operations must include the tenant filter; `updateMany({ where: { organizationId } })`.
- Joins are tenant-checked by composite FK (Layer 2), not by application code alone.

### 3.3 Non-request contexts

| Context | Tenant source | Rule |
| --- | --- | --- |
| BullMQ job | `job.data.organizationId`, re-validated against the entity | Never trust job payload blindly; load entity and compare org |
| Meta webhook | `phone_number_id` → `whatsapp_accounts` row | Payload org ids are ignored entirely |
| Razorpay webhook | order/receipt → local invoice/payment row | Ignore any org field in the payload |
| Platform Razorpay renewal webhook | HMAC signature + event id + amount → `platform_webhook_events` / subscription invoice | Dedupe globally by event id; never resolve the tenant from payload notes |
| Scheduled automation | `automation_schedules.organization_id` | Row is the authority |
| Super Admin | explicit `X-Organization-Id` + platform permission + MFA | Audited via `AuditService`; reads and SaaS billing writes use the separate `gym_platform` role |

---

## 4. Layer 2 — database constraints

Application code will eventually miss a filter. The schema must make the leak impossible.

### 4.1 Composite foreign keys

Every tenant-owned table gets a redundant `organization_id`, and parent references use
`(id, organization_id)` pairs.

```sql
-- parent must expose a unique key on the pair
ALTER TABLE members ADD CONSTRAINT members_id_org_key UNIQUE (id, organization_id);

-- child cannot reference a member from another org
ALTER TABLE member_memberships
  ADD CONSTRAINT member_memberships_member_fk
  FOREIGN KEY (member_id, organization_id)
  REFERENCES members (id, organization_id);
```

The same pattern applies to `outlet_id` where a record is outlet-owned:
`FOREIGN KEY (outlet_id, organization_id) REFERENCES outlets (id, organization_id)`.

Prisma does not model composite FKs well. These constraints are added in hand-written SQL
migrations and **verified by an introspection test** that fails CI if a tenant table lacks
its composite FK.

### 4.2 Uniqueness inside a tenant

Never global-unique a tenant-scoped natural key:

```sql
UNIQUE (organization_id, member_code)
UNIQUE (organization_id, invoice_number)
UNIQUE (organization_id, outlet_id, name)        -- e.g. membership plans
UNIQUE (organization_id, account_id, meta_template_id)
UNIQUE (organization_id, gateway, event_id)      -- webhook idempotency
```

Provider identifiers are unique **within their account**, not globally: two gyms may
legitimately connect the same phone number only if Meta allows it — but our mapping table is
`UNIQUE (phone_number_id)` globally for inbound routing, while `waba_id` is per account.

### 4.3 Check constraints for cross-field truth

```sql
ALTER TABLE member_memberships
  ADD CONSTRAINT membership_dates_valid CHECK (expiry_date >= start_date);
ALTER TABLE journal_lines
  ADD CONSTRAINT journal_line_one_sided CHECK (
    (debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0)
  );
ALTER TABLE invoices
  ADD CONSTRAINT invoice_total_positive CHECK (total >= 0);
```

### 4.4 Deletion semantics

Tenant-owned rows are soft-deleted (`deleted_at`) where history matters (members, plans,
staff). Hard delete is allowed only for: drafts, expired sessions, idempotency keys past
retention, and rows in tables with no financial or audit relevance. Financial rows are never
deleted.

---

## 5. Layer 3 — PostgreSQL Row-Level Security

RLS is the backstop that turns a missed `WHERE` into an empty result set instead of a breach.

### 5.1 Roles

| Role | Used by | Properties |
| --- | --- | --- |
| `gym` | migrations only | owner of schema objects; `BYPASSRLS` implied by ownership |
| `gym_app` | API + worker runtime | `NOSUPERUSER NOBYPASSRLS`, `LOGIN`, granted DML on tables |
| `gym_platform` | Super Admin reads and SaaS billing writes | `BYPASSRLS`, used only by audited platform queries |
| `gym_readonly` | analytics/BI (later) | `SELECT` only, RLS applies |

The application must never connect as the schema owner. `FORCE ROW LEVEL SECURITY` is set
anyway so that an accidental owner connection is still filtered.

### 5.2 Policy template

```sql
ALTER TABLE members ENABLE ROW LEVEL SECURITY;
ALTER TABLE members FORCE ROW LEVEL SECURITY;

CREATE POLICY members_tenant_isolation ON members
  USING (organizationId = NULLIF(current_setting('app.organization_id', true), '')::uuid)
  WITH CHECK (organizationId = NULLIF(current_setting('app.organization_id', true), '')::uuid);
```

`current_setting(..., true)` returns `NULL` when unset and `''` after `RESET` on a custom GUC;
`NULLIF(..., '')` covers both, so an unset context yields `NULL` and the policy **fails closed**.
A request that forgets to set the context sees zero rows and cannot insert. This is intentional:
prefer a loud 500 over a silent cross-tenant read.

The `organizations` and `organization_users` policies are the bootstrap exceptions: with
`app.user_id` set from a verified session, a user can list their own memberships (the org
switcher) and the organizations they belong to. Every tenant-owned child table still uses the
strict `app.organization_id` rule. `scripts/verify-tenant-isolation.sql` checks this distinction
and all other RLS behaviour against a real database.

Policy rules:

- One policy per table, applied to `PUBLIC`, covering `USING` **and** `WITH CHECK`.
- Tables with `outlet_id` add an outlet clause only where outlet-level staff restriction is
  required; outlet scoping is primarily enforced in the application, RLS stays org-level to
  keep policies simple and indexable.
- Child tables (`invoice_items`, `journal_lines`, `role_permissions`) still carry
  `organization_id` and their own policy. No "protected by parent" shortcuts.
- `users`, `permissions`, `subscription_plans`, `coupons`, `platform_users`,
  `platform_recovery_codes`, `user_recovery_codes` and `platform_webhook_events` are **global**
  tables: no RLS policy, no `organization_id`. Access is controlled by the API layer.
- Phase 8 platform accounting is deliberately outside tenant RLS: `platform_ledger_entries` and
  `platform_webhook_events` have no tenant RLS policy and no `gym_app` grant. Among the new billing
  tables, `gym_app` may read only `subscription_invoices` and `usage_records` (RLS-protected,
  read-only), while `gym_platform` writes coupons, invoices, usage, ledger and webhook events. Grant and role
  isolation are asserted by `db:verify` and the schema-isolation tests.

### 5.3 Migration mechanics

Every migration that creates a tenant table must, in the same file:

1. create the table and composite FKs,
2. `ENABLE` + `FORCE` RLS,
3. create the isolation policy,
4. `GRANT SELECT, INSERT, UPDATE, DELETE ON <table> TO gym_app`.

A CI test introspects `pg_class`/`pg_policy` and fails if any table with an
`organization_id` column lacks RLS or a policy. This is cheaper than reviewing 80 tables by
hand.

### 5.4 Connection pooling

- Local: direct Postgres. Staging/prod: PgBouncer in **transaction** mode, or Prisma's
  built-in pooler.
- `SET LOCAL` / `set_config(..., true)` is transaction-scoped → safe with transaction
  pooling.
- Prisma with PgBouncer requires `?pgbouncer=true` and `statement_cache_size=0` (no named
  prepared statements).
- Interactive transactions must be short (<10 s). Long report queries use a dedicated
  read connection outside the tenant transaction and must be org-filtered explicitly.
- The leak test in §7 runs with a pool smaller than the concurrency, forcing reuse.

---

## 6. Isolation of non-relational state

| Store | Rule |
| --- | --- |
| Redis cache | Key **must** start with `org:{organizationId}:`. A helper builds keys; raw string concatenation is banned. |
| BullMQ | Job name namespaced by domain; payload always contains `organizationId` + `eventId`. Per-org rate limiting via Redis token bucket (`org:{id}:rate:{action}`), since BullMQ OSS has no per-group limiter. |
| Object storage | Key prefix `org/{organizationId}/{entity}/{id}/{filename}`. Presigned URLs are short-lived (≤5 min) and issued only after an authorization check. |
| Search index (later) | Index per org or a mandatory `organizationId` filter term. Not in v1. |
| Logs | `organizationId` is a structured field; message bodies and tokens are never logged. |
| Exports | Generated per org, stored under the org prefix, download link expires in 15 min, audited. |

---

## 7. Verification: the leak test matrix

These tests are required in CI from Phase 1 and must stay green forever. They run against a
real Postgres (not a mock), seeded with two complete tenants.

| # | Scenario | Expected |
| --- | --- | --- |
| T1 | A's user `GET /members/:idOfB` | 404 (not 403, no existence leak) |
| T2 | A's user `PATCH /members/:idOfB` | 404, B's row unchanged |
| T3 | A's user `DELETE /members/:idOfB` | 404, B's row still present |
| T4 | A's user lists `/members` | Only A's rows, count matches seed |
| T5 | A's user sends `organizationId: B` in a body | `400 ORGANIZATION_ID_NOT_ALLOWED`; no write |
| T6 | A's user sets `X-Organization-Id: B` | 403 `TENANT_ACCESS_DENIED` |
| T7 | A's user sets `X-Outlet-Id` of B | 403 `OUTLET_ACCESS_DENIED` |
| T8 | A's user creates membership referencing B's member id | 404 before write; composite FK also rejects mismatched orgs |
| T9 | A's user creates invoice item referencing B's invoice | 400/409 |
| T10 | A's user opens B's invoice PDF / file URL | 404 or 403, never bytes |
| T11 | Webhook with B's `phone_number_id` | Routed to B only; A's tables untouched |
| T12 | 50 concurrent requests alternating orgs on a 5-connection pool | Zero cross-assigned rows |
| T13 | Job enqueued with A's org but B's entity id | Job fails validation, no write |
| T14 | A's user guesses B's invoice number | 404 |
| T15 | Cache warm for B, then A requests same route | No B data served (key includes org) |
| T16 | RLS: `SET ROLE gym_app` with no `app.organization_id` | 0 rows, insert rejected |
| T17 | RLS: `SET ROLE gym_app` with A's context, `SELECT` from B's rows | 0 rows |
| T18 | Platform admin reads B without permission | 403 and audit entry |
| T19 | A's user exports report | File contains only A's rows |
| T20 | A's user searches by B's member phone | No result |
| T21 | B's user reads or books A's fitness class | `404`, no booking row |
| T22 | Trainer reads an unassigned member | `403 MEMBER_NOT_ASSIGNED` |

T12 and T16/T17 are the ones that catch real-world leaks. Phase 1 implements and verifies
T5, T6, T7, T12, T15, T16, T17 and T18. Phase 2 adds T1–T4, T8 and T20; Phase 3 adds T9, T10,
T14 and T19; Phase 4 adds T11; Phase 5 adds T13; Phase 6 adds T21 and T22 in
`apps/api/src/platform/tenant/leak-matrix.spec.ts`. T16/T17, the tenant-table RLS shape and the
Phase 1–6 constraint introspection also run through `pnpm db:verify` in CI. Phase 8 introduces no
new cross-tenant routing scenario: the new billing tables are tenant-owned and RLS-protected where
appropriate, and the platform ledger/webhook tables are outside tenant RLS by design (§5.2), with
isolation checked through role grants rather than URL-level leak scenarios.

---

## 8. Super Admin access

Platform staff need cross-tenant visibility for support and billing. This is the highest-risk
path in the system.

- `platform_users` is a separate table with its own credentials and mandatory MFA for
  `SUPER_ADMIN`; `SUPPORT` is not MFA-gated. Platform MFA uses
  `/api/v1/super-admin/mfa/{setup,enable}` plus the login second factor, with hashed single-use
  recovery codes.
- Cross-tenant access requires an explicit `X-Organization-Id` **and** the
  `platform.organizations.read` permission; there is no "all orgs" mode on normal endpoints.
- Cross-tenant reads and SaaS billing writes go through `platform/*` query modules using the
  `gym_platform` role and write an `audit_logs` row through `AuditService`
  (`actorType: PLATFORM`, `targetOrganizationId`, `route`, `reason` required for write actions).
  Platform actions include `/super-admin/*` organizations, plans, coupons, subscriptions, invoices,
  revenue, usage, lifecycle actions (reactivate/soft-delete/restore/export/purge with 90-day
  retention) and `PATCH /super-admin/organizations/:id/suspend`.
- Admin screens (`/super-admin`, `/super-admin/login`, `/super-admin/mfa`) call a same-origin
  allowlisted BFF at `/api/platform/[...path]`; tokens never reach browser JavaScript.
- Impersonation ("log in as gym admin") is **not** in v1. If added later: time-boxed, read-only
  by default, banner in the UI, full audit, and it must not mint a normal tenant session.

---

## 9. Anti-patterns (reject in review)

| Anti-pattern | Why |
| --- | --- |
| `findUnique({ where: { id } })` on a tenant table | No tenant filter |
| Reading `organizationId` from `req.body`/`req.query` for authz | Client-controlled tenancy |
| A repository method without a `ctx` parameter | Untraceable scoping |
| `prisma.$queryRaw` with string interpolation | Injection + bypasses helpers |
| Cache key without org | Cross-tenant cache poisoning |
| Global unique on `member_code`/`invoice_number` | Breaks the second gym |
| Shared WhatsApp token for all gyms | Violates the product's core promise |
| Trusting `organization_id` in a webhook body | Attacker-controlled tenancy |
| `BYPASSRLS` on the runtime role "to fix a bug" | Removes the backstop permanently |
| Tests that mock the repository | Prove nothing about isolation |

---

## 10. Open decisions

| # | Question | Recommended | Blocks |
| --- | --- | --- | --- |
| M1 | Outlet scoping in RLS or app-only? | App-only for v1, RLS org-level; revisit if outlet staff count grows | Phase 1 |
| M2 | Platform admin separate identity table? | Yes (`platform_users`) | Phase 1 |
| M3 | Read replica for reports? | Defer to Phase 9, keep queries org-filtered meanwhile | Phase 9 |
| M4 | Per-org custom domains | **Deferred in Phase 8**: slug-based subdomains only; no per-org domain onboarding | Deferred |
