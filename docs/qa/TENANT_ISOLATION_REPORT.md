# GYMIT Tenant Isolation Report

Audit date: 2026-11-30. All results below come from executed commands against the local real Postgres/Redis stack; no RLS bypass or demo fixture was used.

## What was executed

| Check | Command | Result |
|---|---|---|
| RLS/policy/composite-FK/grant assertions | `corepack pnpm db:verify` | Script executed successfully. |
| Tenant leak matrix | `vitest run src/platform/tenant/leak-matrix.spec.ts` (included in final full check) | 21 tests passed. |
| RBAC + invitations + outlet/cache isolation | `vitest run src/platform/tenant/phase1-rbac.integration.spec.ts` | 4 tests passed (including new email-verification assertion). |
| Cross-tenant membership/plan checks | `memberships.integration.spec.ts` | 8 tests passed. |
| Trainer assignment isolation | `fitness.integration.spec.ts`, `leak-matrix.spec.ts` T22 | Passed after invitation verification fix. |
| Automation workflow/execution isolation | `automation.integration.spec.ts` | 8 tests passed. |
| Member portal isolation | `member-portal.integration.spec.ts` | Passed. |
| SaaS billing / platform separation | `saas-billing.integration.spec.ts` | Passed. |

## Attack paths covered by automated fixtures

- Two independent organizations created per scenario with owner/staff/member identities and random `@example.invalid` emails.
- Manipulated organization/outlet IDs, direct API requests, and resource IDs owned by another tenant.
- Member, staff, trainer, owner and platform identities attempting unauthorized reads/writes.
- Cross-tenant membership plans, member records, fitness assignments, automations, invoices/subscriptions and cached permission/outlet lists.
- Raw DB assertions through both the schema-owner and RLS-enforced Prisma clients; RLS is never disabled for route handlers.

## Findings

| ID | Severity | Finding | Status |
|---|---|---|---|
| T-01 | Info | RLS verification script passed with no failures. | PASS |
| T-02 | Info | All 21 leak-matrix cases passed in the final suite. | PASS |
| T-03 | P1 | Trainer/invitation tests initially failed because invited users were left email-unverified, masking legitimate login. Fixed; regression assertion added. | FIXED |
| T-04 | P1 | Membership suite initially failed because the shared mail stub lacked `sendEmailOtp`; registration returned 500. Fixed; parity spec added. | FIXED |
| T-05 | Info | Background job tenant context is asserted in automation/member-portal suites; real worker integration harness is a stub. | PARTIAL |
| T-06 | Info | Webhook tenant resolution is covered by signed-webhook integration tests; real provider delivery is not locally verifiable. | BLOCKED |

## Limitations

- No authenticated browser cross-tenant attempt was possible with the production gate paused.
- Connection-pool tenant leakage under sustained multi-tenant concurrency is covered only by the existing cache/concurrency test, not by a dedicated soak test.
- Platform accounting is intentionally outside tenant RLS (documented exception in `verify-tenant-isolation.sql`).

## Conclusion

Automated tenant isolation is **PASS**. Real-provider webhook tenant resolution and authenticated UI-level isolation remain **BLOCKED** pending staging credentials/sign-off.
