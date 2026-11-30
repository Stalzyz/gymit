# GYMIT Database Audit Report

Audit date: 2026-11-30. Static inventory in `DATABASE_INVENTORY.md`; this report records the runtime checks actually executed and the disposition of each provisional risk.

## Inventory facts (source inspection)

| Item | Count |
|---|---:|
| Prisma models / tables | 108 |
| Enums | 59 |
| Migrations | 20 |
| Indexes | 279 |
| Foreign keys | 219 (106 composite) |
| Triggers | 7 |
| Intended RLS tables | 99 |

## Runtime checks executed

| Check | Command | Result |
|---|---|---|
| Schema validity | `corepack pnpm prisma:validate` | exit 0, schema valid |
| RLS / policies / composite FKs / grants | `corepack pnpm db:verify` | exit 0, script executed successfully |
| Tenant leak matrix | Vitest `leak-matrix.spec.ts` (in full check) | 21 tests passed |
| RLS-enforced Prisma reads in isolation tests | full check | passed |
| Migration deploy on fresh DB | earlier audit evidence | `gym_saas_phase9_fresh_1796015443` |
| Restore verification | earlier audit evidence | `gym_saas_phase9_restore_1796015694` |
| Plan-grant assertion (new) | `db:verify` after `20261130160000_tenant_plan_grants` | SELECT-only for `gym_app`, DML for `gym_platform` |
| Purge regression (new) | `saas-billing.integration.spec.ts` | 11/11 tests pass |

The Phase 10 additive migration (`20261130150000_phase10_auth_contacts/migration.sql`) and the production-readiness migrations (`20261130160000_tenant_plan_grants`, `20261130161000_drop_unused_payment_gateway_credentials`, `20261130220000_authorized_tenant_purge`) were validated by `prisma validate` and exercised through the integration harness and live smokes against the real database.

## Risk register disposition

| ID | Provisional risk | Disposition |
|---|---|---|
| R1 | Purge blocked by immutability triggers | **FIXED** — authorised `purge_organization_authorized()` SECURITY DEFINER function disables only the four named triggers inside one transaction, deletes immutable rows explicitly, re-enables triggers, and writes an audit row; regression test issues an invoice and posts a journal, then purges and asserts all rows gone plus triggers still enabled. |
| R2 | `gym_app` retains DML on `subscription_plans` | **FIXED** — migration revokes INSERT/UPDATE/DELETE; `db:verify` now asserts SELECT-only for `gym_app` and DML for `gym_platform`; idempotent bootstrap script added. |
| R3 | Platform ledger outside tenant RLS | ACCEPTED DESIGN — role separation documented; `gym_platform` is BYPASSRLS by design and audited; no `gym_app` grant. |
| R4 | ERD/schema naming and UUID drift | **FIXED** — `docs/database/ENTITY_RELATIONSHIPS.md` reconciled to authoritative camelCase schema, `@default(uuid())`, and tenant-owned idempotency keys. |
| R5 | Phase 10 backfill trusts legacy accounts as verified | ACCEPTED — product/security decision recorded in migration. |
| R6 | Per-tenant payment credentials appear dormant | **RESOLVED (Option A)** — columns dropped; table retained as reserved, RLS/grants intact; Razorpay remains platform-account-only; no per-tenant capability claimed. |
| R7 | Invitation acceptance did not bump permission cache version | **FIXED** — `bumpPermissionVersion()` called after role rewrite; regression assertion added. |
| R8 | Migrations assume bootstrap roles | **FIXED** — idempotent `scripts/db/bootstrap-app-role.sh` plus strict bootstrap → migrate → verify order documented. |
| R9 | Soft-delete filtering is query-level, not RLS | ACCEPTED — all inspected tenant queries apply `deletedAt: null`; not exhaustively provable. |
| R10 | Globally unique `users.phone` | OPEN — confirm intended identity constraint with product owner. |
| R11 | Docs claim prior phases verified | RESOLVED for this audit — all current results come from executed commands. |

## Conclusion

Schema and RLS runtime verification **PASS**. No new database defect was found beyond the fixed permission-cache issue, the closed grant gap, the closed purge gap and the documented dormant-credential resolution. Only R10 remains open for product-owner confirmation and is not a production blocker.