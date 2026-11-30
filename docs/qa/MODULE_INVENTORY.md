# GYMIT Phase 1 Module Inventory

Status: Phase 1 discovery evidence only. **No tests were executed for this audit; no pass/fail
result is claimed.** Findings come from direct inspection of route files, sidebar definitions,
API controllers, and the typed API client. README/roadmap claims were not treated as
implementation evidence.

Companion document: `docs/qa/PROJECT_INVENTORY.md` (route table, navigation table, backend surface,
component/placeholder audit, repository-wide counts).

## 1. Status legend

| Status | Meaning |
| --- | --- |
| `IMPLEMENTED — READ` | A real staff route exists and loads live API data; no mutation UI was found in that route. |
| `IMPLEMENTED — READ/WRITE` | A real staff route exists and its client component performs live API mutations. |
| `MEMBER PWA ONLY` | Implemented for members in `apps/member-pwa`; no staff route/sidebar entry. |
| `PLATFORM CONSOLE ONLY` | Implemented as a read-only section of `/super-admin`; no tenant-facing staff module. |
| `API ONLY` | Controller endpoints and typed client methods exist; no staff page or sidebar entry found. |
| `PREVIEW ONLY` | Static copy in the public preview; no session and no tenant data. |
| `NOT FOUND` | No route, sidebar item, controller root, or API-client namespace found. Permission keys may still exist. |
| `PARTIAL` | Mixed implementation (e.g. only a member-facing flow, only an alias, or endpoint without UI). |

---

## 2. Master matrix

