# GYMIT Frontend Test Report

Audit date: 2026-11-30. Evidence: static source inspection plus real browser navigation against production builds on `http://localhost:3000` (admin) and `http://localhost:3100` (member PWA).

## Scope executed

| Item | Count |
|---|---:|
| Frontend apps | 2 (`admin`, `member-pwa`) |
| Canonical page routes discovered | 29 (22 admin + 7 member) |
| Canonical page routes navigated in browser | 29 |
| Additional alias/redirect navigations | 11 |
| BFF proxy route handlers inspected | 3 |
| Authenticated sidebar items inspected | 12 (4 groups) |
| Preview sidebar links inspected | 12 |
| Member in-app tabs inspected | 8 |
| Literal forms inspected | 15 (8 admin + 7 member) |
| Inline confirmation dialogs inspected | 2 |
| Buttons with no callback / `href="#"` found | 0 |

## Browser evidence

| Surface | Observed result |
|---|---|
| `/`, `/preview`, `/login`, `/super-admin/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-otp`, `/super-admin/mfa` | Rendered expected public/paused surface; no protected API calls from `/preview`. |
| `/members`, `/membership-plans`, `/memberships`, `/attendance`, `/attendance/inside`, `/attendance/devices`, `/automation`, `/fitness/trainers`, `/fitness/classes`, `/fitness/workout-plans`, `/fitness/diet-plans` | Redirected to `/login?next=…` with no session. This is the expected UX gate, not an authorization claim. |
| `/super-admin` | Rendered platform shell and sign-in-required state without platform data. |
| `/app`, `/workspace`, `/trainer`, `/super-admin/dashboard` | Redirected to canonical routes as configured. |
| Member `/`, `/invite`, `/join`, `/offline`, `/member`, `/member/login`, `/member/home` | Rendered expected paused/informational/offline/alias states. |
| Member session probe | One `401` from `/api/member/api/v1/member/auth/me` with no session; expected and handled. |
| Portal dropdown | Super Admin routes to `/super-admin/login`; Admin/Staff/Trainer route to `/login`; Client routes to member origin. Verified in both apps. No role claim is sent. |

## Findings

| ID | Severity | Finding | Status |
|---|---|---|---|
| F-01 | Info | Interactive auth is fail-closed when `AUTH_PASSWORD_LOGIN_ENABLED` is false. Paused panels rendered; no password requested. | PASS |
| F-02 | Info | Protected staff routes redirect signed-out users with a safe `next` parameter. | PASS |
| F-03 | Info | Public preview is sessionless, read-only and shows placeholder metrics (`—`) with explicit "no tenant data" copy. | PASS |
| F-04 | Info | Portal chooser is navigation-only; the server resolves role/org after authentication. | PASS |
| F-05 | P3 | No `loading.tsx` / `error.tsx` / `not-found.tsx` files exist in either app; server pages use inline `ErrorState` and client managers use banners. | FIXED — added all three boundaries for the admin dashboard group and the member PWA `/member` area; both builds pass. |
| F-06 | P3 | Automation execution notice used stale pre-update state (`executions.length`). | FIXED — lazily evaluated success callback reports the freshly loaded count. |
| F-07 | P3 | Unused shared exports: `AuthRequired`, `LoadingState`, `PageHeading`; unused `PortalSelect.disabled` prop. | FIXED — `AuthRequired` and the unused prop removed; `LoadingState`/`PageHeading` now used by the new boundaries. |
| F-08 | P1 | Authenticated create/edit/delete/filter flows could not be browser-tested because interactive sign-in is intentionally paused and no staging role fixtures were supplied. | BLOCKED |

## Module status from browser evidence

- PASS: public landing, auth paused states, preview, aliases, portal chooser, member public/invite/join/offline shells.
- BLOCKED: all authenticated staff/member dashboards and mutations (requires production sign-off flag and real staging identities).
- NOT IMPLEMENTED in frontend: dedicated Settings, Inventory, Export Center, Staff management, Payments, Enquiries, CRM, Expenses, Reports, WhatsApp/Email campaign management pages. Backend APIs exist for several of these; see `MODULE_INVENTORY.md`.

## Builds

`corepack pnpm --filter @gym-saas/admin build` and `corepack pnpm --filter @gym-saas/member-pwa build` both completed successfully after the audit fixes.

## Conclusion

Public and fail-closed behavior is verified. Authenticated runtime behavior remains blocked by the deliberate production gate; backend behavior for those flows is covered in `BACKEND_TEST_REPORT.md` and `API_TEST_REPORT.md`, not by browser assertions here.
