# GYMIT Retest Report

Audit date: 2026-11-30. Every fix recorded in `BUG_TRACKER.md` was retested after the change. Commands below are the final executed commands and their observed results.

## Regression retests for fixed bugs

| Bug | Retest command | Before | After |
|---|---|---|---|
| BUG-01 mail stub | `vitest run src/test/mail-stub.spec.ts src/platform/tenant/phase1-rbac.integration.spec.ts`; then full `pnpm check` | memberships suite failed (500 `sendEmailOtp`) | 2 files / 5 tests passed; full API suite 163/163 |
| BUG-02 invite verification | same RBAC suite; `smoke:phase7` | invitee login 403 | `emailVerifiedAt` asserted truthy; login 200; phase7 125 assertions |
| BUG-03 smoke auth flows | `smoke:phase2` … `smoke:phase8` with local `AUTH_PASSWORD_LOGIN_ENABLED=true` | 7 scripts failed at registration | 7/7 exit 0, 623 assertions |
| BUG-04 permission cache | RBAC suite with Redis version-key assertion | no assertion | version increased after accept; suite passed |
| BUG-05 automation notice | `tsc`/`pnpm check` + admin build | `TS2304: Cannot find name 'result'` after first fix attempt | lazy callback resolves count; check + build exit 0 |

Note for BUG-05: the first fix attempt was itself caught by the TypeScript check during retest and corrected before the final green run. This is recorded as evidence that the gate works, not as a suppressed failure.

## Final retest matrix (after all fixes)

| Command | Result |
|---|---|
| `corepack pnpm check` | exit 0; 35 test files, 185 tests, 0 failures |
| `corepack pnpm --filter @gym-saas/api exec vitest run` | 30 files / 163 tests passed |
| `corepack pnpm --filter @gym-saas/api build` | exit 0 |
| `corepack pnpm --filter @gym-saas/worker build` | exit 0 |
| `corepack pnpm --filter @gym-saas/admin build` | exit 0 |
| `corepack pnpm --filter @gym-saas/member-pwa build` | exit 0 |
| `corepack pnpm prisma:validate` | exit 0 |
| `corepack pnpm db:verify` | exit 0 |
| `corepack pnpm smoke:phase2` … `phase8` | 7/7, 623 assertions |
| `corepack pnpm smoke:phase9` | 6/6 |
| `node scripts/load-test.mjs --url http://127.0.0.1:3001 --path /health --duration 5 --concurrency 4 --rps 20 --expect-status 200 --max-error-rate 0.01` | 98/98, 0 errors, p95 9.39 ms, PASS |
| `git diff --check` | no output |
| `corepack pnpm audit --audit-level=high` | exit 0 (2 moderate findings, no high/critical) |

## Local test environment note

The live API was restarted locally with `AUTH_PASSWORD_LOGIN_ENABLED=true` and local test secrets so real login/webhook paths could be exercised. This is process-local only: `.env.example`, `.env.production.example` and the config default remain `false`, and CI opts in explicitly. No production flag, fake success response or seeded data was used.

## Conclusion

All five fixed bugs retest green. No fixed bug regressed in the final full run.
