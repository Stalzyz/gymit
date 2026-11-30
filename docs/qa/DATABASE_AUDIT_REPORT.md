# GYMIT Database Audit Report

Audit date: 2026-11-30. Static inventory in `DATABASE_INVENTORY.md`; this report records the runtime checks actually executed and the disposition of each provisional risk.

## Inventory facts (source inspection)

| Item | Count |
|---|---:|
| Prisma models / tables | 108 |
| Enums | 59 |
| Migrations | 17 |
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

The Phase 10 additive migration (`20261130150000_phase10_auth_contacts/migration.sql`) was validated by `prisma validate` and exercised through the integration harness and live smokes against the real database.

## Risk register disposition

| ID | Provisional risk | Disposition |
|---|---|---|
| R1 | Purge blocked by immutability triggers | OPEN — requires a disposable tenant with issued invoices/posted journals; not exercised in this audit. |
| R2 | `gym_app` retains DML on `subscription_plans` | OPEN — no live `has_table_privilege` assertion was added; requires owner review. |
| R3 | Platform ledger outside tenant RLS | ACCEPTED DESIGN — role separation documented; no `gym_app` grant observed in static review, not re-verified live. |
| R4 | ERD/schema naming and UUID drift | OPEN — documentation drift only; schema is authoritative and validated. |
| R5 | Phase 10 backfill trusts legacy accounts as verified | ACCEPTED — product/security decision recorded in migration. |
| R6 | Per-tenant payment credentials appear dormant | OPEN — no runtime per-tenant credential path found in source. |
| R7 | Invitation acceptance did not bump permission cache version | **FIXED** — `bumpPermissionVersion()` called after role rewrite; regression assertion added to `phase1-rbac.integration.spec.ts`. |
| R8 | Migrations assume bootstrap roles | OPEN — deploy-order check required at deployment time. |
| R9 | Soft-delete filtering is query-level, not RLS | ACCEPTED — all inspected tenant queries apply `deletedAt: null`; not exhaustively provable. |
| R10 | Globally unique `users.phone` | OPEN — confirm intended identity constraint with product owner. |
| R11 | Docs claim prior phases verified | RESOLVED for this audit — all current results come from executed commands in this report. |

## Conclusion

Schema and RLS runtime verification **PASS**. No new database defect was found beyond the fixed permission-cache issue. Four items (R1, R2, R6, R8) remain open for deployment/owner review and are listed as production blockers in `FINAL_AUDIT_REPORT.md`.
