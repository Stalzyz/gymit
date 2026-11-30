# GYMIT Phase 1 Project Inventory

Status: Phase 1 discovery evidence only. This document records what was observed by direct
inspection of the repository. **No tests were executed for this audit and no pass/fail result is
claimed.** Existing spec files and prior evidence documents were counted/read as source evidence,
not re-run.

Method and constraints:

- Read-only inspection of source, config, and docs. The only files written for this audit are
  `docs/qa/PROJECT_INVENTORY.md` and `docs/qa/MODULE_INVENTORY.md`.
- All paths are relative to the repository root. Line numbers refer to the files as inspected.
- Route status is based on actual `page.tsx` / `route.ts` files and the code they execute, not on
  README/roadmap claims. Doc claims are explicitly labelled as claims where mentioned.
- "Not found" means no matching route file, sidebar entry, controller, or API-client namespace was
  discovered in the inspected paths. It does not assert absence from a future build artefact.

---

## 1. Repository shape

| Item | Observed value | Evidence |
| --- | --- | --- |
| Workspace name | `gym-saas` | `package.json:2` |
| Package manager | `pnpm@9.15.9` | `package.json:7`, `pnpm-workspace.yaml:1-3` |
| Node requirement | `>=22` | `package.json:10-12` |
| Workspace globs | `apps/*`, `packages/*` | `pnpm-workspace.yaml:1-3` |
| Apps | 4 (`admin`, `api`, `member-pwa`, `worker`) | `apps/` directory listing |
| Shared packages | 6 (`api-client`, `config`, `permissions`, `types`, `ui`, `validation`) | `packages/` directory listing |
| Root scripts | build/lint/typecheck/test/check, Prisma helpers, `smoke:phase2` … `smoke:phase9`, `load:test`, `platform:bootstrap` | `package.json:15-43` |
| CI | single workflow `ci.yml` plus `dependabot.yml` | `.github/workflows/ci.yml`, `.github/dependabot.yml` |

---

## 2. Apps and packages

| Package / app | Path | Observed role | Key evidence |
| --- | --- | --- | --- |
| `@gym-saas/admin` | `apps/admin/` | Next.js staff/admin app: public landing, auth flows, read-only dashboard list pages, interactive client builders, platform console, two BFF proxies | `apps/admin/package.json`, `apps/admin/app-paths` tree; `apps/admin/app/(dashboard)/layout.tsx:11-17`; `apps/admin/app/api/auth/[...path]/route.ts:14-33`; `apps/admin/app/api/platform/[...path]/route.ts:11-21` |
| `@gym-saas/api` | `apps/api/` | NestJS modular monolith; 29 controllers, tenant guards, Prisma schema with 17 migrations | `apps/api/src/**/*.controller.ts`; `apps/api/prisma/migrations/*/migration.sql` |
| `@gym-saas/member-pwa` | `apps/member-pwa/` | Next.js member PWA: root login/home, invite, join, offline, 3 redirect aliases, member BFF proxy | `apps/member-pwa/app/**/page.tsx`; `apps/member-pwa/app/api/member/[...path]/route.ts:10-25` |
| `@gym-saas/worker` | `apps/worker/` | BullMQ worker on `QUEUE_NAMES.domainEvents`; tenant-scoped ack **stub** | `apps/worker/src/main.ts:11-21`, `apps/worker/src/main.ts:18` |
| `@gym-saas/api-client` | `packages/api-client/` | Typed fetch client; 24 namespaces; used by both frontends | `packages/api-client/src/index.ts:385-395` and namespace lines in §5 |
| `@gym-saas/config` | `packages/config/` | Zod env contract; boolean flags fail closed | `packages/config/src/index.ts:8-12`, `packages/config/src/index.ts:14-26` |
| `@gym-saas/permissions` | `packages/permissions/` | 47 canonical permission keys and 4 system role presets | `packages/permissions/src/index.ts:4-20`, `packages/permissions/src/index.ts:58-63` |
| `@gym-saas/types` | `packages/types/` | Shared domain view types; includes `QUEUE_NAMES` | `packages/types/src/index.ts:129` |
| `@gym-saas/ui` | `packages/ui/` | Only `cn` and `formatMoney`; no component library | `packages/ui/src/index.ts:1-6` |
| `@gym-saas/validation` | `packages/validation/` | Shared validation helpers (source only; no frontend import observed) | `packages/validation/src/` |

Notable integration detail: `@gym-saas/ui` is declared/transpiled but **not imported by any app TS/TSX file**
(`grep '@gym-saas/ui'` matches only `apps/admin/package.json:16` and `apps/admin/next.config.ts:4`).
`@gym-saas/permissions` is imported only by backend files
(`apps/api/src/platform/platform-auth/platform-auth.service.ts:8`,
`apps/api/src/modules/roles/roles.service.ts:8`); no frontend import was found.

---

## 3. Frontend route inventory

### 3.1 Admin app routes (`apps/admin/app`)

22 `page.tsx` files and 2 `route.ts` files were found. Route groups such as `(dashboard)` do not
appear in the URL.

