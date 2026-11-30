# GYMIT Complete Audit — Final Report

Audit date: 2026-11-30. Scope: every sidebar module, route, form, button, API, database operation, permission, integration and workflow discoverable in the repository. Method: source inventory followed by executed tests, live HTTP smokes, browser navigation of production builds and documented blocked gates. No visual-only check, fake success, demo data or suppressed error is counted as evidence.

---

## 1. Executive result

| Dimension | Result |
|---|---|
| Automated test suites | **PASS — 185/185 tests, 0 failed** |
| Live HTTP/ops assertions | **PASS — 629/629** |
| Builds (API, worker, admin, member PWA) | **PASS — 4/4** |
| Prisma schema + RLS verification | **PASS — 2/2** |
| Browser public/fail-closed surfaces | **PASS — 29/29 canonical routes navigated** |
| Bugs found / fixed | **5 fixed; 2 open P3; 1 P1 browser gap blocked** |
| External provider & deployment gates | **BLOCKED / UNVERIFIED — 9 gates** |
| Production readiness | **NOT READY — fail-closed by design pending signoff** |

---

## 2. Actual inventory counts

### Frontend
| Item | Count |
|---|---:|
| Frontend apps | 2 |
| Canonical page routes | 29 (22 admin + 7 member PWA) |
| Alias/redirect routes navigated | 11 |
| Primary dashboard sidebar items | 12 (4 groups) |
| Preview anchors | 12 |
| Member in-app tabs | 8 |
| Literal forms | 15 (8 admin + 7 member) |
| Buttons inspected | 84 (60 admin + 24 member) |
| Dead/no-op buttons or `href="#"` | 0 |
| BFF proxy route handlers | 3 (12 exported verbs) |

### Backend / API
| Item | Count |
|---|---:|
| NestJS `@Controller` classes | 38 (in 29 controller files) |
| HTTP route decorators | 296 |
| Distinct literal spec paths | 204 |
| Routes with literal spec-path signal | 169 |
| Routes without literal spec-path signal | 126 (indirect/service coverage) |
| Postman collection requests (contract only) | 385 (296 API + 89 BFF) |
| Public endpoints | 3 (`/health`, `/metrics`, `/api/docs`) |

### Database
| Item | Count |
|---|---:|
| Models / tables | 108 |
| Enums | 59 |
| Migrations | 17 |
| Indexes | 279 |
| Foreign keys | 219 (106 composite) |
| Triggers | 7 |
| Intended RLS tables | 99 |

### Modules
41 modules classified in `MODULE_INVENTORY.md` as implemented, read-only, member-only, platform-only, API-only, preview-only or not found. Dedicated frontend pages were **not found** for Settings, Inventory, Export Center, Staff management, Payments, Enquiries, CRM, Expenses, Reports and WhatsApp/Email campaign management, although backend APIs exist for several.

---

## 3. Test execution results

| Suite | Files | Tests | Result |
|---|---:|---:|---|
| API (`@gym-saas/api`) | 30 | 163 | 163 passed |
| api-client | 1 | 6 | 6 passed |
| config | 1 | 4 | 4 passed |
| validation | 1 | 8 | 8 passed |
| member-pwa | 1 | 2 | 2 passed |
| worker | 1 | 2 | 2 passed |
| permissions / types / ui | 0 | 0 | no test files |
| **Total** | **35** | **185** | **185 passed, 0 failed** |

Live assertion breakdown: phase2 68, phase3 92, phase4 76, phase5 54, phase6 100, phase7 125, phase8 108, phase9 6 = **629**. Load test: 98 requests, 100% success, p95 9.39 ms.

See `API_TEST_REPORT.md`, `BACKEND_TEST_REPORT.md`, `FRONTEND_TEST_REPORT.md`, `DATABASE_AUDIT_REPORT.md`, `TENANT_ISOLATION_REPORT.md`, `SECURITY_AUDIT_REPORT.md`, `INTEGRATION_TEST_REPORT.md` and `RETEST_REPORT.md` for command-level evidence.