| Requested module (and extras found) | Status | Staff route | Sidebar item | Primary evidence |
| --- | --- | --- | --- | --- |
| Dashboard | `PARTIAL` | `/` (landing) + `/preview` | none | `apps/admin/app/page.tsx:9`, `apps/admin/app/preview/page.tsx:33` |
| Members | `IMPLEMENTED — READ` | `/members` | yes (`dashboard-nav.tsx:13`) | `apps/admin/app/(dashboard)/members/page.tsx:8,14` |
| Membership Plans / "Plans & Catalogue" | `IMPLEMENTED — READ` | `/membership-plans` | yes (`dashboard-nav.tsx:14`) | `apps/admin/app/(dashboard)/membership-plans/page.tsx:8,13` |
| Memberships | `IMPLEMENTED — READ` | `/memberships` | yes (`dashboard-nav.tsx:15`) | `apps/admin/app/(dashboard)/memberships/page.tsx:8,14` |
| Attendance | `IMPLEMENTED — READ` | `/attendance` | yes (`dashboard-nav.tsx:21`) | `apps/admin/app/(dashboard)/attendance/page.tsx:8,13` |
| Inside now | `IMPLEMENTED — READ` | `/attendance/inside` | yes (`dashboard-nav.tsx:22`) | `apps/admin/app/(dashboard)/attendance/inside/page.tsx:8,13` |
| Devices | `IMPLEMENTED — READ` | `/attendance/devices` | yes (`dashboard-nav.tsx:23`) | `apps/admin/app/(dashboard)/attendance/devices/page.tsx:8,13,21` |
| Trainers | `IMPLEMENTED — READ/WRITE` | `/fitness/trainers` | yes (`dashboard-nav.tsx:29`) | `trainer-builder.tsx:101-169` |
| Classes | `IMPLEMENTED — READ/WRITE` | `/fitness/classes` | yes (`dashboard-nav.tsx:30`) | `class-manager.tsx:89,100,109` |
| Workout plans / Workout | `IMPLEMENTED — READ/WRITE` | `/fitness/workout-plans` | yes (`dashboard-nav.tsx:31`) | `workout-plan-manager.tsx:71,92,111`; member tab `member-app.tsx:34` |
| Diet plans / Diet | `IMPLEMENTED — READ/WRITE` | `/fitness/diet-plans` | yes (`dashboard-nav.tsx:32`) | `diet-plan-manager.tsx:68,87,99`; member tab `member-app.tsx:35` |
| Automation Builder | `IMPLEMENTED — READ/WRITE` | `/automation` | yes (`dashboard-nav.tsx:38`) | `automation-builder.tsx:152-439`; hardcoded defaults `:22-40` |
| Platform admin / Super Admin | `PLATFORM CONSOLE ONLY` (read-only) | `/super-admin` | yes (`dashboard-nav.tsx:39`) | `apps/admin/app/super-admin/page.tsx:79-109,201-207` |
| Payments | `API ONLY` + `MEMBER PWA ONLY` | none | no | `payments.controller.ts:41,87`; `api-client:735`; `member-app.tsx:33,690,865` |
| Enquiries | `API ONLY` | none | no | `crm.controller.ts:41`; `api-client:679` |
| CRM / follow-ups | `API ONLY` | none | no | `crm.controller.ts:24,99,105,115,137,170`; `api-client:703` |
| Expenses | `API ONLY` | none | no | `finance.controller.ts:53-77`; `api-client:756-763` |
| Outlets | `API ONLY` (used indirectly) | none | no | `outlets.controller.ts:11`; admin `api.outlets.list()` in trainer/class pages |
| Staff | `NOT FOUND` as dedicated module | none | no | permissions `staff.view/staff.manage`; adjacent `invitations.controller.ts:13`, `roles.controller.ts:8` |
| Finance | `API ONLY` | none | no | `finance.controller.ts:15-77`; `api-client:749-764` |
| Reports | `API ONLY` | none | no | `attendance.controller.ts:48`; `finance.controller.ts:47`; `api-client:754-755` |
| Export Center | `NOT FOUND` as UI; partial API | none | no | `api-client:451,727,1205`; `saas-billing.controller.ts:83-85` |
| Settings | `NOT FOUND` | none | no | only `settings.manage` permission key (`permissions/src/index.ts:18`); no route/namespace |
| WhatsApp | `API ONLY` | none | no | `whatsapp.controller.ts:42,72`; `api-client:858,877` |
| Email | `API ONLY` | none | no | `email.controller.ts:39,69`; `api-client:922` |
| WhatsApp Inbox | `PARTIAL` — no dedicated module | none | no | `whatsapp.controller.ts:89` messages endpoint; `api-client:888`; no `inbox` identifier |
| Email Campaigns | `API ONLY` | none | no | `email.controller.ts:96-121`; `api-client:939-950`; WhatsApp campaigns `:908-919` |
| Workout (member) | `MEMBER PWA ONLY` (tab) | none | no | `member-app.tsx:34,908` |
| Diet (member) | `MEMBER PWA ONLY` (tab) | none | no | `member-app.tsx:35,908` |
| Inventory | `NOT FOUND` | none | no | permission keys only (`permissions/src/index.ts:14`); no controller/client/schema match |
| Referrals | `MEMBER PWA ONLY` + alias | `/join` (PWA) only | no | `member-app.tsx:37,1053`; `api-client:1137-1140`; `join/page.tsx:11` |
| Notifications | `MEMBER PWA ONLY` + `API ONLY` | none (staff) | no | `member-app.tsx:35,968-974`; `notifications.controller.ts:35`; `api-client:957` |
| Subscription | `PLATFORM CONSOLE ONLY` (read-only) | `/super-admin` section | indirect via Platform admin | `super-admin/page.tsx:94,204`; `api-client:1144`; `saas-billing.controller.ts:40` |
| Member Portal | `MEMBER PWA ONLY` + alias | `/member` redirects away | no | `apps/admin/app/member/page.tsx:6-7`; `member-app.tsx:27-39`; `api-client:1099` |
| Auth / sessions | `API ONLY` + public UI | `/login`, `/register`, `/verify-otp`, `/forgot-password`, `/reset-password` | no | `auth.controller.ts:29`; `auth-otp.controller.ts:18`; flag gates in each admin page |
| Invitations | `MEMBER PWA ONLY` + `API ONLY` | `/invite` (PWA) only | no | `invite/page.tsx:7`; `invitations.controller.ts:13`; `member-invitation.controller.ts:16` |
| Roles & permissions | `API ONLY` | none | no | `roles.controller.ts:8,41`; `permissions/src/index.ts:4-20` |
| Organizations | `PLATFORM CONSOLE ONLY` + `API ONLY` | `/super-admin` section | indirect | `organizations.controller.ts:11`; `super-admin/page.tsx:91,201` |
| Health / metrics | `API ONLY` (health surfaced on landing) | none | no | `health.controller.ts:7`; `metrics.controller.ts:13`; `admin/app/page.tsx:16,128-147` |
| Webhooks (Razorpay, Meta, email, platform) | `API ONLY` | none | no | `payments.controller.ts:87`; `meta-webhook.controller.ts:8`; `email-webhook.controller.ts:7`; `saas-billing.controller.ts:250` |
| Platform billing (plans, coupons, invoices, revenue, audit logs) | `PLATFORM CONSOLE ONLY` (read-only) | `/super-admin` sections | indirect | `super-admin/page.tsx:81-87,91-97` |