| URL | File | Kind / gating | Observed behaviour and evidence |
| --- | --- | --- | --- |
| `/` | `apps/admin/app/page.tsx:9` | Public landing; `force-dynamic` line 7 | Signed-out copy explicitly says password sign-in is paused (`apps/admin/app/page.tsx:24-50`); health probe via `api.get<HealthStatus>('/health')` line 16; signed-in cards link only `/members`, `/membership-plans`, `/attendance` (`apps/admin/app/page.tsx:176-180`). |
| `/login` | `apps/admin/app/login/page.tsx:8` | Public auth page | Redirects an existing session (`apps/admin/app/login/page.tsx:15`); passes `passwordLoginEnabled()` at line 21; form at `apps/admin/app/login/login-form.tsx`. |
| `/register` | `apps/admin/app/register/page.tsx:7` | Public auth page | Real form only when `passwordLoginEnabled()`; otherwise `AuthFlowPaused` (`apps/admin/app/register/page.tsx:8-11`). |
| `/forgot-password` | `apps/admin/app/forgot-password/page.tsx:7` | Public auth page | Same flag gate at lines 8-11. |
| `/reset-password` | `apps/admin/app/reset-password/page.tsx:9` | Public auth page | Flag gate at lines 15-20; token/challenge query params. |
| `/verify-otp` | `apps/admin/app/verify-otp/page.tsx:7` | Public auth page | Inverted gate: pauses when flag disabled (`apps/admin/app/verify-otp/page.tsx:12-14`). |
| `/preview` | `apps/admin/app/preview/page.tsx:33` with `apps/admin/app/preview/layout.tsx:45` | Public, read-only UI preview | Explicitly "No session · no organization · no tenant data" (`apps/admin/app/preview/layout.tsx:93-95`); `METRICS` are literal `'—'` (`apps/admin/app/preview/page.tsx:3-8`); `SECTIONS` are static descriptive copy (`apps/admin/app/preview/page.tsx:10-22`); no protected API call. |
| `/super-admin/login` | `apps/admin/app/super-admin/login/page.tsx:6` | Public platform sign-in | Passes `passwordLoginEnabled()` at line 14; form at `apps/admin/app/super-admin/login/login-form.tsx:62-66`. |
| `/super-admin/mfa` | `apps/admin/app/super-admin/mfa/page.tsx:5` | Public platform MFA page | Renders `SuperAdminMfaForm` at line 6. |
| `/super-admin` | `apps/admin/app/super-admin/page.tsx:77` | Platform session gated inside page | Seven read-only sections loaded via `api.platform.*` at `apps/admin/app/super-admin/page.tsx:79-109`; in-page jump links at `apps/admin/app/super-admin/page.tsx:201-207`; no platform mutation UI found. |
| `/member` | `apps/admin/app/member/page.tsx:6` | Alias only | `redirect(process.env.MEMBER_WEB_BASE_URL ?? 'http://localhost:3100')` at `apps/admin/app/member/page.tsx:7`. |
| `/api/auth/[...path]` | `apps/admin/app/api/auth/[...path]/route.ts` | BFF catch-all | Allowlist `ALLOWED_PATHS` at lines 14-25 and exact OTP/Google paths at lines 28-33; unknown path returns 404 at lines 53-59. |
| `/api/platform/[...path]` | `apps/admin/app/api/platform/[...path]/route.ts` | BFF catch-all | `ALLOWED_PREFIXES = ['super-admin/', 'billing/', 'auth/mfa/']` line 11; exact paths lines 14-21. |
| `(dashboard)` layout | `apps/admin/app/(dashboard)/layout.tsx:11` | Route-group gate for all dashboard pages | `getStaffSession()` line 12; redirect to `/login?next=…` lines 13-17; renders `DashboardNav` line 35; extra `/super-admin` shortcut lines 82-91. |

Authenticated staff pages (11 pages inside the `(dashboard)` group):

