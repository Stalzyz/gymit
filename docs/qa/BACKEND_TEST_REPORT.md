# GYMIT Backend Test Report

Audit date: 2026-11-30. Evidence: `corepack pnpm check`, direct Vitest runs, Prisma validation, RLS verification, four production builds, live smoke scripts and a bounded load test. All commands were executed; no result is inferred from documentation.

## Executed suites and commands

| Command | Result |
|---|---|
| `corepack pnpm check` | exit 0 |
| `corepack pnpm --filter @gym-saas/api exec vitest run` | 30 files / 163 tests passed |
| package tests: api-client | 6 passed |
| package tests: config | 4 passed |
| package tests: validation | 8 passed |
| app tests: member-pwa | 2 passed |
| app tests: worker | 2 passed |
| `corepack pnpm --filter @gym-saas/api build` | exit 0 |
| `corepack pnpm --filter @gym-saas/worker build` | exit 0 |
| `corepack pnpm --filter @gym-saas/admin build` | exit 0 |
| `corepack pnpm --filter @gym-saas/member-pwa build` | exit 0 |
| `corepack pnpm prisma:validate` | exit 0 — schema valid |
| `corepack pnpm db:verify` | exit 0 — tenant isolation SQL passed |
| `corepack pnpm smoke:phase2 … phase8` | 7/7 scripts, 623 assertions |
| `corepack pnpm smoke:phase9` | 6/6 checks |
| bounded `/health` load test | 98/98 requests, 0 errors, 19.56 req/s, p95 9.39 ms |

**Total executed tests: 185** (163 API + 6 api-client + 4 config + 8 validation + 2 member-pwa + 2 worker), **0 failed**. Test files with tests: 35. Packages with no test files: `permissions`, `types`, `ui`.

## Backend behaviors covered

- Multi-tenancy: session-derived `organizationId`, outlet scoping, cross-tenant 404s, 21-case leak matrix, raw Prisma RLS assertions.
- Auth: Argon2id hashing, verification-first registration, email OTP (hashed Redis challenges, 5-min expiry, 5 attempts, 60-s resend, single-use, rate limited, audited), refresh rotation and reuse detection, logout/logout-all, platform TOTP MFA.
- RBAC: 47 permission keys, 4 role presets, role assignment enforcement, no client role claim accepted.
- Domain modules: members, plans, memberships, attendance/QR/devices, fitness trainers/classes/plans, automation workflows/executions, CRM/enquiries, finance/invoices/payments, notifications, email/WhatsApp integrations, member portal.
- Infrastructure: global exception filter, CSRF, upload validation, ClamAV client contract, health/metrics.

## Bugs found and fixed during backend retest

1. **P1 mail stub drift** — shared stub now implements every `MailService` method; parity spec added.
2. **P1 unverified invitees** — invitation acceptance sets `emailVerifiedAt`; RBAC regression assertion added.
3. **P1 stale smoke auth flows** — 7 scripts now verify the throwaway identity in the local DB and perform a real login. No app-code bypass.
4. **P3 stale/ill-scoped automation notice** — success message now reports the freshly loaded execution count via a lazily evaluated callback; TypeScript build verifies the fix.
5. **P3 permission cache not invalidated on invite accept** — `TenantContextService.bumpPermissionVersion()` called after role rewrite; Redis version assertion added.

## Remaining blockers

- Worker has only a BullMQ job-contract unit test; no dedicated worker integration harness. Delayed-step restart and retry semantics are evidenced by automation integration tests, not a live worker soak.
- Real Meta WhatsApp, hosted email, Razorpay checkout/webhooks, device integrations, ClamAV EICAR and production backup restore cannot be marked PASS locally.
- No authenticated browser session was available while `AUTH_PASSWORD_LOGIN_ENABLED=false` remains the production default.

## Conclusion

Backend automated verification is **PASS** (185/185 tests, all builds, 629 live assertions). Production readiness is **BLOCKED** on external provider evidence and deployment gates.
