# GYMIT QA Bug Tracker

Audit date: 2026-11-30. Status reflects code committed-to-working-tree state at the end of this audit (retest evidence in `RETEST_REPORT.md`).

| ID | Sev | Area | Finding | Root cause | Fix | Status | Evidence |
|---|---|---|---|---|---|---|---|
| BUG-01 | P1 | API test harness | Registration and OTP requests returned 500 in the memberships harness. | Harnesses constructed their own `MailService` stubs; `sendEmailOtp` drifted after the auth redesign. | Single shared `createMailStub()` used by all integration harnesses; added `mail-stub.spec.ts` parity guard over `MailService.prototype`. | FIXED | 163/163 API tests pass; parity spec 1/1. |
| BUG-02 | P1 | Invitations / auth | Invited users were left email-unverified, so legitimate password login returned `403 EMAIL_VERIFICATION_REQUIRED`. | Invitation acceptance created users without `emailVerifiedAt`. | Emailed single-use token treated as proof of address control; both create/update paths set `emailVerifiedAt`. | FIXED | `phase1-rbac.integration.spec.ts` asserts `emailVerifiedAt`; login 200 in smoke 6/7. |
| BUG-03 | P1 | Live smoke scripts | All seven phase smokes failed after verification-first registration because registration no longer issues cookies. | Scripts assumed registration session cookies. | Each script verifies the throwaway user in the local DB, then performs a real `POST /api/v1/auth/login`; no app bypass or fake success. | FIXED | 7/7 smokes, 623 assertions. |
| BUG-04 | P3 | RdAC / cache | Invitation acceptance rewrote role rows without invalidating cached permissions. | Missing `bumpPermissionVersion()` after role assignment change. | Inject `TenantContextService`; bump org permission version after the transaction. | FIXED | Redis version-key assertion added; suite 5/5. |
| BUG-05 | P3 | Admin automation UI | Execution notice reported the pre-update execution count. | Success string was interpolated before `run()` executed its callback. | Lazy success callback; typecheck/build verify scoping. | FIXED | `admin build` exit 0; `pnpm check` exit 0. |
| BUG-06 | P3 | Frontend | `PortalSelect` accepted an unused `disabled` prop; `AuthRequired` export was unused. | UI cleanup deferred. | Removed unused prop/export; kept and used `LoadingState`/`PageHeading`. | FIXED | `FRONTEND_TEST_REPORT.md` F-07; both frontend builds pass. |
| BUG-07 | P3 | Frontend | No `loading.tsx` / `error.tsx` / `not-found.tsx` route boundary files. | Pre-existing design; inline error/notice states used instead. | Added all three boundaries for admin dashboard and member PWA `/member`; generic error copy only. | FIXED | `FRONTEND_TEST_REPORT.md` F-05; both frontend builds pass. |
| BUG-08 | P1 | Browser QA | Authenticated create/edit/delete/filter flows not browser-tested. | Production auth flag is intentionally false; no staging identities supplied. | Documented as blocked; backend flows covered by executed suites/smokes. | BLOCKED | `FRONTEND_TEST_REPORT.md` F-08. |
| RISK-R1 | High | DB purge | Purge may fail with issued invoices/posted journals (immutability triggers). | Cascade DELETE conflicts with triggers. | Not exercised. | OPEN | `DATABASE_AUDIT_REPORT.md`. |
| RISK-R2 | High | DB grants | `gym_app` retains DML on global `subscription_plans`. | Broad P0 grant never revoked. | Not changed; owner review required. | OPEN | `DATABASE_AUDIT_REPORT.md`. |
| RISK-R6 | Medium | Payments | Per-tenant encrypted gateway credentials appear dormant. | No runtime read/write path found. | Not changed. | OPEN | `DATABASE_AUDIT_REPORT.md`. |
| RISK-R8 | Low | Deploy | Migrations assume pre-bootstrapped DB roles. | Deploy-order dependency. | Not changed. | OPEN | `DATABASE_AUDIT_REPORT.md`. |

## Summary

- Fixed: 7 (BUG-01 … BUG-07)
- Open P3: 0
- Blocked: 1 P1 browser-authentication gap (BUG-08)
- Open database risks: R1, R2, R6, R8 — being closed in the production-readiness pass