---

## 3. Staff modules that are implemented

### 3.1 Dashboard

- Status: `PARTIAL`. There is no `/dashboard` route. The signed-out public landing at
  `apps/admin/app/page.tsx:9` calls `/health` (line 16), states that password sign-in is paused
  (lines 24-50), and links to `/preview`, `/login`, `/super-admin/login` (lines 53-72).
- Signed-in landing at `apps/admin/app/page.tsx:154-180` shows only three shortcut cards:
  `/members`, `/membership-plans`, `/attendance`.
- `/preview` (`apps/admin/app/preview/page.tsx:33`, `apps/admin/app/preview/layout.tsx:45`) is a
  static, session-free overview: `METRICS` values are `'—'` (`preview/page.tsx:3-8`), section cards
  say "No … records are loaded in preview" (`preview/page.tsx:62-65`), and the layout explicitly
  says "no tenant data" (`preview/layout.tsx:93-95`). This is `PREVIEW ONLY`.
- No aggregate staff dashboard API client namespace was found.

### 3.2 Members — `IMPLEMENTED — READ`

- Sidebar: `apps/admin/components/dashboard-nav.tsx:13`; route:
  `apps/admin/app/(dashboard)/members/page.tsx:7`.
- `serverApi()` at line 8; `api.members.list({ limit: 100 })` at line 14 and `EmptyState` for no
  results. No create/edit/delete UI on this page.
- Backend: `apps/api/src/modules/members/members.controller.ts:20`, 15 endpoints including
  `members.view` (line 25), `members.create` (line 31), `members.update` (line 38), `get :id`
  (line 44); typed client namespace at `packages/api-client/src/index.ts:564`.
- Gap: write endpoints exist but no staff mutation UI was found for create/edit/delete.

### 3.3 Plans & Catalogue (Plans) — `IMPLEMENTED — READ`

- Sidebar has a single `Plans` item (`dashboard-nav.tsx:14`), not a "Plans & Catalogue" group and
  not nested submenus. Route `apps/admin/app/(dashboard)/membership-plans/page.tsx:7`,
  `api.membershipPlans.list()` at line 13.
- Backend: `apps/api/src/modules/membership-plans/membership-plans.controller.ts:12` (7 endpoints);
  client namespace `api-client:599`.
- Gap: no catalogue submenu, no plan create/version UI found.

### 3.4 Memberships — `IMPLEMENTED — READ`

- Sidebar `dashboard-nav.tsx:15`; route `apps/admin/app/(dashboard)/memberships/page.tsx:7`;
  `api.memberships.list({ limit: 100 })` at line 14.
- Backend: `memberships.controller.ts:14` (8 endpoints) and
  `member-memberships.controller.ts:8` (2 endpoints); client namespace `api-client:616`.
- Gap: activate/renew/freeze/cancel endpoints have no staff UI; that copy appears only in
  `preview/page.tsx:13`.

### 3.5 Attendance, Inside now, Devices — `IMPLEMENTED — READ` (three sidebar items)

