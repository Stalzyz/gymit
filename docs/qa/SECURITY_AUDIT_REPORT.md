# GYMIT Security Audit Report

Audit date: 2026-11-30. Evidence: executed test suites, direct source inspection, browser verification of fail-closed states, Prisma/RLS verification and live ops smoke. No production deployment was tested.

## Controls verified by execution

| Control | Evidence | Result |
|---|---|---|
| Interactive auth fail-closed | `AUTH_PASSWORD_LOGIN_ENABLED` defaults false; production templates set false; CI/test opt in true. Browser showed paused panels on all auth surfaces. | PASS |
| Password login gate first | `PasswordLoginGuard` plus `@RequireInteractiveAuth()` on OTP/Google-bearing routes; `refresh`, `logout`, `logout-all`, `me`, `member/auth/me` remain available for cleanup/probing. | PASS |
| Argon2id password hashing | `password.service.spec.ts` and auth integration suites passed. | PASS |
| Email verification mandatory | New registrations start `emailVerifiedAt = null`; login returns `403 EMAIL_VERIFICATION_REQUIRED` until verified. `auth-otp.integration.spec.ts` passed. | PASS |
| Invitation acceptance verifies email | Emailed single-use invitation token now sets `emailVerifiedAt`; regression assertion added to `phase1-rbac.integration.spec.ts`. | PASS |
| OTP security | Hashed Redis-only challenges, 5-minute expiry, 5 attempts, 60-second resend cooldown, single-use, rate limiting and audit events; `otp.service.spec.ts` + `auth-otp.integration.spec.ts` + `rate-limit.integration.spec.ts` passed. | PASS |
| Refresh rotation / reuse detection | `auth.integration.spec.ts` passed after adapting fixtures to verification-first registration. | PASS |
| Logout / logout-all / session revocation | Same suite passed all session cases. | PASS |
| MFA for platform operators | Platform OTP first factor enforces mandatory TOTP/recovery code; `super-admin/mfa` enrollment UI inspected; platform auth service paths covered by integration specs. | PASS in code/tests; browser blocked by paused auth |
| RBAC | 47 permission keys / 4 role presets; backend guards and `route-permission-coverage.spec.ts`, `phase1-rbac.integration.spec.ts` passed. No frontend role claim is accepted. | PASS |
| Tenant isolation | `leak-matrix.spec.ts` (21 cases), `db:verify`, cross-tenant membership/fitness/automation specs passed. See `TENANT_ISOLATION_REPORT.md`. | PASS |
| Uploads / ClamAV | `upload-validation.service.spec.ts` and `clamav.service.spec.ts` passed. Real EICAR scan requires deployment evidence. | PASS in code; deployment PENDING |
| Error responses | `all-exceptions.filter.spec.ts` passed; no plaintext OTP, password, token or stack trace is returned by tested flows. | PASS |
| Dependency audit | `corepack pnpm audit --audit-level=high` exited 0 with 2 moderate findings. | PASS (high/critical gate) |

## Security issues found and fixed

1. **P1 — test mail stub drift:** `MailService.sendEmailOtp` was missing from the membership harness stub, causing registration/OTP requests to return 500. Fixed with a single shared `createMailStub()` and a new parity regression spec.
2. **P1 — invited users left unverified:** Invitation acceptance created/login users without `emailVerifiedAt`, so legitimate password login returned 403. Fixed by treating the emailed single-use invitation token as proof of address control.
3. **P1 — live smokes out of sync with verification-first auth:** smoke scripts assumed registration issued cookies. Fixed to mark the throwaway identity verified in the local DB and then perform a real login. No bypass was added to application code.

## Open / blocked security evidence

- No authenticated browser security testing (role escalation, menu hiding bypass, outlet switching) was possible while interactive auth is paused and staging identities are absent.
- OWASP ZAP, Postman CLI and k6 are not installed locally. The repo provides a built-in bounded Node load tool; ZAP/Postman/k6-based scans are BLOCKED.
- Real Meta WhatsApp delivery, hosted email delivery, Razorpay live checkout/webhooks, device integration, India data residency, TLS for both hostnames, ClamAV EICAR with `CLAMAV_URL=tcp://clamav:3310`, and production-backup restore remain PENDING DEPLOYMENT and must not be reported as PASS.
- Platform Google sign-in is omitted because no shared contract exists; do not add without explicit requirement and OAuth configuration.

## Conclusion

Automated code/test controls pass. Production readiness is **BLOCKED** on deployment evidence and authenticated staging verification, not on a known bypass in the tested code paths.