| URL | File | Data behaviour | Evidence |
| --- | --- | --- | --- |
| `/members` | `apps/admin/app/(dashboard)/members/page.tsx:7` | Server-rendered read-only list | `serverApi()` line 8; `api.members.list({ limit: 100 })` line 14; no mutation UI in this file. |
| `/membership-plans` | `apps/admin/app/(dashboard)/membership-plans/page.tsx:7` | Read-only list | `serverApi()` line 8; `api.membershipPlans.list()` line 13. |
| `/memberships` | `apps/admin/app/(dashboard)/memberships/page.tsx:7` | Read-only list | `serverApi()` line 8; `api.memberships.list({ limit: 100 })` line 14. |
| `/attendance` | `apps/admin/app/(dashboard)/attendance/page.tsx:7` | Read-only list | `serverApi()` line 8; `api.attendance.today()` line 13. |
| `/attendance/inside` | `apps/admin/app/(dashboard)/attendance/inside/page.tsx:7` | Read-only list | `serverApi()` line 8; `api.attendance.inside()` line 13. |
| `/attendance/devices` | `apps/admin/app/(dashboard)/attendance/devices/page.tsx:7` | Read-only list | `api.attendance.devices.list()` line 13; copy says only the mock provider is enabled (line 21). |
| `/fitness/trainers` | `apps/admin/app/(dashboard)/fitness/trainers/page.tsx:7` | List + interactive builder | `serverApi()` line 8; `api.fitness.trainers.list()` line 15; renders `TrainerBuilder` line 31. Builder mutations at `trainer-builder.tsx:101,111,123,132,143,160,168-169`. |
| `/fitness/classes` | `apps/admin/app/(dashboard)/fitness/classes/page.tsx:7` | List + interactive manager | `api.fitness.classes.list()` line 16; renders `ClassManager` line 37. Mutations at `class-manager.tsx:89,100,109`. |
| `/fitness/workout-plans` | `apps/admin/app/(dashboard)/fitness/workout-plans/page.tsx:7` | List + interactive manager | `api.fitness.workoutPlans.list()` line 15; renders `WorkoutPlanManager` line 31. Mutations at `workout-plan-manager.tsx:71,92,111`. |
| `/fitness/diet-plans` | `apps/admin/app/(dashboard)/fitness/diet-plans/page.tsx:7` | List + interactive manager | `api.fitness.dietPlans.list()` line 14; renders `DietPlanManager` line 25. Mutations at `diet-plan-manager.tsx:68,87,99`. |
| `/automation` | `apps/admin/app/(dashboard)/automation/page.tsx:6` | List + interactive builder | `api.automation.workflows()` line 8; renders `AutomationBuilder` line 17. Mutations at `automation-builder.tsx:152,162,399,409,419,429,439`. |

All five client builders call `createApiClient({ baseUrl: '' })` (e.g.
`apps/admin/app/(dashboard)/automation/automation-builder.tsx:51`) so they use same-origin BFF/fetch
rather than a hard-coded backend origin. Server components use `serverApi()`
(`apps/admin/lib/api.ts:9-14`), which forwards the browser cookie to `API_BASE_URL`.

### 3.2 Member PWA routes (`apps/member-pwa/app`)

7 `page.tsx` files and 1 `route.ts` file were found.

| URL | File | Kind / behaviour |
| --- | --- | --- |
| `/` | `apps/member-pwa/app/page.tsx:7` | Canonical login + signed-in member home; `passwordLoginEnabled()` at line 15; renders `MemberApp` (`apps/member-pwa/app/member-app.tsx`). |
| `/invite` | `apps/member-pwa/app/invite/page.tsx:7` | Staff-issued invitation form with flag gate (`apps/member-pwa/app/invite/invite-form.tsx:22-24,97`). |
| `/join` | `apps/member-pwa/app/join/page.tsx:11` | Referral-code acknowledgement page; explicitly not an invitation token (`apps/member-pwa/app/join/page.tsx:6-10`). |
| `/offline` | `apps/member-pwa/app/offline/page.tsx:1` | Static offline message; no data access. |
| `/member` | `apps/member-pwa/app/member/page.tsx:6` | Alias → `/` at line 7. |
| `/member/login` | `apps/member-pwa/app/member/login/page.tsx:6` | Alias → `/` at line 7. |
| `/member/home` | `apps/member-pwa/app/member/home/page.tsx:6` | Alias → `/` at line 7. |
| `/api/member/[...path]` | `apps/member-pwa/app/api/member/[...path]/route.ts` | Member BFF catch-all; prefixes at lines 10-14, exact auth paths lines 17-25, 404 guard lines 44-51. |

Member home is a single client component with 8 tabs declared at
`apps/member-pwa/app/member-app.tsx:27-39`: Card, Attendance, Payments, Fitness, Alerts, Support,
Referrals, Devices. These are in-component tabs, not routes. Each panel calls `api.member.*`;
observed calls include `card/profile` (line 627), `qr` (669), `renewalCheckout` (690),
`updateProfile` (699), `payments/invoices` (865), `workouts/diet/progress/classes` (908),
`bookClass` (920), `createSupport` (1005), `createReferral` (1053), `registerDevice` (1116),
`revokeDevice` (1125).

### 3.3 Routes not linked in the authenticated sidebar

Every sidebar item resolves to an existing page (12/12). Routes deliberately outside the sidebar:

- `/`, `/preview`, `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-otp` —
  public surfaces; `/register`, `/forgot-password`, `/reset-password`, `/verify-otp` are flag-gated.
- `/super-admin/login`, `/super-admin/mfa` — platform auth surfaces; `/super-admin` **is** a sidebar
  item and also appears as a layout shortcut.
- `/member` (admin) — redirect alias to the PWA origin.
- `/api/auth/[...path]`, `/api/platform/[...path]`, `/api/member/[...path]` — BFF handlers, not pages.

---

## 4. Navigation source of truth

### 4.1 Authenticated staff sidebar (`apps/admin/components/dashboard-nav.tsx`)

This is the source of truth for the signed-in staff sidebar. The group/item model is declared at
`apps/admin/components/dashboard-nav.tsx:6-7`, data at lines 9-42, active-state logic at lines
44-55, and rendering at lines 57-91. It is mounted only by the `(dashboard)` layout at
`apps/admin/app/(dashboard)/layout.tsx:5,35`.

