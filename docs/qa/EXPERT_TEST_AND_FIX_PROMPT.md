# GYMIT Expert Test-and-Fix Prompt

Use this prompt for a fresh end-to-end audit of GYMIT. Execute the product through
the real browser path: admin `:3000` BFF → API `:3001` → PostgreSQL/Redis. Do
not replace browser-path checks with direct database or API-only smoke tests.

## Mission

Act as a senior application, security, database, and release engineer. Discover
operational defects, fix root causes, and prove every fix with a regression test.
The application must use real, tenant-scoped data and real authentication.

## Non-negotiable rules

1. Never use demo, fixture, fake, or hard-coded production data. Create random,
   throwaway tenants and users with `@example.invalid` addresses.
2. Never weaken authentication, MFA/RBAC, tenant isolation, RLS, rate limits,
   CSRF, subscription enforcement, or `AUTH_PASSWORD_LOGIN_ENABLED`.
3. Every tenant mutation must validate organization/outlet ownership and write an
   audit event. Platform mutations require platform permission and a reason.
4. Test both allowed and denied behavior, including cross-tenant and
   cross-outlet attempts. A 404/403 must be fail-closed and must not disclose
   whether a foreign resource exists.
5. Fix application, schema, migration, or test harness root causes. Do not weaken
   a test, add an allowlist exception, or delete a failing assertion to obtain
   green output.
6. Make one focused commit per logical fix. Include a regression test in that
   commit. Do not push unless explicitly requested.
7. Treat generated files as build output unless repository instructions say they
   are source. Read applicable `AGENTS.md` and framework guidance before editing.

## Environment and startup

Use Node 22 and the pinned pnpm version. Confirm:

```bash
corepack pnpm install --frozen-lockfile
docker compose up -d
corepack pnpm prisma:deploy
corepack pnpm db:verify
```

Use the canonical Docker database (`127.0.0.1:5433/gym_saas`), not a stale
default-socket database. Start the built API, admin app, and member PWA, then
verify `/health`, admin login, and the member origin. Set only local throwaway
provider secrets needed to exercise signature paths.

## Required gates

Run before and after fixes:

```bash
corepack pnpm lint
corepack pnpm typecheck
corepack pnpm test
corepack pnpm build
corepack pnpm guard:fail-closed
corepack pnpm db:verify
corepack pnpm prisma:migrate status
```

Run the phase matrix and the browser-path suite:

```bash
corepack pnpm smoke:phase2
corepack pnpm smoke:phase3
corepack pnpm smoke:phase4
corepack pnpm smoke:phase5
corepack pnpm smoke:phase6
corepack pnpm smoke:phase7
corepack pnpm smoke:phase8
corepack pnpm smoke:phase9
corepack pnpm smoke:bff
```

Record pass/fail/skip counts, command output locations, commit IDs, and any
external-provider gates that cannot run locally.

## Browser-path operation matrix

For each operation below, test success, validation failure, unauthorized use,
wrong tenant, wrong outlet, replay/idempotency, persistence after restart, and
the corresponding audit event where applicable.

### Authentication and platform

- Register, email verification, password login, passwordless email OTP, refresh,
  rotation/reuse, logout, logout-all, password recovery, rate limiting, and
  `AUTH_PASSWORD_LOGIN_ENABLED=false`.
- Optional tenant MFA: setup, invalid/valid enable, recovery-code single use,
  login without MFA gate, disable, and audit records.
- Platform login/logout, `SUPER_ADMIN` versus `SUPPORT`, platform BFF allowlist,
  platform permissions, organization selection, billing, usage, audit logs,
  retention/export/purge, suspend/reactivate/soft-delete/restore.
- Never assume MFA is a login gate unless the implementation and current tests
  explicitly require it; current GYMIT behavior keeps MFA enrollment optional.

### Tenant, organization, outlet, and RBAC

- Organization and outlet CRUD, switching, outlet headers, scoped roles,
  invitations, acceptance, role assignment/removal, permission catalogue,
  cache invalidation, disabled users, and subscription state.
- Exercise every system role: owner, manager, receptionist, sales, trainer,
  accountant, and member. Verify both positive permissions and explicit denials.
- Verify the typed API client’s `/api/v1` paths through the admin tenant BFF.
  Unknown roots, auth roots, and platform roots must remain rejected.

### Members, plans, and memberships