- Sidebar lines 21, 22, 23; routes `attendance/page.tsx:7`, `attendance/inside/page.tsx:7`,
  `attendance/devices/page.tsx:7`.
- Reads: `api.attendance.today()` (`attendance/page.tsx:13`), `api.attendance.inside()`
  (`inside/page.tsx:13`), `api.attendance.devices.list()` (`devices/page.tsx:13`).
- Backend: `attendance.controller.ts:19` with 17 endpoints — list/today/inside/history/report/
  devices/settings (lines 24-63), check-in/check-out and QR flows (lines 72-96), device CRUD and
  test events (lines 102-114), settings writes (lines 128,137). Client namespace `api-client:636`.
- Gaps: no staff check-in/check-out button, QR verification UI, device create/test UI, or history
  screen was found. `devices/page.tsx:21` explicitly says only the mock provider is enabled.
- Attendance report is API-only (`attendance.controller.ts:48`).

### 3.6 Trainers — `IMPLEMENTED — READ/WRITE`

- Sidebar `dashboard-nav.tsx:29`; route `fitness/trainers/page.tsx:7`; data lines 15,20,25 and
  `TrainerBuilder` at line 31.
- Mutations in `fitness/trainers/trainer-builder.tsx`: create trainer (101), availability create
  (111) / delete (123), assignment create (132) / delete (143), session create (160), session
  cancel/complete (168-169).
- Backend: `fitness.controller.ts:40` (37 endpoints, the largest controller); client namespace
  `api-client:766`.

### 3.7 Classes — `IMPLEMENTED — READ/WRITE`

- Sidebar `dashboard-nav.tsx:30`; route `fitness/classes/page.tsx:7`; class list/trainer/member
  loads at lines 16-31; `ClassManager` at line 37.
- Mutations in `fitness/classes/class-manager.tsx`: create (89), book (100), cancel booking (109);
  bookings/waitlist/detail reads at lines 63-65.

### 3.8 Workout plans / Workout — `IMPLEMENTED — READ/WRITE` (staff) + `MEMBER PWA ONLY`

- Sidebar `dashboard-nav.tsx:31`; route `fitness/workout-plans/page.tsx:7`; plan/exercise/member
  loads at lines 15-25; `WorkoutPlanManager` at line 31.
- Mutations in `fitness/workout-plans/workout-plan-manager.tsx`: create (71), set items (92),
  assign (111).
- Member side: tab `member-app.tsx:34` loads `api.member.workouts()` (line 908).

### 3.9 Diet plans / Diet — `IMPLEMENTED — READ/WRITE` (staff) + `MEMBER PWA ONLY`

- Sidebar `dashboard-nav.tsx:32`; route `fitness/diet-plans/page.tsx:7`; `DietPlanManager` at
  line 25.
- Mutations in `fitness/diet-plans/diet-plan-manager.tsx`: create (68), set meals (87), assign
  (99).
- Member side: tab `member-app.tsx:35` loads `api.member.diet()` (line 908).

### 3.10 Automation Builder — `IMPLEMENTED — READ/WRITE`

- Sidebar `dashboard-nav.tsx:38`; route `automation/page.tsx:6`; `api.automation.workflows()`
  line 8; `AutomationBuilder` line 17.
- Client builder `automation/automation-builder.tsx:50` uses `createApiClient({ baseUrl: '' })`
  (line 51). Mutations: update workflow (152), create workflow (162), validate graph (399),
  publish (409), pause (419), test (429), duplicate (439); execution reads at 173,180.
- Backend: `automation.controller.ts:44` (22 endpoints, including workflows, schedules,
  executions, triggers/actions/templates and event ingestion); API-hosted queue service
  `automation-queue.service.ts:30-31` registered in `automation.module.ts:7,16`.
- Hardcoded editor defaults at `automation-builder.tsx:22-40`: `member@example.com` (27,31),
  `+919999999999` (29), `https://example.com/hook` (37), `amountPaise: 1000` (35).
- Gap: the standalone domain-event worker remains a stub (`apps/worker/src/main.ts:18`).