| # | Group | Label | href | Exact line |
| --- | --- | --- | --- | --- |
| 1 | Membership | Members | `/members` | `apps/admin/components/dashboard-nav.tsx:13` |
| 2 | Membership | Plans | `/membership-plans` | `apps/admin/components/dashboard-nav.tsx:14` |
| 3 | Membership | Memberships | `/memberships` | `apps/admin/components/dashboard-nav.tsx:15` |
| 4 | Operations | Attendance | `/attendance` | `apps/admin/components/dashboard-nav.tsx:21` |
| 5 | Operations | Inside now | `/attendance/inside` | `apps/admin/components/dashboard-nav.tsx:22` |
| 6 | Operations | Devices | `/attendance/devices` | `apps/admin/components/dashboard-nav.tsx:23` |
| 7 | Fitness | Trainers | `/fitness/trainers` | `apps/admin/components/dashboard-nav.tsx:29` |
| 8 | Fitness | Classes | `/fitness/classes` | `apps/admin/components/dashboard-nav.tsx:30` |
| 9 | Fitness | Workout plans | `/fitness/workout-plans` | `apps/admin/components/dashboard-nav.tsx:31` |
| 10 | Fitness | Diet plans | `/fitness/diet-plans` | `apps/admin/components/dashboard-nav.tsx:32` |
| 11 | System | Automation | `/automation` | `apps/admin/components/dashboard-nav.tsx:38` |
| 12 | System | Platform admin | `/super-admin` | `apps/admin/components/dashboard-nav.tsx:39` |

Totals: **4 groups / 12 items**, no nested submenu arrays and no collapsible groups. There are no
sidebar items for Payments, Enquiries, CRM, Expenses, Outlets, Staff, Finance, Reports, Export
Center, Settings, WhatsApp, Email, WhatsApp Inbox, Email Campaigns, Notifications, Subscription,
Inventory, or a dedicated member portal page.

Gating:

- The nav item type contains only `href` and `label` (`dashboard-nav.tsx:6`); there is no
  permission field, no role check, and no `PERMISSIONS` import anywhere in `apps/admin`.
- Gating is route-group-wide: `getStaffSession()` in
  `apps/admin/app/(dashboard)/layout.tsx:12` with redirect at lines 13-17. `/super-admin` is inside
  the group as well but performs its own platform-session check in the page.
- `apps/admin/proxy.ts:8-21,31-35` performs a cookie-presence redirect for signed-out staff and is
  explicitly documented as UX-only, not an authorization layer (lines 3-7).

### 4.2 Preview-only navigation (`apps/admin/app/preview/layout.tsx`)

A separate, duplicate nav exists for the public preview. It mirrors the same 12 labels but uses
`/preview#…` anchors instead of real routes, except item 12 which points to `/super-admin/login`.

| # | Group | Label | href | Exact line |
| --- | --- | --- | --- | --- |
| 1 | Membership | Members | `/preview#members` | `apps/admin/app/preview/layout.tsx:8` |
| 2 | Membership | Plans | `/preview#plans` | `apps/admin/app/preview/layout.tsx:9` |
| 3 | Membership | Memberships | `/preview#memberships` | `apps/admin/app/preview/layout.tsx:10` |
| 4 | Operations | Attendance | `/preview#attendance` | `apps/admin/app/preview/layout.tsx:16` |
| 5 | Operations | Inside now | `/preview#inside-now` | `apps/admin/app/preview/layout.tsx:17` |
| 6 | Operations | Devices | `/preview#devices` | `apps/admin/app/preview/layout.tsx:18` |
| 7 | Fitness | Trainers | `/preview#trainers` | `apps/admin/app/preview/layout.tsx:24` |
| 8 | Fitness | Classes | `/preview#classes` | `apps/admin/app/preview/layout.tsx:25` |
| 9 | Fitness | Workout plans | `/preview#workout-plans` | `apps/admin/app/preview/layout.tsx:26` |
| 10 | Fitness | Diet plans | `/preview#diet-plans` | `apps/admin/app/preview/layout.tsx:27` |
| 11 | System | Automation | `/preview#automation` | `apps/admin/app/preview/layout.tsx:33` |
| 12 | System | Platform admin | `/super-admin/login` | `apps/admin/app/preview/layout.tsx:34` |

The preview layout states that no session is created, no protected API is called, and no tenant data
is rendered (`apps/admin/app/preview/layout.tsx:39-44`). It is **not** a second staff navigation
source of truth; it is a static marketing/read-only surface.

### 4.3 Other navigation surfaces

- Signed-out landing CTA: `/preview`, `/login`, `/super-admin/login`
  (`apps/admin/app/page.tsx:53-72`).
- Signed-in landing cards: `/members`, `/membership-plans`, `/attendance`
  (`apps/admin/app/page.tsx:176-180`); member card points at `MEMBER_WEB_BASE_URL`
  (`apps/admin/app/page.tsx:89-93`).
