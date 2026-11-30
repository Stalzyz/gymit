# GYMIT API Test Report

Audit date: 2026-11-30. Evidence: executed Vitest suites in `apps/api`, the generated Postman collection, and 7 live HTTP smoke scripts against a real Postgres/Redis stack.

## Surface under test

| Item | Count | Source |
|---|---:|---|
| NestJS `@Controller` classes | 38 | `apps/api/src/**/*.ts` (29 controller files) |
| HTTP route decorators (`@Get/@Post/@Put/@Patch/@Delete`) | 296 | `apps/api/src/**/*.controller.ts` |
| Next.js BFF catch-all proxy files | 3 | admin auth, admin platform, member member; 12 exported verbs |
| Non-versioned public endpoints | 3 | `/health`, `/metrics`, `/api/docs` |
| Literal `/api/v1/...` paths in specs | 204 distinct | `apps/api/src/**/*.spec.ts` |
| Routes with literal spec-path signal | 169 | `API_INVENTORY.md` (source-only signal) |
| Routes without literal spec-path signal | 126 | `API_INVENTORY.md` (service/indirect coverage only) |
| Postman collection requests | 385 | `docs/qa/GYMIT.postman_collection.json` (296 API + 89 BFF) |

The Postman collection is a **contract artifact only**. Requests were not executed and no success assertion is claimed from it. Authorization notes (session cookies, CSRF/Origin, platform vs staff vs member) are in each request description.

## Executed API suites

`corepack pnpm check` (final run, exit 0) and `corepack pnpm --filter @gym-saas/api exec vitest run` (exit 0):

| Suite area | Result |
|---|---|
| API total | **30 test files / 163 tests passed, 0 failed** |
| Auth sessions (register, login, refresh rotation, reuse detection, logout, logout-all, me) | passed |
| OTP (email challenge, rate limits, attempt cap, resend cooldown, single-use, reset-by-challenge) | passed |
| Platform MFA / platform auth | passed |
| Invitations + RBAC + outlet cache isolation | passed |
| Tenant leak matrix (21 cases) | passed |
| Memberships / fitness / automation / member portal / billing / payments / notifications | passed |
| Guards, CSRF, exception filter, validation, upload validation, ClamAV client | passed |
| Mail stub parity (new regression spec) | passed |

## Live HTTP evidence

All seven legacy phase smokes were repaired to work with verification-first registration (real local DB verification + real `POST /api/v1/auth/login`; no production bypass) and then executed:

| Smoke | Exit | Assertions |
|---|---:|---:|
| `smoke:phase2` | 0 | 68 |
| `smoke:phase3` | 0 | 92 |
| `smoke:phase4` | 0 | 76 |
| `smoke:phase5` | 0 | 54 |
| `smoke:phase6` | 0 | 100 |
| `smoke:phase7` | 0 | 125 |
| `smoke:phase8` | 0 | 108 |
| `smoke:phase9` | 0 | 6 |
| **Total** | | **629** |

`smoke:phase9` additionally verified `/health` 200, `/metrics` 200, Nginx config, ClamAV service config, Grafana provisioning and `db:verify`.

## API findings

| ID | Severity | Finding | Status |
|---|---|---|---|
| A-01 | P1 | Registration/OTP returned 500 because integration harnesses used different mail stubs; `sendEmailOtp` was missing. | FIXED — shared `createMailStub()` plus parity spec. |
| A-02 | P1 | Invitation acceptance left `emailVerifiedAt` null, blocking legitimate password login. | FIXED — token possession marks email verified; regression assertion added. |
| A-03 | P1 | Seven live smokes assumed registration issued a session and failed with the new verification-first flow. | FIXED — real verify + real login per throwaway identity. |
| A-04 | P3 | Invitation acceptance rewrote role assignments without invalidating cached permissions. | FIXED — `bumpPermissionVersion()` on accept; Redis version-key regression assertion added. |
| A-05 | Info | 126 of 296 routes have no literal spec-path signal; coverage there is indirect/service-level only. | OPEN (coverage gap, not a failure). |
| A-06 | Info | Real provider delivery and webhook receipt are not verifiable locally. | BLOCKED — see `INTEGRATION_TEST_REPORT.md`. |

## Conclusion

All executed API tests pass (163/163) and all 629 live assertions pass. API production readiness remains **BLOCKED** on external provider evidence and authenticated staging validation, not on a failing local test.