### 3.11 Platform admin / Super Admin — `PLATFORM CONSOLE ONLY` (read-only)

- Sidebar `dashboard-nav.tsx:39`; route `apps/admin/app/super-admin/page.tsx:77`. Separate platform
  sign-in (`super-admin/login/page.tsx:6`) and MFA (`super-admin/mfa/page.tsx:5`).
- Seven data sections loaded at `super-admin/page.tsx:79-109`: organizations (81), plans (82),
  coupons (83), subscriptions (84), invoices (85), revenue (86), audit logs (87); section labels
  at 91-97; jump links at 201-207. `OrganizationTable` is a client-side search/filter table
  (`apps/admin/app/super-admin/organization-table.tsx:22-30`).
- BFF allowlist at `apps/admin/app/api/platform/[...path]/route.ts:11-21`.
- Gap: no platform mutation UI found (create/update plan, coupon, organization, etc.).

---

## 4. Modules with backend/client support but no staff screen

### 4.1 Payments

- Backend: `apps/api/src/modules/payments/payments.controller.ts:41` (`payments`) and `:87`
  (`webhooks`), 7 endpoints; `invoices.controller.ts:12`, 7 endpoints.
- Client: `api-client:735` (`payments`: list/get/create/refund/checkout/verify) and `:719`
  (`invoices`: list/get/create/issue/pdf/credit notes).
- Member PWA: tab `member-app.tsx:33`; `api.member.payments()` and `api.member.invoices()` at line
  865; renewal checkout at line 690 with an explicit mock-order note at lines 795-796.
- Gap: no staff `/payments` route and no sidebar item. No frontend call to `api.payments` or
  `api.invoices` was found in the admin app.

### 4.2 Enquiries, CRM and follow-ups

- Backend: `crm.controller.ts:24` (`lead-sources`), `:41` (`enquiries`), `:137` (`crm`), `:170`
  (`trials`), 20 endpoints. Follow-up endpoints at `:99` (list), `:105` (create), `:115`
  (complete); activities at `:83,89`.
- Client: `api-client:679` (`enquiries`: list/create/get/update/assign/activities/follow-ups) and
  `:703` (`crm`: sources/pipeline/tasks/trials).
- Gap: no staff route or sidebar entry; no `api.enquiries`/`api.crm` call in admin TSX.

### 4.3 Expenses and Finance

- Backend: `finance.controller.ts:15` with `finance/overview` (19), `finance/ledger` (25),
  `finance/journal-entries` (31), reversal (37), `finance/reports` (47), `expense-categories`
  (53,59), `expenses` (65,71,77).
- Client: `api-client:749-764` (`finance.overview/ledger/journalEntries/reports/categories/
  createCategory/expenses/createExpense/updateExpense`).
- Gap: no staff route or sidebar entry; the word "finance" appears in admin only as landing-page
  copy (`admin/app/page.tsx:34`).

### 4.4 Outlets

- Backend: `outlets.controller.ts:11` (4 endpoints); client namespace `api-client:526`.
- Admin usage is indirect: `api.outlets.list()` in `fitness/trainers/page.tsx:20` and
  `fitness/classes/page.tsx:21`; outlet labels are also rendered in the dashboard layout from the
  staff session (`(dashboard)/layout.tsx:19-22,60-69`).
- Gap: no `/outlets` route or sidebar entry; no outlet create/update UI found.

### 4.5 Staff

- No `staff` controller, no `api.staff` namespace, and no staff-management route or sidebar item
  was found. Permission keys `staff.view`/`staff.manage` exist (`packages/permissions/src/index.ts:11`).
- Adjacent API-only surfaces: `invitations.controller.ts:13` (2 endpoints),
  `roles.controller.ts:8,41` (5 endpoints), client namespaces `api-client:541,554`.
- Gap: `NOT FOUND` as a dedicated module; labelling it implemented would be unsupported.

### 4.6 Reports and Export Center

- Reports API: `attendance.controller.ts:48` (`attendance/report`), `finance.controller.ts:47`
  (`finance/reports`), client `finance.reports()` at `api-client:754-755`. No staff reports route.