- Dashboard "Shortcuts" panel adds a second `/super-admin` link
  (`apps/admin/app/(dashboard)/layout.tsx:82-91`).
- Platform console in-page jump links: `#organizations`, `#billing-plans`, `#coupons`,
  `#subscriptions`, `#invoices`, `#revenue`, `#audit-logs`
  (`apps/admin/app/super-admin/page.tsx:201-207`).
- Member PWA tabs are component state, not URL routes (`apps/member-pwa/app/member-app.tsx:27-39`).

---

## 5. Backend surface

### 5.1 NestJS controllers by root

29 `*.controller.ts` files were found under `apps/api/src`. Endpoint decorator counts are literal
counts of `@Get/@Post/@Patch/@Put/@Delete` occurrences (296 total), including multiple
`@Controller` declarations in a single file.

| Root(s) | File | Endpoints |
| --- | --- | --- |
| `fitness` | `apps/api/src/modules/fitness/fitness.controller.ts:40` | 37 |
| `super-admin`, `billing`, `webhooks/razorpay/platform` | `apps/api/src/platform/saas-billing/saas-billing.controller.ts:40,232,250` | 25 |
| `member` | `apps/api/src/modules/member-portal/member-portal.controller.ts:46` | 22 |
| `automation` | `apps/api/src/modules/automation/automation.controller.ts:44` | 22 |
| `lead-sources`, `enquiries`, `crm`, `trials` | `apps/api/src/modules/crm/crm.controller.ts:24,41,137,170` | 20 |
| `attendance` | `apps/api/src/modules/attendance/attendance.controller.ts:19` | 17 |
| `integrations/whatsapp`, `whatsapp` | `apps/api/src/modules/whatsapp/whatsapp.controller.ts:42,72` | 16 |
| `members` | `apps/api/src/modules/members/members.controller.ts:20` | 15 |
| `auth` | `apps/api/src/platform/auth/auth.controller.ts:29` | 12 |
| `integrations/email`, `email` | `apps/api/src/modules/email/email.controller.ts:39,69` | 12 |
| `super-admin` | `apps/api/src/platform/platform-auth/platform.controller.ts:40` | 11 |
| `member/auth` | `apps/api/src/modules/member-portal/member-auth.controller.ts:36` | 11 |
| (root; `finance/*`, `expenses*`) | `apps/api/src/modules/finance/finance.controller.ts:15` | 10 |
| `memberships` | `apps/api/src/modules/memberships/memberships.controller.ts:14` | 8 |
| `payments`, `webhooks` | `apps/api/src/modules/payments/payments.controller.ts:41,87` | 7 |
| `invoices` | `apps/api/src/modules/payments/invoices.controller.ts:12` | 7 |
| `notifications` | `apps/api/src/modules/notifications/notifications.controller.ts:35` | 7 |
| `membership-plans` | `apps/api/src/modules/membership-plans/membership-plans.controller.ts:12` | 7 |
| `auth` (OTP) | `apps/api/src/platform/auth/auth-otp.controller.ts:18` | 6 |
| `roles`, `permissions` | `apps/api/src/modules/roles/roles.controller.ts:8,41` | 5 |
| `outlets` | `apps/api/src/modules/outlets/outlets.controller.ts:11` | 4 |
| `organizations` | `apps/api/src/modules/organizations/organizations.controller.ts:11` | 4 |
| `webhooks/meta` | `apps/api/src/modules/whatsapp/meta-webhook.controller.ts:8` | 2 |
| `members` (member-membership views) | `apps/api/src/modules/memberships/member-memberships.controller.ts:8` | 2 |
| `member-invitations` | `apps/api/src/modules/member-portal/member-invitation.controller.ts:16` | 2 |
| `invitations` | `apps/api/src/modules/invitations/invitations.controller.ts:13` | 2 |
| `metrics` | `apps/api/src/platform/metrics/metrics.controller.ts:13` | 1 |
| `health` | `apps/api/src/platform/health/health.controller.ts:7` | 1 |
| `webhooks/email` | `apps/api/src/modules/email/email-webhook.controller.ts:7` | 1 |

Representative permission gating: `apps/api/src/modules/members/members.controller.ts:24-34`
(`members.view`, `members.create`, plus `@RequireLimit('members')`), and
`apps/api/src/modules/attendance/attendance.controller.ts:24-137` (`attendance.view`,
`attendance.checkin`, `attendance.checkout`). The frontend never consumes the 47 permission keys.

Endpoint decorator totals: `@Get` 121, `@Post` 146, `@Patch` 19, `@Put` 3, `@Delete` 7 = **296**.

Other backend counts: 57 `*.service.ts`, 17 module files under `apps/api/src/modules`, 19 module
files under `apps/api/src/platform`, 17 domain directories under `apps/api/src/modules`, 18
platform directories under `apps/api/src/platform`, 17 Prisma migrations, 29 `*.spec.ts` files under
`apps/api/src` (34 spec files repository-wide).

### 5.2 Typed API client and observed UI usage

24 namespaces exist in `packages/api-client/src/index.ts` (namespace start lines):