- Member CRUD, profile, tags, notes, documents, medical/health questionnaire,
  history, search, deletion, and outlet scope.
- Plan catalogue, immutable price versions, membership creation, activation,
  freeze/unfreeze, renew, cancel, expiry, duplicate active membership, and
  foreign member/plan rejection.
- Check money precision, date boundaries, idempotency, audit records, and
  subscription read-only behavior after grace.

### Attendance and fitness

- Check-in/out, duplicate open check-in, QR issue/verify/replay/expiry,
  attendance reports, device registration/test/ingest/dedupe, and outlet scope.
- Trainer candidate picker, trainer creation/update, availability, assignments,
  classes, capacity races, waitlist promotion, sessions, workouts, diet plans,
  measurements, and assigned-member-only access.
- Verify trainer candidates are active staff in the current tenant only and
  duplicate trainer profiles are rejected per outlet.

### CRM and communications

- Lead sources, enquiries, assignment, activities, follow-ups, conversion,
  trials, pipeline, and atomic conversion rollback.
- WhatsApp/email account connect/test/disconnect, credential encryption,
  consent, templates, campaigns, inbound webhooks, HMAC signatures, replay
  dedupe, provider routing, suppression, notification preferences, and audit.
- Test missing secrets and malformed signatures fail closed; do not silently
  accept unsigned provider requests.

### Finance, invoices, payments, inventory, and orders

- Expenses/categories, ledger entries, journal immutability, reports, invoices,
  GST calculation, PDF rendering, credit notes, payment allocation/refunds,
  Razorpay signature/event dedupe, and platform accounting separation.
- Products, SKU uniqueness, stock opening/adjustment, movement history, archive,
  low-stock behavior, outlet scope, and non-negative stock constraints.
- POS order create/list/get/complete, product/member ownership, insufficient
  stock rollback, persisted tenant-scoped idempotency key, same-key replay,
  exact-once stock decrement, audit, and cross-tenant invisibility.

### Automation, notifications, and worker

- Workflow CRUD, graph validation, publish/pause, triggers/actions/templates,
  schedules, test events, signed webhook nodes, delayed execution, retries,
  dead-letter behavior, cancellation, duplicate event suppression, and tenant
  scope on every job.
- Restart Redis/worker between relevant tests. Ensure jobs cannot run without
  `organizationId`, and retries do not duplicate external effects.

### Member PWA

- Invitation acceptance, member login/OTP, profile, card/QR, membership,
  payments/invoices, renewal checkout, attendance, classes/bookings/feedback,
  workouts/diet/progress, notifications, devices, support, referrals, logout,
  and session revocation.
- Verify member sessions cannot call staff routes, staff sessions cannot call
  member routes, and offline storage/cache contains no auth or API data.

## Security and database proof

- Inspect every tenant table for `ENABLE/FORCE ROW LEVEL SECURITY`, complete
  policies, composite tenant foreign keys, indexes, grants, and safe defaults.
- Prove runtime uses the RLS role and cannot bypass RLS. Prove platform tables
  are isolated from tenant roles and platform queries use the platform role.
- Run concurrent requests with different tenants/outlets to detect pooled
  connection GUC leakage.
- Test mass-assignment/tenant-id body smuggling, path traversal, unsafe redirects,
  CSRF/origin checks, cookie flags, refresh-token reuse, rate limits, secret
  leakage, PDF/file upload validation, and webhook replay.

## Fix workflow

For each defect:

1. Capture the smallest real-browser/API reproduction and the expected behavior.
2. Trace the request through BFF, client, controller, guard, service, transaction,
   RLS policy, and persistence.
3. Implement the smallest root-cause fix consistent with existing patterns.
4. Add a focused unit/integration/browser-path regression test.
5. Run the affected suite plus lint/typecheck/build as needed.
6. Review the diff for tenant scope, audit coverage, secrets, generated files,
   and unrelated changes.
7. Commit with a specific message and document the evidence.

## Production sign-off

Do not claim production ready until evidence exists for TLS/DNS, India-resident
infrastructure, ClamAV EICAR rejection, backup restore, Meta WhatsApp challenge
and signed webhook, hosted email delivery/bounce, Google OAuth, Razorpay
checkout/webhook/refund, physical attendance devices/scanners, worker recovery,
monitoring/alerts, and rollback. If a provider or infrastructure gate is not
available, mark it `BLOCKED` rather than substituting a mock result.