- Export API fragments: `pdfRequest` helper (`api-client:451`), invoice PDF (`api-client:727`),
  platform organization export (`api-client:1205`, endpoint `saas-billing.controller.ts:83-85`),
  permission keys `payments.export`, `finance.export`, `reports.export`
  (`packages/permissions/src/index.ts:7,9,17`).
- Gap: no Export Center page/route/sidebar item; `NOT FOUND` as UI.

### 4.7 Settings

- No `/settings` route, no settings sidebar item, and no `settings` API-client namespace was found.
  Only the permission key `settings.manage` exists (`packages/permissions/src/index.ts:18`).
- Adjacent API-only configuration surfaces: `organizations` (`api-client:515`), `outlets` (`:526`),
  `roles` (`:541`), attendance settings (`attendance.controller.ts:63,128,137`).
- Gap: `NOT FOUND` as a dedicated module.

### 4.8 WhatsApp, Email and their campaigns / inbox

- WhatsApp backend: `whatsapp.controller.ts:42` (`integrations/whatsapp`) and `:72` (`whatsapp`),
  16 endpoints; message listing at `:89`; Meta webhook at `meta-webhook.controller.ts:8`.
  Client: `api-client:858` (`integrations.whatsapp`) and `:877` (`whatsapp`, including `messages`
  at `:888` and WhatsApp campaigns at `:908-919`).
- Email backend: `email.controller.ts:39` (`integrations/email`) and `:69` (`email`), 12 endpoints;
  campaigns at `:96-121` (list/create/schedule/send); email webhook at
  `email-webhook.controller.ts:7`. Client: `api-client:922` with email campaigns at `:939-950`.
- "WhatsApp Inbox": no route, sidebar item, client namespace, or `inbox` identifier was found. The
  closest support is the WhatsApp messages endpoint/client above — `PARTIAL`, not a module.
- "Email Campaigns": API-only (`API ONLY`); no admin route or `api.email` call in admin TSX.
- Gap: no staff UI for accounts, templates, message history, or campaigns. The only staff-side
  WhatsApp/email string values are hardcoded automation defaults
  (`automation-builder.tsx:27-32`).

### 4.9 Inventory

- Permission keys `inventory.view` and `inventory.manage` exist
  (`packages/permissions/src/index.ts:14`), but no `inventory` controller root, client namespace,
  route, sidebar item, or Prisma model was found.
- Gap: `NOT FOUND` beyond permission keys.

### 4.10 Notifications

- Staff side: `notifications.controller.ts:35` (7 endpoints) and `api-client:957`
  (`list/send/consents/setConsent`) — `API ONLY`, no staff route.
- Member side: tab `member-app.tsx:35` with `AlertsPanel` at `:968-974` calling
  `api.member.notifications()` — `MEMBER PWA ONLY`.
- Gap: no staff notification composer/consent screen; no frontend call to `api.notifications`.

### 4.11 Subscription

- Tenant-facing subscription UI was not found. The only implemented display is the platform
  console's `Subscriptions` section (`super-admin/page.tsx:84,94,204`) plus `api-client:1144`
  (`billing`) and `saas-billing.controller.ts:40,232`.
- `OrganizationTable` renders subscription status/plan/end date
  (`apps/admin/app/super-admin/organization-table.tsx:16-20`).
- Member `Card` overview shows membership data (`member-app.tsx:627`), not SaaS subscription
  administration.
- Gap: no staff `/subscription` route, no billing-management UI.

### 4.12 Member Portal

- Admin has only an alias: `apps/admin/app/member/page.tsx:6-7` redirects to
  `MEMBER_WEB_BASE_URL ?? 'http://localhost:3100'`.
- The actual portal is the member PWA root (`apps/member-pwa/app/page.tsx:7`) rendering
  `MemberApp` with 8 tabs (`apps/member-pwa/app/member-app.tsx:27-39`) backed by
  `api-client:1099` (`member`) and `:1072` (`memberAuth`).