`auth` 477, `organizations` 515, `outlets` 526, `roles` 541, `invitations` 554, `members` 564,
`membershipPlans` 599, `memberships` 616, `attendance` 636, `enquiries` 679, `crm` 703,
`invoices` 719, `payments` 735, `finance` 749, `fitness` 766, `integrations` 858, `whatsapp` 877,
`email` 922, `notifications` 957, `automation` 978, `memberAuth` 1072, `member` 1099,
`billing` 1144, `platform` 1158.

Observed namespace usage in frontend TSX/TS (occurrence counts):

| Surface | Namespaces actually called |
| --- | --- |
| Admin | `api.fitness` (31), `api.automation` (12), `api.platform` (7), `api.members` (5), `api.attendance` (3), `api.outlets` (2), `api.memberships` (1), `api.membershipPlans` (1), one raw `api.get<HealthStatus>` (1) |
| Member PWA | `api.member` (21), `api.memberAuth` (9) |

No frontend call was found for `api.enquiries`, `api.crm`, `api.invoices`, `api.payments`,
`api.finance`, `api.integrations`, `api.whatsapp`, `api.email`, `api.notifications`, `api.billing`,
`api.roles`, `api.invitations`, or `api.organizations`. No `inventory` namespace exists in the client.

### 5.3 Worker and job surface

- `apps/worker/src/main.ts:11-21`: BullMQ `Queue` and `Worker` on `QUEUE_NAMES.domainEvents`,
  concurrency 5; tenant attribution is enforced at lines 15-17.
- `apps/worker/src/main.ts:18`: `// Phase 5 replaces this stub with the workflow trigger matcher.`
  The processor body only writes an ack line (line 19). **Worker behaviour is a stub.**
- `apps/worker/src/job-contract.ts:1-12`: `TenantJobData` with `organizationId` and
  `hasTenantScope()` runtime check.
- `apps/worker/src/job-contract.spec.ts` exists; no worker integration harness was found.
- Distinct from the standalone worker: `apps/api/src/modules/automation/automation-queue.service.ts:30-31`
  is an API-hosted `AutomationQueueService` that imports BullMQ `Queue`/`Worker` (lines 4-5) and is
  registered in `apps/api/src/modules/automation/automation.module.ts:7,16`. It handles automation
  execution scheduling; it is not the domain-event worker stub above.
- `packages/types/src/index.ts:129` defines `QUEUE_NAMES`.

---

## 6. Infrastructure and deployment config

| Area | Observed config | Evidence |
| --- | --- | --- |
| Compose services | 14 services: `postgres`, `redis`, `s3mock`, `mailpit`, `api`, `worker`, `admin`, `member-pwa`, `nginx`, `clamav`, `prometheus`, `blackbox-exporter`, `alertmanager`, `grafana` | `docker-compose.yml:8,31,47,66,83,114,135,163,194,217,238,263,279,297`; app services use `profiles: ["prod"]` e.g. lines 84,115,136,164 |
| Compose volumes | 8 named volumes | `docker-compose.yml:322-328` |
| Container builds | `Dockerfile` for each of `apps/api`, `apps/admin`, `apps/member-pwa`, `apps/worker` | `find . -name 'Dockerfile*'` |
| Nginx | upstreams for API/admin/member; routes for `/health`, `/metrics`, `/api/member/`, `/api/platform/` and further proxy locations | `infrastructure/docker/nginx/conf.d/00-upstreams.conf:1,6,11`; `infrastructure/docker/nginx/conf.d/default.conf:12-35` |
| Supporting infra | Postgres role init, Prometheus alerts/blackbox config, Alertmanager, Grafana datasource/dashboard, ClamAV config, TLS example | `infrastructure/docker/**` file listing |
| Env templates | `.env.example`, `.env.production.example`, `.env.grafana.example` | root listing; `AUTH_PASSWORD_LOGIN_ENABLED=false` at `.env.example:48` |
| Env contract | `WEB_BASE_URL`, `MEMBER_WEB_BASE_URL`, `AUTH_PASSWORD_LOGIN_ENABLED` etc.; boolean flag defaults to false | `packages/config/src/index.ts:8-12,21-26,43` |
| Auth availability helper | `passwordLoginEnabled()` mirrors the flag for UI | `apps/admin/lib/auth-availability.ts:2-4`, `apps/member-pwa/lib/auth-availability.ts:2-4`; backend backstop `apps/api/src/platform/access-control/password-login.guard.ts:11-19` |
| CI | `.github/workflows/ci.yml`; build/typecheck/lint/test scripts | root scripts `package.json:15-27` |
| Operational scripts | `scripts/dev-tools.mjs`, `with-env.mjs`, `verify-tenant-isolation.sql`, `load-test.mjs`, `phase2`…`phase9` smoke scripts | `scripts/` listing; root script aliases `package.json:34-43` |
| Existing docs | `docs/api`, `docs/architecture`, `docs/database`, `docs/development`, `docs/runbooks`, `docs/security`, plus `docs/qa/TESTING_STRATEGY.md` | `find docs -type f` |

---