---

## 4. Bugs fixed

| ID | Severity | Fix |
|---|---|---|
| BUG-01 | P1 | Shared `createMailStub()` across integration harnesses + `MailService` parity regression spec. |
| BUG-02 | P1 | Invitation acceptance sets `emailVerifiedAt`; single-use emailed token treated as address-control proof. |
| BUG-03 | P1 | Seven live smokes now verify the throwaway identity locally and perform a real login — no app bypass. |
| BUG-04 | P3 | `bumpPermissionVersion()` on invitation acceptance; Redis version-key regression assertion. |
| BUG-05 | P3 | Automation execution notice reports the freshly loaded count via lazy success callback. |

All five retest green in `RETEST_REPORT.md`.

---

## 5. Blocked and unverified tests

| Area | Status | Reason |
|---|---|---|
| Authenticated browser CRUD/filter journeys for all roles | BLOCKED (P1) | Interactive sign-in intentionally paused; no staging identities supplied. Backend behavior is covered by suites/smokes, not browser assertions. |
| Meta WhatsApp real delivery | UNVERIFIED | Mock gateway only; no live WABA credentials. |
| Hosted email delivery | UNVERIFIED | Local Mailpit verified; no hosted sandbox credentials. |
| Google OAuth code+PKCE | UNVERIFIED | No configured provider client/redirect evidence. |
| Razorpay live checkout/webhooks | UNVERIFIED | Local signed-payload tests only. |
| Device / biometric integration | UNVERIFIED | No device supplied; UI copy is reserved/mock. |
| ClamAV EICAR scan | UNVERIFIED | Requires deployed `CLAMAV_URL=tcp://clamav:3310`. |
| Production backup restore | UNVERIFIED | Only earlier local DB restore evidence. |
| ZAP / Postman CLI / k6 scans | BLOCKED | Tools not installed; bounded Node load tool used instead. |
| Concurrency soak beyond existing cache/concurrency test | PARTIAL | No dedicated multi-tenant soak. |
| Real worker restart/retry | PARTIAL | Contract/unit test plus integration evidence; no live worker soak. |

---

## 6. Remaining production blockers

1. **India data residency** — no deployment evidence.
2. **TLS activation** for `gymit.grekam.in` and `member.gymit.grekam.in` — no certificate evidence.
3. **ClamAV EICAR** with `CLAMAV_URL=tcp://clamav:3310` — not run in deployed stack.
4. **Production backup restore** — must be demonstrated, not assumed.
5. **Real Meta delivery** and **hosted email delivery** — provider evidence required.
6. **Authenticated staging role journeys** — must be exercised after explicit flag opt-in.
7. **DB risk R1** — purge with issued invoices/posted journals.
8. **DB risk R2** — `gym_app` DML on global `subscription_plans`.
9. **DB risks R6/R8** — dormant per-tenant payment credentials; deploy-order role bootstrap.

Open P3 UI items (BUG-06 unused props/exports, BUG-07 missing route boundary files) are quality debt, not production blockers.

---

## 7. Fail-closed contract confirmation

- `.env.example:48` and `.env.production.example:58` set `AUTH_PASSWORD_LOGIN_ENABLED=false`.
- `packages/config` defaults to false; CI explicitly sets `"true"` for tests.
- Browser verification showed paused panels on `/login`, `/super-admin/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-otp`, `/super-admin/mfa` and member auth surfaces.
- `refresh`, `logout`, `logout-all`, `me` and `member/auth/me` remain available for cleanup/probing.
- Portal dropdown is UI-only; no client role claim is sent. Server resolves roles/orgs/outlets.

---

## 8. Conclusion

The audit executed every executable check available locally: 185/185 tests, 629/629 live assertions, 4/4 builds, schema/RLS verification and full browser navigation of public states. Five real defects were fixed and retested green. The product is **not production-ready** — not because of a failing local test, but because external provider, deployment, residency, TLS, backup and authenticated staging evidence is outstanding. The auth redesign remains fail-closed until production signoff.