- Aliases `/member`, `/member/login`, `/member/home` all redirect to `/` in the PWA.
- Gap: no staff-side member-portal configuration page.

---

## 5. Additional surfaces found that were not in the request list

| Surface | Status | Evidence |
| --- | --- | --- |
| Auth / staff sessions | Public UI + `API ONLY` backend | `auth.controller.ts:29` (12 endpoints), `auth-otp.controller.ts:18` (6), `api-client:477`; flag gates in `admin/app/login/page.tsx:21`, `register/page.tsx:8`, `forgot-password/page.tsx:8`, `reset-password/page.tsx:15`, `verify-otp/page.tsx:12`; backend backstop `password-login.guard.ts:11-19` |
| Platform MFA | Public UI + platform API | `super-admin/mfa/page.tsx:5-6`; `super-admin/login/login-form.tsx:341`; BFF `api/platform/[...path]/route.ts:11-21` |
| Member invitations | `MEMBER PWA ONLY` + `API ONLY` | `apps/member-pwa/app/invite/page.tsx:7`; `invite-form.tsx:22-24,97`; `invitations.controller.ts:13`; `member-invitation.controller.ts:16` |
| Referral join acknowledgement | `PARTIAL` | `apps/member-pwa/app/join/page.tsx:6-11`; explicitly not an invitation token |
| Roles & permissions | `API ONLY` | `roles.controller.ts:8,41`; `packages/permissions/src/index.ts:4-20` (47 keys, 4 system roles at `:58-63`) |
| Organizations | `API ONLY` + platform read-only | `organizations.controller.ts:11`; `super-admin/page.tsx:91,201` |
| Platform billing (plans/coupons/invoices/revenue/audit) | `PLATFORM CONSOLE ONLY` | `super-admin/page.tsx:81-87,91-97`; `saas-billing.controller.ts:40,232,250` |
| Health / metrics | `API ONLY` (health shown on landing) | `health.controller.ts:7`; `metrics.controller.ts:13`; `admin/app/page.tsx:16,128-147` |
| Webhooks (Razorpay, Razorpay platform, Meta, email) | `API ONLY` | `payments.controller.ts:87`; `saas-billing.controller.ts:250`; `meta-webhook.controller.ts:8`; `email-webhook.controller.ts:7` |
| Worker domain events | `PARTIAL` — tenant-safe ack stub | `apps/worker/src/main.ts:11-21`, stub comment `:18`; `job-contract.ts:1-12` |

---

## 6. Module counts cross-check

| Count | Value | Basis |
| --- | --- | --- |
| Modules reviewed in matrix (§2) | 41 | data rows in master matrix (excluding header) |
| Implemented staff modules with routes | 11 | 6 read-only pages + 5 read/write builders |
| Implemented staff modules with mutations | 5 | trainers, classes, workout plans, diet plans, automation |
| Staff modules with API + client but no page | 12 | payments, enquiries, CRM/follow-ups, expenses, outlets, finance, reports, WhatsApp, email, email campaigns, notifications, plus health/metrics |
| Modules found only in member PWA | 5 | member portal, referrals, notifications (member side), member workout, member diet |
| Platform-console-only modules | 4 | platform admin, subscriptions, organizations, platform billing |
| Requested modules classified `NOT FOUND` as dedicated UI | 5 | staff, Export Center, settings, inventory, WhatsApp Inbox |
| Sidebar items with a matching page | 12 / 12 | `dashboard-nav.tsx:9-42` vs route file listing |
| Sidebar items for API-only modules | 0 | no permission field or module coverage in nav type (`dashboard-nav.tsx:6`) |
| Frontend API namespaces used by admin | 9 of 24 | grep of `api.*` in admin TS/TSX |
| Frontend API namespaces used by member PWA | 2 of 24 | grep of `api.*` in PWA TS/TSX |

Qualification: categories above are evidence-based classifications, not a claim that a hidden or
not-yet-scaffolded surface cannot exist. Counts exclude generated output (`dist`, `.next`) and
`node_modules`; no tests were executed to validate behaviour at runtime.