## 7. Reusable components, forms, and interaction audit

### 7.1 Shared components

| Component | Path / line | Observed reuse |
| --- | --- | --- |
| `DashboardNav` | `apps/admin/components/dashboard-nav.tsx:50` | 1 mount: `(dashboard)/layout.tsx:35`. No permission gating. |
| `PortalSelect` | `apps/admin/components/portal-select.tsx:18` | Used in auth flows (2 non-definition references). Role/permission selection is resolved by the API (`portal-select.tsx:5`, `:61`). |
| `AuthShell`, `AuthHelpCard`, `AuthFlowPaused`, `PasswordLoginPaused`, `AuthNotice`, `AuthError`, `AuthDivider`, `AuthOutlineButton`, `GoogleSignInButton` | `apps/admin/components/auth-shell.tsx:10,64,89,169,265,287,295,305,332` | Used across staff/platform auth flows. |
| `SignOutButton`, `SignOutEverywhereButton`, `PlatformSignOutButton` | `apps/admin/components/session-actions.tsx:106,117,131` | Used in dashboard layout/platform auth. `session-actions.tsx:64` is an `alertdialog`. |
| `ErrorState`, `EmptyState`, `LoadingState`, `PageHeading`, `AuthRequired` | `apps/admin/components/state-views.tsx:8,26,39,47,51` | `ErrorState` (6 files) and `EmptyState` (6 files) are reused; `LoadingState` and `PageHeading` were not found outside their definition; `AuthRequired` was not found outside its definition. |
| `cn`, `formatMoney` | `packages/ui/src/index.ts:2,5` | Not imported by app code (see §2). |
| Client builders/managers | `automation-builder.tsx:50`, `trainer-builder.tsx`, `class-manager.tsx`, `workout-plan-manager.tsx`, `diet-plan-manager.tsx` | One per interactive dashboard module; real API mutations listed in §3.1. |

### 7.2 Forms and dialogs

9 TSX files contain `<form>`: 7 admin auth form files, `apps/member-pwa/app/invite/invite-form.tsx`,
and `apps/member-pwa/app/member-app.tsx` (6 inline forms at lines 354, 426, 449, 804, 1017, 1064).
Every `<form>` occurrence has an `onSubmit` handler; no form without a submit handler was found.

`onSubmit` count by file: `verify-otp-form.tsx` 2; `register-form.tsx` 1; `super-admin/mfa/mfa-form.tsx` 1;
`super-admin/login/login-form.tsx` 1; `forgot-password-form.tsx` 1; `reset-password-form.tsx` 1;
`login-form.tsx` 1; `member-app.tsx` 6; `invite-form.tsx` 1.

Dialogs are limited to two `role="alertdialog"` usages:
`apps/admin/components/session-actions.tsx:64` (sign-out everywhere confirmation) and
`apps/member-pwa/app/member-app.tsx:531`. No `<dialog>` or reusable modal component was found.

Button audit: a scan of all admin/PWA TSX for `<button>` tags lacking `onClick`, `type="submit"`, or
an enclosing `onSubmit` found **no matches**; no placeholder/no-callback buttons were observed in
those source files. Preview sections use `<article>` cards, not buttons
(`apps/admin/app/preview/page.tsx:46-67`).

### 7.3 Hardcoded / demo / mock data observed

| Location | Evidence | Classification |
| --- | --- | --- |
| `apps/admin/app/preview/layout.tsx:4-37`, `apps/admin/app/preview/page.tsx:3-29` | Static metric labels with `'—'` values and static section descriptions | Intentional preview copy; no tenant data |
| `apps/admin/app/(dashboard)/automation/automation-builder.tsx:22-40` | Default node configs: `member@example.com` (lines 27,31), `+919999999999` (29), `https://example.com/hook` (37), `amountPaise: 1000` (35) | Hardcoded example values pre-filled into new workflow nodes; these are editor defaults, not persisted demo records |
| `apps/admin/app/(dashboard)/attendance/devices/page.tsx:21` | "Only the mock provider is enabled until a vendor is contracted." | Mock adapter disclosure |
| `apps/member-pwa/app/member-app.tsx:795-796` | "Local mock order. The signed Razorpay webhook can capture it in development." | Mock checkout mode disclosure |
| `apps/member-pwa/app/member-app.tsx:1116` | `registerDevice({ platform: 'WEB', token: crypto.randomUUID() + crypto.randomUUID() })` | Locally generated device token, not a real push token |
| `apps/member-pwa/app/member-app.tsx:1135-1136` | "Delivery is a reserved mock adapter. Registration is real and tenant-scoped; no push token is cached offline." | Mock delivery disclosure with real registration |
| `apps/worker/src/main.ts:18` | Worker ack stub comment | Stub implementation |
| Test-only stubs/fakes | `apps/api/src/test/test-app.ts:16,34-37`, `apps/api/src/platform/auth/otp.service.spec.ts:23`, etc. | Test harness only; not product data |

README claims phases covering CRM, payments, GST invoices, expenses, ledger, subscriptions and
member portal (`README.md:12-27`); those claims are **not** treated as UI evidence here. The observed
UI surface is much narrower (§3.1 and §4.1).

---

## 8. Counts (derived from direct inspection)

| Count | Value | Confidence / basis |
| --- | --- | --- |
| Workspace apps | 4 | certain — `apps/` listing |
| Shared packages | 6 | certain — `packages/` listing |
| Admin `page.tsx` files | 22 | certain — `find apps/admin/app -name page.tsx` |
| Admin `route.ts` files | 2 | certain — BFF catch-alls |
| Member PWA `page.tsx` files | 7 | certain — `find apps/member-pwa/app -name page.tsx` |
| Member PWA `route.ts` files | 1 | certain — member BFF catch-all |
| Authenticated staff sidebar groups / items | 4 / 12 | certain — `dashboard-nav.tsx:9-42` |
| Preview nav groups / items | 4 / 12 | certain — `preview/layout.tsx:4-37` |
| Dashboard-group pages | 11 | certain — `(dashboard)/**/page.tsx` |
| Sidebar items with a matching page | 12 / 12 | certain — route file listing |
| Admin interactive client builders with mutations | 5 | certain — builder files and mutation lines |
| Admin read-only server list pages | 6 | certain — members, plans, memberships, attendance, inside, devices |
| Public/flag-gated admin auth pages | 5 (login, register, forgot, reset, verify-otp) | certain — page files and flag checks |
| Platform auth/console pages | 3 (login, mfa, console) | certain — `super-admin/**/page.tsx` |
| Member PWA redirect aliases | 3 | certain — `/member`, `/member/login`, `/member/home` |
| Member PWA tabs (in-component) | 8 | certain — `member-app.tsx:30-39` |
| API controllers | 29 | certain — `find apps/api/src -name '*.controller.ts'` |
| API endpoint decorators | 296 (GET 121, POST 146, PATCH 19, PUT 3, DELETE 7) | high — regex count of decorators; paths with duplicated controller classes counted once per decorator |
| API services | 57 | certain — file count |
| API domain / platform module directories | 17 / 18 | certain — directory count |
| API-client namespaces | 24 | certain — namespace declarations in `packages/api-client/src/index.ts` |
| Namespaces called by admin UI | 9 (incl. one raw `api.get`) | high — grep of `api.*` in admin TS/TSX |
| Namespaces called by member PWA UI | 2 | high — grep of `api.*` in PWA TS/TSX |
| Permission keys defined | 47 | certain — parsed `PERMISSIONS` array |
| System role presets | 4 (`RECEPTIONIST`, `TRAINER`, `ACCOUNTANT`, `MEMBER`) | certain — `packages/permissions/src/index.ts:58-63` |
| Prisma migrations | 17 | certain — migration directories |
| Spec files | 34 repository-wide (29 under `apps/api/src`) | certain — `find` excluding node_modules/dist/.next |
| Worker stub markers | 1 explicit stub comment | certain — `apps/worker/src/main.ts:18` |
| Compose services / named volumes | 14 / 8 | certain — `docker-compose.yml` |
| Dockerfile variants | 4 | certain — `find . -name 'Dockerfile*'` |
| TS/TSX source files in inspected roots | 280 | high — counted under `apps/admin/app`, `apps/admin/components`, `apps/admin/lib`, `apps/member-pwa/app`, `apps/member-pwa/lib`, `apps/api/src`, `apps/worker/src`, `packages`; includes spec files, excludes node_modules/dist/.next |
| Forms with `onSubmit` / forms without | 9 / 0 | high — static TSX scan |
| Buttons without handler or submit role found | 0 | high — static TSX scan; dynamic handler props not fully resolved |
| Modal/dialog implementations | 2 `alertdialog` usages, 0 reusable modal components | certain — grep |
| Tests executed for this audit | 0 | certain — audit was read-only |

Uncertain / explicitly qualified: endpoint counts are decorator occurrences (not unique URL
strings); "no frontend usage" is based on source grep and excludes generated output and runtime
composition; "not found" means not discovered in the inspected paths, not proven impossible.

---

## 9. Explicit gaps discovered

- No staff route or sidebar entry exists for Payments, Enquiries/CRM, Expenses, Outlets, Staff,
  Finance, Reports, Export Center, Settings, WhatsApp, Email, WhatsApp Inbox, Email Campaigns,
  Notifications, Subscription, Inventory, Referrals, or a dedicated member portal screen.
- No `inventory` API-client namespace, controller root, or schema model was found; only permission
  keys `inventory.view` / `inventory.manage` exist (`packages/permissions/src/index.ts:14`).
- No staff-side mutation UI for members, plans, memberships, attendance check-in/check-out, or
  device management, although corresponding API endpoints exist.
- No nested sidebar submenus exist; "Plans & Catalogue" appears in the request inventory but only
  `Plans` (`/membership-plans`) is present.
- Worker domain-event processing is a stub; the API-hosted automation queue service is separate.
- Auth password login is deployment-gated and defaults to false
  (`packages/config/src/index.ts:8-12`, `.env.example:48`), affecting register/forgot/reset flows.
