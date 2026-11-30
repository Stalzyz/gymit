# QA Phase 1 API Inventory

Source-of-truth: source code only (`apps/api/src`, `apps/admin/app/api`, `apps/member-pwa/app/api`, `packages/api-client/src`, and frontend call sites). No tests were executed and no endpoint is asserted to work. No files were changed except this inventory.

Generated inventory date: 2026-11-30.

## 1. Scope, totals, and method

This inventory counts **NestJS HTTP route decorators** in `apps/api/src` and **Next.js BFF catch-all route handlers** separately. It does not count Next.js UI pages, Swagger, or the BullMQ worker as API endpoints.

- NestJS controller classes found: **38**.
- NestJS route decorators found: **296** (`@Get`/`@Post`/`@Put`/`@Patch`/`@Delete`; no `@All`, `@Head`, or `@Options` routes were found).
- BFF catch-all handlers found: **3** files, each exporting `GET`, `POST`, `PATCH`, and `DELETE` proxies (12 exported verbs total), not included in the 296.
- Public non-versioned HTTP surfaces: `/health`, `/metrics`, `/api/docs`.
- UI-only Next.js page routes found: **29** (22 admin, 7 member PWA); listed in section 9 and excluded from API totals.

`Spec signal` is deliberately narrow: `✓` means a literal `/api/v1/...` path (or `/metrics`) appears in a `*.spec.ts` file inspected in source. `—` means no literal spec path was found; indirect service-level or api-client-mediated coverage was **not** inferred. `svc` means only a service-level spec exists for that behavior. This is a coverage signal, not a test result: **169** routes have a literal signal and **126** do not.

`SENSITIVE` in Notes flags auth, session, token, webhook, payment, role, platform-lifecycle, messaging, QR/device, or public telemetry surfaces. Security sensitivity does not imply a defect; it marks routes that deserve targeted QA.

## 2. Global HTTP contract and guard semantics

| Item | Source | Observed behavior |
|---|---|---|
| Global prefix | `apps/api/src/app.setup.ts:42` | `api/v1`; `health` and `metrics` are excluded. |
| Raw body | `apps/api/src/main.ts:12-14` | `rawBody: true` for byte-exact webhook HMAC verification. |
| Swagger | `apps/api/src/main.ts:18-24` | `/api/docs`, cookie auth named `gym_access`; outside the global prefix. |
| Validation | `apps/api/src/app.setup.ts:43-50` | `ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true })`. Unknown properties are rejected. A client-supplied `organizationId` fails with `ORGANIZATION_ID_NOT_ALLOWED` (`app.setup.ts:18-32`). |
| Guard order | `apps/api/src/app.setup.ts:53-64` | `PasswordLoginGuard` → `AuthGuard` → `CsrfGuard` → `TenantGuard` → `SubscriptionGuard` → `PermissionGuard` → `PlatformGuard`. |
| `@Public()` | `access-control.decorators.ts:15-16`; `auth.guard.ts:27-35`; `csrf.guard.ts:25-32`; `tenant.guard.ts:56-58`; `permission.guard.ts:171` | Bypasses auth, CSRF, tenant resolution, subscription, and permission checks. Used only for health/metrics and webhooks in this codebase. |
| `@AllowAnonymous()` | `access-control.decorators.ts:18-19`; `auth.guard.ts:37-52`; `tenant.guard.ts:60-61` | Session is optional; a stale/revoked cookie is allowed for recovery routes. A valid cookie still populates `request.auth`. Member portal routes add `MemberGuard` separately. |
| `@AuthOnly()` | `access-control.decorators.ts:21-22`; `tenant.guard.ts:62-67` | Requires a verified session but deliberately skips tenant resolution. Used by organization selection and staff `me`/MFA routes. |
| Missing `@RequirePermissions` | `tenant.guard.ts:69-77`; `permission.guard.ts:184-190` | Tenant routes without metadata fail closed with HTTP 500. Source inspection found no tenant route without auth metadata. |
| Multiple permissions | `tenant.guard.ts:195-202` | `required.find(...)` means every listed permission is required (AND). `notifications` send/consents/suppressions require both `whatsapp.manage` and `email.manage`. |
| Platform routes | `platform.guard.ts:27-72` | Require `PLATFORM_COOKIE`, platform identity, MFA unless exempt, and `RequirePlatformPermissions`. Denials write `platform.access.denied`. |
| CSRF | `csrf.guard.ts:34-61` | Safe methods bypass. Mutating requests with any auth cookie require same-origin/same-site `sec-fetch-site` or an allowlisted `origin`; no-origin/no-fetch-site non-browser clients are allowed but still need cookies. |
| Tenant/outlet scope | `tenant-context.service.ts:68-92,144-179,197-201` | `organizationId` comes from the verified session; `x-outlet-id` (or session outlet) is validated against role grants. `assertOutletAccess` makes out-of-scope records look absent. |
| Subscription/entitlement/limits | `tenant.guard.ts:93-162` | Active statuses are `TRIALING`, `ACTIVE`, `TRIAL`; writes are blocked when inactive unless `@AllowWhenSubscriptionInactive()`. Class-level entitlements gate automation, WhatsApp, email, and fitness. `RequireLimit` gates `members.create` and `outlets.create`. |
| Interactive-auth gate | `password-login.guard.ts:22-44`; `access-control.decorators.ts:45-53`; `packages/config/src/index.ts:8-12,42-43` | Password, OTP, and Google routes fail closed with `PASSWORD_LOGIN_DISABLED` unless `AUTH_PASSWORD_LOGIN_ENABLED=true|1`. Config default is `false`; `.env.example:48` and `.env.production.example:58` also set `false`. Refresh/logout/me are deliberately unmarked so existing sessions can be cleaned up. |
| Member portal guard | `member.guard.ts:19-24,32-93` | `/member/*` uses class-level `@AllowAnonymous()` plus `@UseGuards(MemberGuard)`. Global tenant checks are bypassed; the local guard resolves member, organization, and outlet from the httpOnly member cookie and live member row. |
| Idempotency | `automation.controller.ts:18-42`; equivalents in payments/whatsapp/email/notifications/fitness/member-portal controllers | Marked write routes require `Idempotency-Key`; workflow updates also require `If-Match`. Missing headers fail with `400`. |
| Audit writes | `audit.service.ts:5-42` | Tenant audits use RLS tenant transactions; platform audits use platform context. Writes are service-initiated; many read routes have no audit write. Guard-denial audits such as `platform.access.denied` are described globally, not repeated per route. |

Legend used in route tables:

- `P:x` = `@RequirePermissions('x')`; `PF:x` = `@RequirePlatformPermissions('x')`.
- `E:x` = class-level `@RequireEntitlement('x')`; `L:x` = `@RequireLimit('x')`.
- `FPWD` = `@RequirePasswordLogin()`; `FINT` = `@RequireInteractiveAuth()` (same fail-closed gate).
- `AllowAnonymous` = `@AllowAnonymous()` (session optional; a supplied cookie is still verified); `AuthOnly` = `@AuthOnly()`; `Public` = `@Public()`.
- `MemberGuard` = local `@UseGuards(MemberGuard)`; `MFA-exempt` = `@AllowPlatformWithoutMfa()`.
- `Inactive` = `@AllowWhenSubscriptionInactive()`; `HTTP200` = `@HttpCode(200)`; `Raw` = `@RawResponse()`.
- `tenant cookie + outlet header/allowlist` means the tenant is cookie-derived and the service applies outlet checks/filters; it does not mean every field is outlet-filtered.
- Audit refs use short filenames under `apps/api/src` and record success-path `audit.write`/audit-helper calls found in source, including explicitly identified delegated flows.

## 3. Endpoint counts by module

| Module group | Endpoints | Notes |
|---|---:|---|
| Roles & permissions | 5 | — |
| Organizations | 4 | — |
| Outlets | 4 | — |
| Staff invitations | 2 | — |
| Members | 15 | — |
| Membership plans | 7 | — |
| Memberships | 10 | — |
| Attendance | 17 | — |
| Fitness | 37 | — |
| CRM | 20 | — |
| Finance | 10 | — |
| Invoices | 7 | — |
| Payments | 7 | includes `POST /webhooks/razorpay` |
| Notifications | 7 | — |
| WhatsApp integrations | 16 | — |
| Email integrations | 12 | — |
| Automation | 22 | — |
| Member portal | 35 | portal 22 + member auth 11 + member invitations 2 |
| Staff auth (password/OTP/Google) | 18 | staff auth 12 + auth OTP/Google 6 |
| Platform admin / super-admin | 11 | — |
| SaaS billing platform | 25 | includes platform Razorpay webhook |
| Public webhooks (Meta/email) | 3 | Meta 2 + email 1; payment/platform webhooks counted in their modules |
| Health & metrics | 2 | — |
| **Total** | **296** | 296 NestJS route decorators; BFF handlers counted separately |

## 4. NestJS route inventory

### 4.1 Roles & permissions (5)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Get` | `/api/v1/roles` | `list` (`apps/api/src/modules/roles/roles.controller.ts:12`) | — | `P:roles.manage` | tenant cookie; no outlet-specific check found | — | ✓ | SENSITIVE |
| `Post` | `/api/v1/roles` | `create` (`apps/api/src/modules/roles/roles.controller.ts:18`) | CreateRoleDto (apps/api/src/modules/roles/roles.dto.ts:3) | `P:roles.manage` | tenant cookie; no outlet-specific check found | — | ✓ | SENSITIVE |
| `Patch` | `/api/v1/roles/:id` | `update` (`apps/api/src/modules/roles/roles.controller.ts:24`) | UpdateRoleDto (apps/api/src/modules/roles/roles.dto.ts:9) | `P:roles.manage` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/roles/assign` | `assign` (`apps/api/src/modules/roles/roles.controller.ts:34`) | AssignRolesDto (apps/api/src/modules/roles/roles.dto.ts:15) | `P:roles.manage` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |
| `Get` | `/api/v1/permissions` | `list` (`apps/api/src/modules/roles/roles.controller.ts:45`) | — | `P:roles.manage` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |

### 4.2 Organizations (4)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Get` | `/api/v1/organizations` | `list` (`apps/api/src/modules/organizations/organizations.controller.ts:16`) | — | `AuthOnly` | session only; no tenant | — | ✓ | — |
| `Post` | `/api/v1/organizations` | `create` (`apps/api/src/modules/organizations/organizations.controller.ts:22`) | CreateOrganizationDto (apps/api/src/modules/organizations/organizations.dto.ts:3) | `AuthOnly` | session only; no tenant | `organization.created` (organizations.service.ts:67) | ✓ | — |
| `Get` | `/api/v1/organizations/:id` | `get` (`apps/api/src/modules/organizations/organizations.controller.ts:28`) | scalar query/path params | `P:organizations.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Patch` | `/api/v1/organizations/:id` | `update` (`apps/api/src/modules/organizations/organizations.controller.ts:34`) | UpdateOrganizationDto (apps/api/src/modules/organizations/organizations.dto.ts:7) | `P:organizations.manage` | tenant cookie; no outlet-specific check found | `organization.updated` (organizations.service.ts:127) | ✓ | — |

### 4.3 Outlets (4)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Get` | `/api/v1/outlets` | `list` (`apps/api/src/modules/outlets/outlets.controller.ts:15`) | ListOutletsQueryDto (apps/api/src/modules/outlets/outlets.dto.ts:3) | `P:outlets.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Post` | `/api/v1/outlets` | `create` (`apps/api/src/modules/outlets/outlets.controller.ts:21`) | CreateOutletDto (apps/api/src/modules/outlets/outlets.dto.ts:8) | `P:outlets.manage`, `L:outlets` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Get` | `/api/v1/outlets/:id` | `get` (`apps/api/src/modules/outlets/outlets.controller.ts:28`) | scalar query/path params | `P:outlets.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Patch` | `/api/v1/outlets/:id` | `update` (`apps/api/src/modules/outlets/outlets.controller.ts:34`) | UpdateOutletDto (apps/api/src/modules/outlets/outlets.dto.ts:15) | `P:outlets.manage` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |

### 4.4 Staff invitations (2)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Post` | `/api/v1/invitations` | `create` (`apps/api/src/modules/invitations/invitations.controller.ts:20`) | CreateInvitationDto (apps/api/src/modules/invitations/invitations.dto.ts:3) | `P:staff.manage`, `FPWD` | tenant cookie; no outlet-specific check found | `invitation.created` (invitations.service.ts:117) | ✓ | SENSITIVE |
| `Post` | `/api/v1/invitations/accept` | `accept` (`apps/api/src/modules/invitations/invitations.controller.ts:27`) | AcceptInvitationDto (apps/api/src/modules/invitations/invitations.dto.ts:8) | `AllowAnonymous`, `FPWD` | session optional; no tenant | `invitation.accepted` (invitations.service.ts:219) | ✓ | SENSITIVE |

### 4.5 Members (15)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Get` | `/api/v1/members` | `list` (`apps/api/src/modules/members/members.controller.ts:24`) | ListMembersQueryDto (apps/api/src/modules/members/members.dto.ts:15) | `P:members.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Post` | `/api/v1/members` | `create` (`apps/api/src/modules/members/members.controller.ts:30`) | CreateMemberDto (apps/api/src/modules/members/members.dto.ts:23) | `P:members.create`, `L:members` | tenant cookie; no outlet-specific check found | `member.created` (members.service.ts:114) | ✓ | — |
| `Post` | `/api/v1/members/tags` | `createTag` (`apps/api/src/modules/members/members.controller.ts:37`) | CreateMemberTagDto (apps/api/src/modules/members/members.dto.ts:57) | `P:members.update` | tenant cookie; no outlet-specific check found | `member_tag.created` (members.service.ts:321) | ✓ | — |
| `Get` | `/api/v1/members/:id` | `get` (`apps/api/src/modules/members/members.controller.ts:43`) | scalar query/path params | `P:members.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Patch` | `/api/v1/members/:id` | `update` (`apps/api/src/modules/members/members.controller.ts:49`) | UpdateMemberDto (apps/api/src/modules/members/members.dto.ts:33) | `P:members.update` | tenant cookie; no outlet-specific check found | `member.updated` (members.service.ts:162) | ✓ | — |
| `Delete` | `/api/v1/members/:id` | `delete` (`apps/api/src/modules/members/members.controller.ts:59`) | scalar query/path params | `P:members.delete` | tenant cookie; no outlet-specific check found | `member.deleted` (members.service.ts:175) | ✓ | — |
| `Get` | `/api/v1/members/:id/history` | `history` (`apps/api/src/modules/members/members.controller.ts:65`) | scalar query/path params | `P:members.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Get` | `/api/v1/members/:id/profile` | `getProfile` (`apps/api/src/modules/members/members.controller.ts:71`) | scalar query/path params | `P:members.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Patch` | `/api/v1/members/:id/profile` | `upsertProfile` (`apps/api/src/modules/members/members.controller.ts:77`) | UpsertMemberProfileDto (apps/api/src/modules/members/members.dto.ts:44) | `P:members.update` | tenant cookie; no outlet-specific check found | `member.profile_updated` (members.service.ts:254) | ✓ | — |
| `Get` | `/api/v1/members/:id/notes` | `listNotes` (`apps/api/src/modules/members/members.controller.ts:87`) | scalar query/path params | `P:members.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Post` | `/api/v1/members/:id/notes` | `createNote` (`apps/api/src/modules/members/members.controller.ts:93`) | CreateMemberNoteDto (apps/api/src/modules/members/members.dto.ts:52) | `P:members.update` | tenant cookie; no outlet-specific check found | `member.note_added` (members.service.ts:286) | ✓ | — |
| `Get` | `/api/v1/members/:id/tags` | `listTags` (`apps/api/src/modules/members/members.controller.ts:103`) | scalar query/path params | `P:members.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Post` | `/api/v1/members/:id/tags` | `assignTag` (`apps/api/src/modules/members/members.controller.ts:109`) | AssignMemberTagDto (apps/api/src/modules/members/members.dto.ts:61) | `P:members.update` | tenant cookie; no outlet-specific check found | `member.tag_assigned` (members.service.ts:354) | ✓ | — |
| `Get` | `/api/v1/members/:id/documents` | `listDocuments` (`apps/api/src/modules/members/members.controller.ts:119`) | scalar query/path params | `P:members.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Post` | `/api/v1/members/:id/documents` | `createDocument` (`apps/api/src/modules/members/members.controller.ts:125`) | CreateMemberDocumentDto (apps/api/src/modules/members/members.dto.ts:65) | `P:members.update` | tenant cookie; no outlet-specific check found | `member.document_added` (members.service.ts:375) | ✓ | — |

### 4.6 Membership plans (7)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Get` | `/api/v1/membership-plans` | `list` (`apps/api/src/modules/membership-plans/membership-plans.controller.ts:16`) | — | `P:memberships.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Get` | `/api/v1/membership-plans/catalogue` | `catalogue` (`apps/api/src/modules/membership-plans/membership-plans.controller.ts:23`) | — | `P:memberships.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Get` | `/api/v1/membership-plans/:id` | `get` (`apps/api/src/modules/membership-plans/membership-plans.controller.ts:29`) | scalar query/path params | `P:memberships.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Post` | `/api/v1/membership-plans` | `create` (`apps/api/src/modules/membership-plans/membership-plans.controller.ts:35`) | CreateMembershipPlanDto (apps/api/src/modules/membership-plans/membership-plans.dto.ts:14) | `P:memberships.manage` | tenant cookie; no outlet-specific check found | `membership_plan.created` (membership-plans.service.ts:119) | ✓ | — |
| `Patch` | `/api/v1/membership-plans/:id` | `update` (`apps/api/src/modules/membership-plans/membership-plans.controller.ts:41`) | UpdateMembershipPlanDto (apps/api/src/modules/membership-plans/membership-plans.dto.ts:22) | `P:memberships.manage` | tenant cookie; no outlet-specific check found | `membership_plan.updated` (membership-plans.service.ts:162) | ✓ | — |
| `Post` | `/api/v1/membership-plans/:id/versions` | `createVersion` (`apps/api/src/modules/membership-plans/membership-plans.controller.ts:51`) | CreatePlanVersionDto (apps/api/src/modules/membership-plans/membership-plans.dto.ts:29) | `P:memberships.manage` | tenant cookie; no outlet-specific check found | `membership_plan.version_created` (membership-plans.service.ts:207) | ✓ | — |
| `Get` | `/api/v1/membership-plans/:id/versions` | `listVersions` (`apps/api/src/modules/membership-plans/membership-plans.controller.ts:61`) | scalar query/path params | `P:memberships.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |

### 4.7 Memberships (10)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Post` | `/api/v1/members/:id/memberships` | `create` (`apps/api/src/modules/memberships/member-memberships.controller.ts:12`) | CreateMemberMembershipDto (apps/api/src/modules/memberships/memberships.dto.ts:27) | `P:memberships.manage` | tenant cookie; no outlet-specific check found | `membership.created` (memberships.service.ts:177) | ✓ | — |
| `Get` | `/api/v1/members/:id/memberships` | `list` (`apps/api/src/modules/memberships/member-memberships.controller.ts:22`) | scalar query/path params | `P:memberships.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Get` | `/api/v1/memberships` | `list` (`apps/api/src/modules/memberships/memberships.controller.ts:18`) | ListMembershipsQueryDto (apps/api/src/modules/memberships/memberships.dto.ts:16) | `P:memberships.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Get` | `/api/v1/memberships/expiring` | `expiring` (`apps/api/src/modules/memberships/memberships.controller.ts:25`) | ExpiringMembershipsQueryDto (apps/api/src/modules/memberships/memberships.dto.ts:23) | `P:memberships.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Get` | `/api/v1/memberships/:id` | `get` (`apps/api/src/modules/memberships/memberships.controller.ts:34`) | scalar query/path params | `P:memberships.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Post` | `/api/v1/memberships/:id/activate` | `activate` (`apps/api/src/modules/memberships/memberships.controller.ts:40`) | scalar query/path params | `P:memberships.manage` | tenant cookie; no outlet-specific check found | `membership.activated` (memberships.service.ts:208) | ✓ | — |
| `Post` | `/api/v1/memberships/:id/renew` | `renew` (`apps/api/src/modules/memberships/memberships.controller.ts:46`) | RenewMembershipDto (apps/api/src/modules/memberships/memberships.dto.ts:34) | `P:memberships.manage` | tenant cookie; no outlet-specific check found | `membership.renewed` (memberships.service.ts:250) | ✓ | — |
| `Post` | `/api/v1/memberships/:id/freeze` | `freeze` (`apps/api/src/modules/memberships/memberships.controller.ts:56`) | FreezeMembershipDto (apps/api/src/modules/memberships/memberships.dto.ts:39) | `P:memberships.manage` | tenant cookie; no outlet-specific check found | `membership.frozen` (memberships.service.ts:317) | ✓ | — |
| `Post` | `/api/v1/memberships/:id/unfreeze` | `unfreeze` (`apps/api/src/modules/memberships/memberships.controller.ts:66`) | scalar query/path params | `P:memberships.manage` | tenant cookie; no outlet-specific check found | `membership.unfrozen` (memberships.service.ts:363) | ✓ | — |
| `Post` | `/api/v1/memberships/:id/cancel` | `cancel` (`apps/api/src/modules/memberships/memberships.controller.ts:72`) | CancelMembershipDto (apps/api/src/modules/memberships/memberships.dto.ts:44) | `P:memberships.manage` | tenant cookie; no outlet-specific check found | `membership.cancelled` (memberships.service.ts:407) | ✓ | — |

### 4.8 Attendance (17)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Get` | `/api/v1/attendance` | `list` (`apps/api/src/modules/attendance/attendance.controller.ts:24`) | AttendanceQueryDto (apps/api/src/modules/attendance/attendance.dto.ts:15) | `P:attendance.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Get` | `/api/v1/attendance/today` | `today` (`apps/api/src/modules/attendance/attendance.controller.ts:30`) | — | `P:attendance.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Get` | `/api/v1/attendance/inside` | `inside` (`apps/api/src/modules/attendance/attendance.controller.ts:36`) | — | `P:attendance.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Get` | `/api/v1/attendance/history` | `history` (`apps/api/src/modules/attendance/attendance.controller.ts:42`) | AttendanceQueryDto (apps/api/src/modules/attendance/attendance.dto.ts:15) | `P:attendance.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Get` | `/api/v1/attendance/report` | `report` (`apps/api/src/modules/attendance/attendance.controller.ts:48`) | AttendanceReportQueryDto (apps/api/src/modules/attendance/attendance.dto.ts:24) | `P:attendance.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Get` | `/api/v1/attendance/devices` | `devices` (`apps/api/src/modules/attendance/attendance.controller.ts:57`) | — | `P:attendance.view` | tenant cookie; no outlet-specific check found | — | ✓ | SENSITIVE |
| `Get` | `/api/v1/attendance/settings` | `settings` (`apps/api/src/modules/attendance/attendance.controller.ts:63`) | AttendanceSettingsQueryDto (apps/api/src/modules/attendance/attendance.dto.ts:61) | `P:attendance.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Post` | `/api/v1/attendance/check-in` | `checkIn` (`apps/api/src/modules/attendance/attendance.controller.ts:72`) | CheckInDto (apps/api/src/modules/attendance/attendance.dto.ts:29) | `P:attendance.checkin` | tenant cookie; no outlet-specific check found | `attendance.check_in` (attendance.service.ts:198) | — | no literal spec path |
| `Post` | `/api/v1/attendance/check-out` | `checkOut` (`apps/api/src/modules/attendance/attendance.controller.ts:78`) | CheckOutDto (apps/api/src/modules/attendance/attendance.dto.ts:37) | `P:attendance.checkout` | tenant cookie; no outlet-specific check found | `attendance.check_out` (attendance.service.ts:220) | — | no literal spec path |
| `Post` | `/api/v1/attendance/qr/token` | `qrToken` (`apps/api/src/modules/attendance/attendance.controller.ts:84`) | QrTokenDto (apps/api/src/modules/attendance/attendance.dto.ts:41) | `P:attendance.checkin` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/attendance/qr/verify` | `qrVerify` (`apps/api/src/modules/attendance/attendance.controller.ts:90`) | QrVerifyDto (apps/api/src/modules/attendance/attendance.dto.ts:45) | `P:attendance.checkin` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/attendance/qr/check-in` | `qrCheckIn` (`apps/api/src/modules/attendance/attendance.controller.ts:96`) | QrVerifyDto (apps/api/src/modules/attendance/attendance.dto.ts:45) | `P:attendance.checkin` | tenant cookie; no outlet-specific check found | `attendance.check_in` (attendance.service.ts:250) | ✓ | SENSITIVE |
| `Post` | `/api/v1/attendance/devices` | `createDevice` (`apps/api/src/modules/attendance/attendance.controller.ts:102`) | CreateDeviceDto (apps/api/src/modules/attendance/attendance.dto.ts:49) | `P:attendance.checkin` | tenant cookie; no outlet-specific check found | `attendance.device_created` (attendance.service.ts:309) | ✓ | SENSITIVE |
| `Post` | `/api/v1/attendance/devices/:id/test` | `testDevice` (`apps/api/src/modules/attendance/attendance.controller.ts:108`) | scalar query/path params | `P:attendance.checkin` | tenant cookie; no outlet-specific check found | `attendance.device_tested` (attendance.service.ts:334) | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/attendance/devices/:id/events` | `ingestEvent` (`apps/api/src/modules/attendance/attendance.controller.ts:114`) | DeviceEventDto (apps/api/src/modules/attendance/attendance.dto.ts:56) | `P:attendance.checkin` | tenant cookie; no outlet-specific check found | `attendance.device_check_in` (attendance.service.ts:423) | — | SENSITIVE; no literal spec path |
| `Put` | `/api/v1/attendance/settings` | `putSettings` (`apps/api/src/modules/attendance/attendance.controller.ts:128`) | UpsertAttendanceSettingsDto (apps/api/src/modules/attendance/attendance.dto.ts:65) | `P:attendance.checkin` | tenant cookie; no outlet-specific check found | `attendance.settings_updated` (attendance.service.ts:466) | — | no literal spec path |
| `Patch` | `/api/v1/attendance/settings` | `patchSettings` (`apps/api/src/modules/attendance/attendance.controller.ts:137`) | UpsertAttendanceSettingsDto (apps/api/src/modules/attendance/attendance.dto.ts:65) | `P:attendance.checkin` | tenant cookie; no outlet-specific check found | `attendance.settings_updated` (attendance.service.ts:466) | — | no literal spec path |

### 4.9 Fitness (37)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Get` | `/api/v1/fitness/trainers` | `listTrainers` (`apps/api/src/modules/fitness/fitness.controller.ts:46`) | ListTrainersQueryDto (apps/api/src/modules/fitness/fitness.dto.ts:20) | `E:fitness`, `P:trainers.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Post` | `/api/v1/fitness/trainers` | `createTrainer` (`apps/api/src/modules/fitness/fitness.controller.ts:52`) | CreateTrainerDto (apps/api/src/modules/fitness/fitness.dto.ts:25) | `E:fitness`, `P:trainers.manage` | tenant cookie; no outlet-specific check found | `fitness.trainer.create` (fitness.service.ts:140) | ✓ | — |
| `Get` | `/api/v1/fitness/trainers/:id` | `getTrainer` (`apps/api/src/modules/fitness/fitness.controller.ts:58`) | scalar query/path params | `E:fitness`, `P:trainers.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Patch` | `/api/v1/fitness/trainers/:id` | `updateTrainer` (`apps/api/src/modules/fitness/fitness.controller.ts:64`) | UpdateTrainerDto (apps/api/src/modules/fitness/fitness.dto.ts:34) | `E:fitness`, `P:trainers.manage` | tenant cookie; no outlet-specific check found | `fitness.trainer.update` (fitness.service.ts:174) | — | no literal spec path |
| `Get` | `/api/v1/fitness/trainers/:id/availability` | `listAvailability` (`apps/api/src/modules/fitness/fitness.controller.ts:74`) | scalar query/path params | `E:fitness`, `P:trainers.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Post` | `/api/v1/fitness/trainers/:id/availability` | `createAvailability` (`apps/api/src/modules/fitness/fitness.controller.ts:80`) | CreateAvailabilityDto (apps/api/src/modules/fitness/fitness.dto.ts:42) | `E:fitness`, `P:trainers.manage` | tenant cookie; no outlet-specific check found | `fitness.availability.create` (fitness.service.ts:215) | — | no literal spec path |
| `Delete` | `/api/v1/fitness/availability/:id` | `deleteAvailability` (`apps/api/src/modules/fitness/fitness.controller.ts:90`) | scalar query/path params | `E:fitness`, `P:trainers.manage` | tenant cookie; no outlet-specific check found | `fitness.availability.delete` (fitness.service.ts:237) | — | no literal spec path |
| `Get` | `/api/v1/fitness/trainers/:id/assignments` | `listTrainerAssignments` (`apps/api/src/modules/fitness/fitness.controller.ts:96`) | scalar query/path params | `E:fitness`, `P:trainers.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Post` | `/api/v1/fitness/trainers/:id/assignments` | `createTrainerAssignment` (`apps/api/src/modules/fitness/fitness.controller.ts:102`) | CreateTrainerAssignmentDto (apps/api/src/modules/fitness/fitness.dto.ts:48) | `E:fitness`, `P:trainers.manage` | tenant cookie; no outlet-specific check found | `fitness.trainer_assignment.create` (fitness.service.ts:286) | ✓ | — |
| `Delete` | `/api/v1/fitness/assignments/:id` | `deleteTrainerAssignment` (`apps/api/src/modules/fitness/fitness.controller.ts:112`) | scalar query/path params | `E:fitness`, `P:trainers.manage` | tenant cookie; no outlet-specific check found | `fitness.trainer_assignment.delete` (fitness.service.ts:301) | — | no literal spec path |
| `Get` | `/api/v1/fitness/sessions` | `listSessions` (`apps/api/src/modules/fitness/fitness.controller.ts:119`) | ListSessionsQueryDto (apps/api/src/modules/fitness/fitness.dto.ts:53) | `E:fitness`, `P:fitness.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Post` | `/api/v1/fitness/sessions` | `createSession` (`apps/api/src/modules/fitness/fitness.controller.ts:125`) | CreateTrainerSessionDto (apps/api/src/modules/fitness/fitness.dto.ts:60) | `E:fitness`, `P:fitness.manage` | tenant cookie; no outlet-specific check found | `fitness.session.create` (fitness.service.ts:393) | ✓ | Idempotency-Key required |
| `Post` | `/api/v1/fitness/sessions/:id/cancel` | `cancelSession` (`apps/api/src/modules/fitness/fitness.controller.ts:131`) | scalar query/path params | `E:fitness`, `P:fitness.manage` | tenant cookie; no outlet-specific check found | `trainer_session` (fitness.service.ts:421) | — | no literal spec path |
| `Post` | `/api/v1/fitness/sessions/:id/complete` | `completeSession` (`apps/api/src/modules/fitness/fitness.controller.ts:137`) | scalar query/path params | `E:fitness`, `P:fitness.manage` | tenant cookie; no outlet-specific check found | `trainer_session` (fitness.service.ts:421) | — | no literal spec path |
| `Get` | `/api/v1/fitness/exercises` | `listExercises` (`apps/api/src/modules/fitness/fitness.controller.ts:144`) | — | `E:fitness`, `P:fitness.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Post` | `/api/v1/fitness/exercises` | `createExercise` (`apps/api/src/modules/fitness/fitness.controller.ts:150`) | CreateExerciseDto (apps/api/src/modules/fitness/fitness.dto.ts:69) | `E:fitness`, `P:fitness.manage` | tenant cookie; no outlet-specific check found | `fitness.exercise.create` (fitness.service.ts:451) | — | no literal spec path |
| `Get` | `/api/v1/fitness/workout-plans` | `listWorkoutPlans` (`apps/api/src/modules/fitness/fitness.controller.ts:156`) | — | `E:fitness`, `P:fitness.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Post` | `/api/v1/fitness/workout-plans` | `createWorkoutPlan` (`apps/api/src/modules/fitness/fitness.controller.ts:162`) | CreateWorkoutPlanDto (apps/api/src/modules/fitness/fitness.dto.ts:76) | `E:fitness`, `P:fitness.manage` | tenant cookie; no outlet-specific check found | `fitness.workout_plan.create` (fitness.service.ts:493) | — | no literal spec path |
| `Get` | `/api/v1/fitness/workout-plans/:id` | `getWorkoutPlan` (`apps/api/src/modules/fitness/fitness.controller.ts:168`) | scalar query/path params | `E:fitness`, `P:fitness.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Put` | `/api/v1/fitness/workout-plans/:id/items` | `replaceWorkoutItems` (`apps/api/src/modules/fitness/fitness.controller.ts:174`) | WorkoutPlanItemsDto (apps/api/src/modules/fitness/fitness.dto.ts:90) | `E:fitness`, `P:fitness.manage` | tenant cookie; no outlet-specific check found | `fitness.workout_plan.items` (fitness.service.ts:531) | — | no literal spec path |
| `Post` | `/api/v1/fitness/workout-plans/:id/assign` | `assignWorkoutPlan` (`apps/api/src/modules/fitness/fitness.controller.ts:184`) | AssignPlanDto (apps/api/src/modules/fitness/fitness.dto.ts:112) | `E:fitness`, `P:fitness.manage` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Get` | `/api/v1/fitness/diet-plans` | `listDietPlans` (`apps/api/src/modules/fitness/fitness.controller.ts:195`) | — | `E:fitness`, `P:fitness.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Post` | `/api/v1/fitness/diet-plans` | `createDietPlan` (`apps/api/src/modules/fitness/fitness.controller.ts:201`) | CreateDietPlanDto (apps/api/src/modules/fitness/fitness.dto.ts:95) | `E:fitness`, `P:fitness.manage` | tenant cookie; no outlet-specific check found | `fitness.diet_plan.create` (fitness.service.ts:573) | — | no literal spec path |
| `Get` | `/api/v1/fitness/diet-plans/:id` | `getDietPlan` (`apps/api/src/modules/fitness/fitness.controller.ts:207`) | scalar query/path params | `E:fitness`, `P:fitness.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Put` | `/api/v1/fitness/diet-plans/:id/meals` | `replaceDietMeals` (`apps/api/src/modules/fitness/fitness.controller.ts:213`) | DietMealsDto (apps/api/src/modules/fitness/fitness.dto.ts:107) | `E:fitness`, `P:fitness.manage` | tenant cookie; no outlet-specific check found | `fitness.diet_plan.meals` (fitness.service.ts:600) | — | no literal spec path |
| `Post` | `/api/v1/fitness/diet-plans/:id/assign` | `assignDietPlan` (`apps/api/src/modules/fitness/fitness.controller.ts:223`) | AssignPlanDto (apps/api/src/modules/fitness/fitness.dto.ts:112) | `E:fitness`, `P:fitness.manage` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Get` | `/api/v1/fitness/members/:id` | `getMember` (`apps/api/src/modules/fitness/fitness.controller.ts:234`) | scalar query/path params | `E:fitness`, `P:fitness.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Get` | `/api/v1/fitness/members/:id/measurements` | `listMeasurements` (`apps/api/src/modules/fitness/fitness.controller.ts:240`) | scalar query/path params | `E:fitness`, `P:fitness.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Post` | `/api/v1/fitness/members/:id/measurements` | `createMeasurement` (`apps/api/src/modules/fitness/fitness.controller.ts:246`) | CreateMeasurementDto (apps/api/src/modules/fitness/fitness.dto.ts:118) | `E:fitness`, `P:fitness.manage` | tenant cookie; no outlet-specific check found | `fitness.measurement.create` (fitness.service.ts:651) | ✓ | — |
| `Get` | `/api/v1/fitness/members/:id/plans` | `listMemberPlans` (`apps/api/src/modules/fitness/fitness.controller.ts:256`) | scalar query/path params | `E:fitness`, `P:fitness.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Get` | `/api/v1/fitness/classes` | `listClasses` (`apps/api/src/modules/fitness/fitness.controller.ts:263`) | ListClassesQueryDto (apps/api/src/modules/fitness/fitness.dto.ts:126) | `E:fitness`, `P:classes.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Post` | `/api/v1/fitness/classes` | `createClass` (`apps/api/src/modules/fitness/fitness.controller.ts:269`) | CreateClassDto (apps/api/src/modules/fitness/fitness.dto.ts:131) | `E:fitness`, `P:classes.manage` | tenant cookie; no outlet-specific check found | `fitness.class.create` (fitness.service.ts:742) | ✓ | — |
| `Get` | `/api/v1/fitness/classes/:id` | `getClass` (`apps/api/src/modules/fitness/fitness.controller.ts:275`) | scalar query/path params | `E:fitness`, `P:classes.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Get` | `/api/v1/fitness/classes/:id/bookings` | `listBookings` (`apps/api/src/modules/fitness/fitness.controller.ts:281`) | scalar query/path params | `E:fitness`, `P:classes.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Get` | `/api/v1/fitness/classes/:id/waitlist` | `listWaitlist` (`apps/api/src/modules/fitness/fitness.controller.ts:287`) | scalar query/path params | `E:fitness`, `P:classes.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Post` | `/api/v1/fitness/classes/:id/bookings` | `bookClass` (`apps/api/src/modules/fitness/fitness.controller.ts:293`) | BookClassDto (apps/api/src/modules/fitness/fitness.dto.ts:141) | `E:fitness`, `P:classes.manage` | tenant cookie; no outlet-specific check found | `fitness.class.booking` (fitness.service.ts:870) | ✓ | Idempotency-Key required |
| `Delete` | `/api/v1/fitness/bookings/:id` | `cancelBooking` (`apps/api/src/modules/fitness/fitness.controller.ts:303`) | scalar query/path params | `E:fitness`, `P:classes.manage` | tenant cookie; no outlet-specific check found | `fitness.class.booking.cancel` (fitness.service.ts:937) | ✓ | — |

### 4.10 CRM (20)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Get` | `/api/v1/lead-sources` | `list` (`apps/api/src/modules/crm/crm.controller.ts:28`) | — | `P:enquiries.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Post` | `/api/v1/lead-sources` | `create` (`apps/api/src/modules/crm/crm.controller.ts:34`) | CreateLeadSourceDto (apps/api/src/modules/crm/crm.dto.ts:19) | `P:enquiries.manage` | tenant cookie; no outlet-specific check found | `lead_source.created` (crm.service.ts:231) | ✓ | — |
| `Get` | `/api/v1/enquiries` | `list` (`apps/api/src/modules/crm/crm.controller.ts:45`) | ListEnquiriesQueryDto (apps/api/src/modules/crm/crm.dto.ts:23) | `P:enquiries.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Post` | `/api/v1/enquiries` | `create` (`apps/api/src/modules/crm/crm.controller.ts:51`) | CreateEnquiryDto (apps/api/src/modules/crm/crm.dto.ts:30) | `P:enquiries.manage` | tenant cookie; no outlet-specific check found | `enquiry.created` (crm.service.ts:333) | ✓ | — |
| `Get` | `/api/v1/enquiries/:id` | `get` (`apps/api/src/modules/crm/crm.controller.ts:57`) | scalar query/path params | `P:enquiries.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Patch` | `/api/v1/enquiries/:id` | `update` (`apps/api/src/modules/crm/crm.controller.ts:63`) | UpdateEnquiryDto (apps/api/src/modules/crm/crm.dto.ts:41) | `P:enquiries.manage` | tenant cookie; no outlet-specific check found | `enquiry.updated` (crm.service.ts:374) | ✓ | — |
| `Post` | `/api/v1/enquiries/:id/assign` | `assign` (`apps/api/src/modules/crm/crm.controller.ts:73`) | AssignLeadDto (apps/api/src/modules/crm/crm.dto.ts:50) | `P:crm.assign` | tenant cookie; no outlet-specific check found | `enquiry.assigned` (crm.service.ts:410) | ✓ | — |
| `Get` | `/api/v1/enquiries/:id/activities` | `listActivities` (`apps/api/src/modules/crm/crm.controller.ts:83`) | scalar query/path params | `P:enquiries.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Post` | `/api/v1/enquiries/:id/activities` | `createActivity` (`apps/api/src/modules/crm/crm.controller.ts:89`) | CreateLeadActivityDto (apps/api/src/modules/crm/crm.dto.ts:55) | `P:enquiries.manage` | tenant cookie; no outlet-specific check found | `enquiry.activity_added` (crm.service.ts:443) | ✓ | — |
| `Get` | `/api/v1/enquiries/:id/follow-ups` | `listFollowUps` (`apps/api/src/modules/crm/crm.controller.ts:99`) | scalar query/path params | `P:enquiries.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Post` | `/api/v1/enquiries/:id/follow-ups` | `createFollowUp` (`apps/api/src/modules/crm/crm.controller.ts:105`) | CreateFollowUpDto (apps/api/src/modules/crm/crm.dto.ts:60) | `P:enquiries.manage` | tenant cookie; no outlet-specific check found | `follow_up.created` (crm.service.ts:478) | — | no literal spec path |
| `Post` | `/api/v1/enquiries/:id/follow-ups/:followUpId/complete` | `completeFollowUp` (`apps/api/src/modules/crm/crm.controller.ts:115`) | CompleteFollowUpDto (apps/api/src/modules/crm/crm.dto.ts:66) | `P:enquiries.manage` | tenant cookie; no outlet-specific check found | `follow_up.completed` (crm.service.ts:505) | — | no literal spec path |
| `Post` | `/api/v1/enquiries/:id/convert` | `convert` (`apps/api/src/modules/crm/crm.controller.ts:126`) | ConvertEnquiryDto (apps/api/src/modules/crm/crm.dto.ts:71) | `P:enquiries.manage` | tenant cookie; no outlet-specific check found | `enquiry.converted` (crm.service.ts:618) | ✓ | — |
| `Get` | `/api/v1/crm/pipeline` | `pipeline` (`apps/api/src/modules/crm/crm.controller.ts:141`) | — | `P:enquiries.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Get` | `/api/v1/crm/tasks` | `listTasks` (`apps/api/src/modules/crm/crm.controller.ts:147`) | ListTasksQueryDto (apps/api/src/modules/crm/crm.dto.ts:79) | `P:enquiries.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Post` | `/api/v1/crm/tasks` | `createTask` (`apps/api/src/modules/crm/crm.controller.ts:153`) | CreateTaskDto (apps/api/src/modules/crm/crm.dto.ts:84) | `P:enquiries.manage` | tenant cookie; no outlet-specific check found | `crm_task.created` (crm.service.ts:669) | — | no literal spec path |
| `Patch` | `/api/v1/crm/tasks/:id` | `updateTask` (`apps/api/src/modules/crm/crm.controller.ts:159`) | UpdateTaskDto (apps/api/src/modules/crm/crm.dto.ts:93) | `P:enquiries.manage` | tenant cookie; no outlet-specific check found | `crm_task.updated` (crm.service.ts:692) | — | no literal spec path |
| `Get` | `/api/v1/trials` | `list` (`apps/api/src/modules/crm/crm.controller.ts:174`) | ListTrialsQueryDto (apps/api/src/modules/crm/crm.dto.ts:101) | `P:enquiries.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Post` | `/api/v1/trials` | `create` (`apps/api/src/modules/crm/crm.controller.ts:180`) | CreateTrialDto (apps/api/src/modules/crm/crm.dto.ts:106) | `P:enquiries.manage` | tenant cookie; no outlet-specific check found | `trial.created` (crm.service.ts:756) | — | no literal spec path |
| `Patch` | `/api/v1/trials/:id` | `update` (`apps/api/src/modules/crm/crm.controller.ts:186`) | UpdateTrialDto (apps/api/src/modules/crm/crm.dto.ts:115) | `P:enquiries.manage` | tenant cookie; no outlet-specific check found | `trial.updated` (crm.service.ts:776) | — | no literal spec path |

### 4.11 Finance (10)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Get` | `/api/v1/finance/overview` | `overview` (`apps/api/src/modules/finance/finance.controller.ts:19`) | — | `P:finance.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Get` | `/api/v1/finance/ledger` | `ledger` (`apps/api/src/modules/finance/finance.controller.ts:25`) | FinanceRangeQueryDto (apps/api/src/modules/finance/finance.dto.ts:18) | `P:finance.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Get` | `/api/v1/finance/journal-entries` | `journalEntries` (`apps/api/src/modules/finance/finance.controller.ts:31`) | — | `P:finance.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Post` | `/api/v1/finance/journal-entries/:id/reverse` | `reverse` (`apps/api/src/modules/finance/finance.controller.ts:37`) | ReverseJournalEntryDto (apps/api/src/modules/finance/finance.dto.ts:60) | `P:finance.view` | tenant cookie; no outlet-specific check found | `finance.journal_reversed` (finance.service.ts:171) | — | no literal spec path |
| `Get` | `/api/v1/finance/reports` | `reports` (`apps/api/src/modules/finance/finance.controller.ts:47`) | FinanceReportQueryDto (apps/api/src/modules/finance/finance.dto.ts:27) | `P:finance.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Get` | `/api/v1/expense-categories` | `categories` (`apps/api/src/modules/finance/finance.controller.ts:53`) | — | `P:finance.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Post` | `/api/v1/expense-categories` | `createCategory` (`apps/api/src/modules/finance/finance.controller.ts:59`) | CreateExpenseCategoryDto (apps/api/src/modules/finance/finance.dto.ts:33) | `P:expenses.manage` | tenant cookie; no outlet-specific check found | `expense_category.created` (finance.service.ts:212) | — | no literal spec path |
| `Get` | `/api/v1/expenses` | `expenses` (`apps/api/src/modules/finance/finance.controller.ts:65`) | FinanceRangeQueryDto (apps/api/src/modules/finance/finance.dto.ts:18) | `P:finance.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Post` | `/api/v1/expenses` | `createExpense` (`apps/api/src/modules/finance/finance.controller.ts:71`) | CreateExpenseDto (apps/api/src/modules/finance/finance.dto.ts:38) | `P:expenses.manage` | tenant cookie; no outlet-specific check found | `expense.created` (finance.service.ts:298) | — | no literal spec path |
| `Patch` | `/api/v1/expenses/:id` | `updateExpense` (`apps/api/src/modules/finance/finance.controller.ts:77`) | UpdateExpenseDto (apps/api/src/modules/finance/finance.dto.ts:49) | `P:expenses.manage` | tenant cookie; no outlet-specific check found | `expense.updated` (finance.service.ts:333) | — | no literal spec path |

### 4.12 Invoices (7)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Get` | `/api/v1/invoices` | `list` (`apps/api/src/modules/payments/invoices.controller.ts:16`) | InvoiceQueryDto (apps/api/src/modules/payments/invoices.dto.ts:44) | `P:payments.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Post` | `/api/v1/invoices` | `create` (`apps/api/src/modules/payments/invoices.controller.ts:22`) | CreateInvoiceDto (apps/api/src/modules/payments/invoices.dto.ts:32) | `P:payments.create` | tenant cookie; no outlet-specific check found | `invoice.created` (invoices.service.ts:190); `invoice.issued` (invoices.service.ts:191) | ✓ | — |
| `Get` | `/api/v1/invoices/by-number/:number` | `getByNumber` (`apps/api/src/modules/payments/invoices.controller.ts:28`) | scalar query/path params | `P:payments.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Get` | `/api/v1/invoices/:id` | `get` (`apps/api/src/modules/payments/invoices.controller.ts:34`) | scalar query/path params | `P:payments.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Get` | `/api/v1/invoices/:id/pdf` | `pdf` (`apps/api/src/modules/payments/invoices.controller.ts:40`) | scalar query/path params | `P:payments.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Post` | `/api/v1/invoices/:id/issue` | `issue` (`apps/api/src/modules/payments/invoices.controller.ts:54`) | scalar query/path params | `P:payments.create` | tenant cookie; no outlet-specific check found | `invoice.issued` (invoices.service.ts:212) | — | no literal spec path |
| `Post` | `/api/v1/invoices/:id/credit-notes` | `creditNote` (`apps/api/src/modules/payments/invoices.controller.ts:60`) | CreditNoteDto (apps/api/src/modules/payments/invoices.dto.ts:54) | `P:payments.create` | tenant cookie; no outlet-specific check found | `invoice.credit_note_created` (invoices.service.ts:276) | — | no literal spec path |

### 4.13 Payments (7)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Post` | `/api/v1/payments/checkout` | `checkout` (`apps/api/src/modules/payments/payments.controller.ts:46`) | CreateCheckoutDto (apps/api/src/modules/payments/payments.dto.ts:42) | `Inactive`, `P:payments.create` | tenant cookie; no outlet-specific check found | `payment.checkout_created` (payments.service.ts:232) | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/payments/verify` | `verify` (`apps/api/src/modules/payments/payments.controller.ts:52`) | VerifyCheckoutDto (apps/api/src/modules/payments/payments.dto.ts:47) | `Inactive`, `P:payments.create` | tenant cookie; no outlet-specific check found | `payment.verified` (payments.service.ts:253) | — | SENSITIVE; no literal spec path |
| `Get` | `/api/v1/payments` | `list` (`apps/api/src/modules/payments/payments.controller.ts:58`) | PaymentQueryDto (apps/api/src/modules/payments/payments.dto.ts:18) | `Inactive`, `P:payments.view` | tenant cookie; no outlet-specific check found | — | ✓ | SENSITIVE |
| `Post` | `/api/v1/payments` | `create` (`apps/api/src/modules/payments/payments.controller.ts:64`) | CreatePaymentDto (apps/api/src/modules/payments/payments.dto.ts:27) | `Inactive`, `P:payments.create` | tenant cookie; no outlet-specific check found | `payment.created` (payments.service.ts:172) | ✓ | Idempotency-Key required; SENSITIVE |
| `Get` | `/api/v1/payments/:id` | `get` (`apps/api/src/modules/payments/payments.controller.ts:70`) | scalar query/path params | `Inactive`, `P:payments.view` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/payments/:id/refund` | `refund` (`apps/api/src/modules/payments/payments.controller.ts:76`) | RefundPaymentDto (apps/api/src/modules/payments/payments.dto.ts:37) | `Inactive`, `P:payments.refund` | tenant cookie; no outlet-specific check found | `payment.refunded` (payments.service.ts:269) | ✓ | Idempotency-Key required; SENSITIVE |
| `Post` | `/api/v1/webhooks/razorpay` | `handle` (`apps/api/src/modules/payments/payments.controller.ts:91`) | unknown + Zod schema | `Public` | public; no tenant | `payment.captured / payment.refunded via webhook` (payments.service.ts:488; payment-webhook.service.ts:52,78) | ✓ | SENSITIVE |

### 4.14 Notifications (7)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Get` | `/api/v1/notifications` | `list` (`apps/api/src/modules/notifications/notifications.controller.ts:39`) | ListNotificationsDto (apps/api/src/modules/notifications/notifications.dto.ts:30) | `P:notifications.view` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/notifications/send` | `send` (`apps/api/src/modules/notifications/notifications.controller.ts:45`) | SendNotificationDto (apps/api/src/modules/notifications/notifications.dto.ts:18) | `P:whatsapp.manage+email.manage` | tenant cookie; no outlet-specific check found | — | ✓ | Idempotency-Key required; SENSITIVE |
| `Get` | `/api/v1/notifications/consents` | `consents` (`apps/api/src/modules/notifications/notifications.controller.ts:55`) | scalar query/path params | `P:notifications.view` | tenant cookie; no outlet-specific check found | — | ✓ | SENSITIVE |
| `Post` | `/api/v1/notifications/consents` | `setConsent` (`apps/api/src/modules/notifications/notifications.controller.ts:61`) | SetConsentDto (apps/api/src/modules/notifications/notifications.dto.ts:37) | `P:whatsapp.manage+email.manage` | tenant cookie; no outlet-specific check found | — | ✓ | SENSITIVE |
| `Get` | `/api/v1/notifications/suppressions` | `suppressions` (`apps/api/src/modules/notifications/notifications.controller.ts:67`) | — | `P:notifications.view` | tenant cookie; no outlet-specific check found | — | ✓ | SENSITIVE |
| `Post` | `/api/v1/notifications/suppressions` | `suppress` (`apps/api/src/modules/notifications/notifications.controller.ts:73`) | SuppressDto (apps/api/src/modules/notifications/notifications.dto.ts:45) | `P:whatsapp.manage+email.manage` | tenant cookie; no outlet-specific check found | — | ✓ | SENSITIVE |
| `Delete` | `/api/v1/notifications/suppressions/:id` | `unsuppress` (`apps/api/src/modules/notifications/notifications.controller.ts:79`) | scalar query/path params | `P:whatsapp.manage+email.manage` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |

### 4.15 WhatsApp integrations (16)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Get` | `/api/v1/integrations/whatsapp` | `list` (`apps/api/src/modules/whatsapp/whatsapp.controller.ts:47`) | — | `E:whatsapp`, `P:whatsapp.manage` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/integrations/whatsapp/connect` | `connect` (`apps/api/src/modules/whatsapp/whatsapp.controller.ts:53`) | ConnectWhatsAppDto (apps/api/src/modules/whatsapp/whatsapp.dto.ts:23) | `E:whatsapp`, `P:whatsapp.manage` | tenant cookie; no outlet-specific check found | `whatsapp.connected` (whatsapp.service.ts:226) | ✓ | SENSITIVE |
| `Post` | `/api/v1/integrations/whatsapp/:id/test` | `test` (`apps/api/src/modules/whatsapp/whatsapp.controller.ts:59`) | scalar query/path params | `E:whatsapp`, `P:whatsapp.manage` | tenant cookie; no outlet-specific check found | — | ✓ | SENSITIVE |
| `Post` | `/api/v1/integrations/whatsapp/:id/disconnect` | `disconnect` (`apps/api/src/modules/whatsapp/whatsapp.controller.ts:65`) | scalar query/path params | `E:whatsapp`, `P:whatsapp.manage` | tenant cookie; no outlet-specific check found | `whatsapp.disconnected` (whatsapp.service.ts:276) | — | SENSITIVE; no literal spec path |
| `Get` | `/api/v1/whatsapp/templates` | `templates` (`apps/api/src/modules/whatsapp/whatsapp.controller.ts:77`) | scalar query/path params | `E:whatsapp`, `P:whatsapp.manage` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/whatsapp/templates/sync` | `syncTemplates` (`apps/api/src/modules/whatsapp/whatsapp.controller.ts:83`) | SyncTemplatesDto (apps/api/src/modules/whatsapp/whatsapp.dto.ts:40) | `E:whatsapp`, `P:whatsapp.manage` | tenant cookie; no outlet-specific check found | — | ✓ | SENSITIVE |
| `Get` | `/api/v1/whatsapp/messages` | `messages` (`apps/api/src/modules/whatsapp/whatsapp.controller.ts:89`) | ListWhatsAppMessagesDto (apps/api/src/modules/whatsapp/whatsapp.dto.ts:53) | `E:whatsapp`, `P:whatsapp.manage` | tenant cookie; no outlet-specific check found | — | ✓ | SENSITIVE |
| `Post` | `/api/v1/whatsapp/messages` | `send` (`apps/api/src/modules/whatsapp/whatsapp.controller.ts:95`) | SendWhatsAppDto (apps/api/src/modules/whatsapp/whatsapp.dto.ts:46) | `E:whatsapp`, `P:whatsapp.manage` | tenant cookie; no outlet-specific check found | — | ✓ | Idempotency-Key required; SENSITIVE |
| `Get` | `/api/v1/whatsapp/conversations` | `conversations` (`apps/api/src/modules/whatsapp/whatsapp.controller.ts:104`) | scalar query/path params | `E:whatsapp`, `P:whatsapp.manage` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |
| `Patch` | `/api/v1/whatsapp/conversations/:id` | `assign` (`apps/api/src/modules/whatsapp/whatsapp.controller.ts:110`) | AssignConversationDto (apps/api/src/modules/whatsapp/whatsapp.dto.ts:60) | `E:whatsapp`, `P:whatsapp.manage` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |
| `Get` | `/api/v1/whatsapp/conversations/:id/messages` | `conversationMessages` (`apps/api/src/modules/whatsapp/whatsapp.controller.ts:120`) | scalar query/path params | `E:whatsapp`, `P:whatsapp.manage` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/whatsapp/conversations/:id/messages` | `reply` (`apps/api/src/modules/whatsapp/whatsapp.controller.ts:126`) | ConversationReplyDto (apps/api/src/modules/whatsapp/whatsapp.dto.ts:64) | `E:whatsapp`, `P:whatsapp.manage` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |
| `Get` | `/api/v1/whatsapp/campaigns` | `campaigns` (`apps/api/src/modules/whatsapp/whatsapp.controller.ts:136`) | ListCampaignsDto (apps/api/src/modules/whatsapp/whatsapp.dto.ts:80) | `E:whatsapp`, `P:whatsapp.manage` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/whatsapp/campaigns` | `createCampaign` (`apps/api/src/modules/whatsapp/whatsapp.controller.ts:142`) | CreateWhatsAppCampaignDto (apps/api/src/modules/whatsapp/whatsapp.dto.ts:68) | `E:whatsapp`, `P:whatsapp.manage` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/whatsapp/campaigns/:id/schedule` | `scheduleCampaign` (`apps/api/src/modules/whatsapp/whatsapp.controller.ts:148`) | ScheduleCampaignDto (apps/api/src/modules/whatsapp/whatsapp.dto.ts:76) | `E:whatsapp`, `P:whatsapp.manage` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/whatsapp/campaigns/:id/send` | `sendCampaign` (`apps/api/src/modules/whatsapp/whatsapp.controller.ts:158`) | scalar query/path params | `E:whatsapp`, `P:whatsapp.manage` | tenant cookie; no outlet-specific check found | — | — | Idempotency-Key required; SENSITIVE; no literal spec path |

### 4.16 Email integrations (12)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Get` | `/api/v1/integrations/email` | `list` (`apps/api/src/modules/email/email.controller.ts:44`) | — | `E:email`, `P:email.manage` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/integrations/email/connect` | `connect` (`apps/api/src/modules/email/email.controller.ts:50`) | ConnectEmailDto (apps/api/src/modules/email/email.dto.ts:19) | `E:email`, `P:email.manage` | tenant cookie; no outlet-specific check found | `email.connected` (email.service.ts:144) | ✓ | SENSITIVE |
| `Post` | `/api/v1/integrations/email/:id/test` | `test` (`apps/api/src/modules/email/email.controller.ts:56`) | scalar query/path params | `E:email`, `P:email.manage` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/integrations/email/:id/disconnect` | `disconnect` (`apps/api/src/modules/email/email.controller.ts:62`) | scalar query/path params | `E:email`, `P:email.manage` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |
| `Get` | `/api/v1/email/templates` | `templates` (`apps/api/src/modules/email/email.controller.ts:74`) | — | `E:email`, `P:email.manage` | tenant cookie; no outlet-specific check found | — | ✓ | SENSITIVE |
| `Post` | `/api/v1/email/templates` | `createTemplate` (`apps/api/src/modules/email/email.controller.ts:80`) | EmailTemplateDto (apps/api/src/modules/email/email.dto.ts:26) | `E:email`, `P:email.manage` | tenant cookie; no outlet-specific check found | — | ✓ | SENSITIVE |
| `Patch` | `/api/v1/email/templates/:id` | `updateTemplate` (`apps/api/src/modules/email/email.controller.ts:86`) | UpdateEmailTemplateDto (apps/api/src/modules/email/email.dto.ts:33) | `E:email`, `P:email.manage` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |
| `Get` | `/api/v1/email/campaigns` | `campaigns` (`apps/api/src/modules/email/email.controller.ts:96`) | — | `E:email`, `P:email.manage` | tenant cookie; no outlet-specific check found | — | ✓ | SENSITIVE |
| `Post` | `/api/v1/email/campaigns` | `createCampaign` (`apps/api/src/modules/email/email.controller.ts:102`) | CreateEmailCampaignDto (apps/api/src/modules/email/email.dto.ts:40) | `E:email`, `P:email.manage` | tenant cookie; no outlet-specific check found | — | ✓ | SENSITIVE |
| `Post` | `/api/v1/email/campaigns/:id/schedule` | `scheduleCampaign` (`apps/api/src/modules/email/email.controller.ts:108`) | ScheduleEmailCampaignDto (apps/api/src/modules/email/email.dto.ts:48) | `E:email`, `P:email.manage` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/email/campaigns/:id/send` | `sendCampaign` (`apps/api/src/modules/email/email.controller.ts:118`) | scalar query/path params | `E:email`, `P:email.manage` | tenant cookie; no outlet-specific check found | — | ✓ | Idempotency-Key required; SENSITIVE |
| `Get` | `/api/v1/email/events` | `events` (`apps/api/src/modules/email/email.controller.ts:124`) | ListEmailEventsDto (apps/api/src/modules/email/email.dto.ts:52) | `E:email`, `P:email.manage` | tenant cookie; no outlet-specific check found | — | — | SENSITIVE; no literal spec path |

### 4.17 Automation (22)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Get` | `/api/v1/automation/workflows` | `workflows` (`apps/api/src/modules/automation/automation.controller.ts:49`) | — | `E:automation`, `P:automation.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Post` | `/api/v1/automation/workflows` | `createWorkflow` (`apps/api/src/modules/automation/automation.controller.ts:55`) | CreateWorkflowDto (apps/api/src/modules/automation/automation.dto.ts:8) | `E:automation`, `P:automation.manage` | tenant cookie; no outlet-specific check found | `AUTOMATION_WORKFLOW_CREATED` (automation.service.ts:143) | ✓ | Idempotency-Key required |
| `Get` | `/api/v1/automation/workflows/:id` | `workflow` (`apps/api/src/modules/automation/automation.controller.ts:62`) | scalar query/path params | `E:automation`, `P:automation.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Patch` | `/api/v1/automation/workflows/:id` | `updateWorkflow` (`apps/api/src/modules/automation/automation.controller.ts:68`) | UpdateWorkflowDto (apps/api/src/modules/automation/automation.dto.ts:16) | `E:automation`, `P:automation.manage` | tenant cookie; no outlet-specific check found | `AUTOMATION_WORKFLOW_UPDATED` (automation.service.ts:201) | ✓ | If-Match required |
| `Post` | `/api/v1/automation/workflows/:id/validate` | `validate` (`apps/api/src/modules/automation/automation.controller.ts:80`) | GraphDto (apps/api/src/modules/automation/automation.dto.ts:24) | `E:automation`, `HTTP200`, `P:automation.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Post` | `/api/v1/automation/workflows/:id/test` | `test` (`apps/api/src/modules/automation/automation.controller.ts:87`) | TestWorkflowDto (apps/api/src/modules/automation/automation.dto.ts:28) | `E:automation`, `P:automation.manage` | tenant cookie; no outlet-specific check found | — | — | Idempotency-Key required; no literal spec path |
| `Post` | `/api/v1/automation/workflows/:id/publish` | `publish` (`apps/api/src/modules/automation/automation.controller.ts:94`) | scalar query/path params | `E:automation`, `P:automation.manage` | tenant cookie; no outlet-specific check found | `AUTOMATION_WORKFLOW_PUBLISHED` (automation.service.ts:268) | ✓ | Idempotency-Key required |
| `Post` | `/api/v1/automation/workflows/:id/pause` | `pause` (`apps/api/src/modules/automation/automation.controller.ts:101`) | scalar query/path params | `E:automation`, `P:automation.manage` | tenant cookie; no outlet-specific check found | `AUTOMATION_WORKFLOW_PAUSED` (automation.service.ts:280) | — | Idempotency-Key required; no literal spec path |
| `Post` | `/api/v1/automation/workflows/:id/duplicate` | `duplicate` (`apps/api/src/modules/automation/automation.controller.ts:108`) | DuplicateWorkflowDto (apps/api/src/modules/automation/automation.dto.ts:34) | `E:automation`, `P:automation.manage` | tenant cookie; no outlet-specific check found | — | — | Idempotency-Key required; no literal spec path |
| `Post` | `/api/v1/automation/workflows/:id/webhook-secret` | `webhookSecret` (`apps/api/src/modules/automation/automation.controller.ts:119`) | unknown + Zod schema | `E:automation`, `P:automation.manage` | tenant cookie; no outlet-specific check found | — | ✓ | Idempotency-Key required; SENSITIVE |
| `Get` | `/api/v1/automation/workflows/:id/schedules` | `schedules` (`apps/api/src/modules/automation/automation.controller.ts:132`) | scalar query/path params | `E:automation`, `P:automation.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Post` | `/api/v1/automation/workflows/:id/schedules` | `createSchedule` (`apps/api/src/modules/automation/automation.controller.ts:138`) | CreateScheduleDto (apps/api/src/modules/automation/automation.dto.ts:56) | `E:automation`, `P:automation.manage` | tenant cookie; no outlet-specific check found | — | — | Idempotency-Key required; no literal spec path |
| `Patch` | `/api/v1/automation/schedules/:id` | `updateSchedule` (`apps/api/src/modules/automation/automation.controller.ts:149`) | UpdateScheduleDto (apps/api/src/modules/automation/automation.dto.ts:63) | `E:automation`, `P:automation.manage` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Delete` | `/api/v1/automation/schedules/:id` | `deleteSchedule` (`apps/api/src/modules/automation/automation.controller.ts:155`) | scalar query/path params | `E:automation`, `P:automation.manage` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Get` | `/api/v1/automation/executions` | `executions` (`apps/api/src/modules/automation/automation.controller.ts:161`) | ListExecutionsDto (apps/api/src/modules/automation/automation.dto.ts:38) | `E:automation`, `P:automation.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Get` | `/api/v1/automation/executions/:id` | `execution` (`apps/api/src/modules/automation/automation.controller.ts:167`) | scalar query/path params | `E:automation`, `P:automation.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Post` | `/api/v1/automation/executions/:id/cancel` | `cancel` (`apps/api/src/modules/automation/automation.controller.ts:173`) | scalar query/path params | `E:automation`, `P:automation.manage` | tenant cookie; no outlet-specific check found | `AUTOMATION_EXECUTION_CANCELLED` (automation.service.ts:410) | ✓ | Idempotency-Key required |
| `Post` | `/api/v1/automation/executions/:id/retry` | `retry` (`apps/api/src/modules/automation/automation.controller.ts:180`) | StartRetryDto (apps/api/src/modules/automation/automation.dto.ts:75) | `E:automation`, `P:automation.manage` | tenant cookie; no outlet-specific check found | `AUTOMATION_EXECUTION_RETRIED` (automation.service.ts:423) | ✓ | Idempotency-Key required |
| `Get` | `/api/v1/automation/triggers` | `triggers` (`apps/api/src/modules/automation/automation.controller.ts:191`) | — | `E:automation`, `P:automation.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Get` | `/api/v1/automation/actions` | `actions` (`apps/api/src/modules/automation/automation.controller.ts:197`) | — | `E:automation`, `P:automation.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Get` | `/api/v1/automation/templates` | `templates` (`apps/api/src/modules/automation/automation.controller.ts:203`) | — | `E:automation`, `P:automation.view` | tenant cookie; no outlet-specific check found | — | — | no literal spec path |
| `Post` | `/api/v1/automation/events` | `publishEvent` (`apps/api/src/modules/automation/automation.controller.ts:209`) | PublishEventDto (apps/api/src/modules/automation/automation.dto.ts:46) | `E:automation`, `P:automation.manage` | tenant cookie; no outlet-specific check found | — | ✓ | Idempotency-Key required |

### 4.18 Member portal (35)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Post` | `/api/v1/member/auth/login` | `login` (`apps/api/src/modules/member-portal/member-auth.controller.ts:43`) | MemberLoginDto (apps/api/src/modules/member-portal/member-portal.dto.ts:16) | `AllowAnonymous`, `HTTP200`, `FPWD` | session optional; no tenant | `member.auth.login` (member-auth.service.ts:416) | ✓ | SENSITIVE |
| `Post` | `/api/v1/member/auth/otp/request` | `otpRequest` (`apps/api/src/modules/member-portal/member-auth.controller.ts:61`) | AuthOtpRequestDto (apps/api/src/platform/auth/otp.dto.ts:77) | `HTTP200`, `AllowAnonymous`, `FINT` | session optional; no tenant | `auth.otp.requested` (otp.service.ts:189) | ✓ | SENSITIVE |
| `Post` | `/api/v1/member/auth/otp/resend` | `otpResend` (`apps/api/src/modules/member-portal/member-auth.controller.ts:69`) | AuthOtpResendDto (apps/api/src/platform/auth/otp.dto.ts:85) | `HTTP200`, `AllowAnonymous`, `FINT` | session optional; no tenant | `auth.otp.resent` (otp.service.ts:232) | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/member/auth/otp/verify` | `otpVerify` (`apps/api/src/modules/member-portal/member-auth.controller.ts:77`) | AuthOtpVerifyDto (apps/api/src/platform/auth/otp.dto.ts:90) | `HTTP200`, `AllowAnonymous`, `FINT` | session optional; no tenant | `member.auth.otp_login` (member-auth.service.ts:567) | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/member/auth/reset-password` | `resetPassword` (`apps/api/src/modules/member-portal/member-auth.controller.ts:101`) | PasswordResetWithOtpDto (apps/api/src/platform/auth/otp.dto.ts:108) | `HTTP200`, `AllowAnonymous`, `FINT` | session optional; no tenant | `member.auth.password_reset` (member-auth.service.ts:646) | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/member/auth/google/start` | `googleStart` (`apps/api/src/modules/member-portal/member-auth.controller.ts:109`) | GoogleStartDto (apps/api/src/platform/auth/otp.dto.ts:97) | `HTTP200`, `AllowAnonymous`, `FINT` | session optional; no tenant | — | — | SENSITIVE; no literal spec path |
| `Get` | `/api/v1/member/auth/google/callback` | `googleCallbackGet` (`apps/api/src/modules/member-portal/member-auth.controller.ts:117`) | GoogleCallbackDto (apps/api/src/platform/auth/otp.dto.ts:56) | `AllowAnonymous`, `FINT` | session optional; no tenant | `member.auth.google_login` (auth.service.ts:575) | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/member/auth/google/callback` | `googleCallbackPost` (`apps/api/src/modules/member-portal/member-auth.controller.ts:124`) | GoogleCallbackDto (apps/api/src/platform/auth/otp.dto.ts:56) | `HTTP200`, `AllowAnonymous`, `FINT` | session optional; no tenant | `member.auth.google_login` (auth.service.ts:575) | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/member/auth/refresh` | `refresh` (`apps/api/src/modules/member-portal/member-auth.controller.ts:136`) | — | `AllowAnonymous`, `HTTP200` | session optional; no tenant | — | ✓ | SENSITIVE |
| `Post` | `/api/v1/member/auth/logout` | `logout` (`apps/api/src/modules/member-portal/member-auth.controller.ts:150`) | — | `AllowAnonymous`, `HTTP200` | session optional; no tenant | — | ✓ | SENSITIVE |
| `Get` | `/api/v1/member/auth/me` | `me` (`apps/api/src/modules/member-portal/member-auth.controller.ts:165`) | — | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | — | ✓ | SENSITIVE |
| `Post` | `/api/v1/member-invitations` | `create` (`apps/api/src/modules/member-portal/member-invitation.controller.ts:23`) | CreateMemberInvitationDto (apps/api/src/modules/member-portal/member-portal.dto.ts:21) | `P:members.update`, `FPWD` | tenant cookie; no outlet-specific check found | `member.portal_invitation.created` (member-auth.service.ts:225) | ✓ | SENSITIVE |
| `Post` | `/api/v1/member-invitations/accept` | `accept` (`apps/api/src/modules/member-portal/member-invitation.controller.ts:30`) | AcceptMemberInvitationDto (apps/api/src/modules/member-portal/member-portal.dto.ts:26) | `AllowAnonymous`, `HTTP200`, `FPWD` | session optional; no tenant | `member.portal_invitation.accepted` (member-auth.service.ts:368) | ✓ | SENSITIVE |
| `Get` | `/api/v1/member/profile` | `profile` (`apps/api/src/modules/member-portal/member-portal.controller.ts:52`) | — | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | — | ✓ | — |
| `Patch` | `/api/v1/member/profile` | `updateProfile` (`apps/api/src/modules/member-portal/member-portal.controller.ts:57`) | UpdateMemberProfileDto (apps/api/src/modules/member-portal/member-portal.dto.ts:32) | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | — | ✓ | — |
| `Get` | `/api/v1/member/card` | `card` (`apps/api/src/modules/member-portal/member-portal.controller.ts:65`) | — | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | — | — | no literal spec path |
| `Post` | `/api/v1/member/qr` | `qr` (`apps/api/src/modules/member-portal/member-portal.controller.ts:70`) | — | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | — | ✓ | SENSITIVE |
| `Get` | `/api/v1/member/membership` | `membership` (`apps/api/src/modules/member-portal/member-portal.controller.ts:75`) | — | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | — | — | no literal spec path |
| `Get` | `/api/v1/member/attendance` | `attendance` (`apps/api/src/modules/member-portal/member-portal.controller.ts:80`) | MemberPageQueryDto (apps/api/src/modules/member-portal/member-portal.dto.ts:62) | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | — | — | no literal spec path |
| `Get` | `/api/v1/member/payments` | `payments` (`apps/api/src/modules/member-portal/member-portal.controller.ts:88`) | MemberPageQueryDto (apps/api/src/modules/member-portal/member-portal.dto.ts:62) | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | — | — | SENSITIVE; no literal spec path |
| `Get` | `/api/v1/member/invoices` | `invoices` (`apps/api/src/modules/member-portal/member-portal.controller.ts:96`) | MemberPageQueryDto (apps/api/src/modules/member-portal/member-portal.dto.ts:62) | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | — | — | no literal spec path |
| `Post` | `/api/v1/member/renewal/checkout` | `renewalCheckout` (`apps/api/src/modules/member-portal/member-portal.controller.ts:104`) | MemberRenewalDto (apps/api/src/modules/member-portal/member-portal.dto.ts:58) | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | `member.renewal_checkout` (member-portal.service.ts:298); `member.renewal_checkout.mock` (member-portal.service.ts:347) | ✓ | SENSITIVE |
| `Get` | `/api/v1/member/workouts` | `workouts` (`apps/api/src/modules/member-portal/member-portal.controller.ts:112`) | — | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | — | — | no literal spec path |
| `Get` | `/api/v1/member/diet` | `diet` (`apps/api/src/modules/member-portal/member-portal.controller.ts:117`) | — | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | — | — | no literal spec path |
| `Get` | `/api/v1/member/progress` | `progress` (`apps/api/src/modules/member-portal/member-portal.controller.ts:122`) | — | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | — | — | no literal spec path |
| `Get` | `/api/v1/member/classes` | `classes` (`apps/api/src/modules/member-portal/member-portal.controller.ts:127`) | — | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | — | — | no literal spec path |
| `Post` | `/api/v1/member/classes/:id/book` | `bookClass` (`apps/api/src/modules/member-portal/member-portal.controller.ts:132`) | scalar query/path params | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | — | — | Idempotency-Key required; no literal spec path |
| `Get` | `/api/v1/member/notifications` | `notifications` (`apps/api/src/modules/member-portal/member-portal.controller.ts:140`) | MemberPageQueryDto (apps/api/src/modules/member-portal/member-portal.dto.ts:62) | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | — | — | SENSITIVE; no literal spec path |
| `Get` | `/api/v1/member/devices` | `devices` (`apps/api/src/modules/member-portal/member-portal.controller.ts:148`) | — | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | — | ✓ | SENSITIVE |
| `Post` | `/api/v1/member/devices` | `registerDevice` (`apps/api/src/modules/member-portal/member-portal.controller.ts:153`) | RegisterMemberDeviceDto (apps/api/src/modules/member-portal/member-portal.dto.ts:44) | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | — | ✓ | SENSITIVE |
| `Delete` | `/api/v1/member/devices/:id` | `revokeDevice` (`apps/api/src/modules/member-portal/member-portal.controller.ts:161`) | scalar query/path params | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | — | ✓ | SENSITIVE |
| `Get` | `/api/v1/member/support` | `support` (`apps/api/src/modules/member-portal/member-portal.controller.ts:169`) | MemberPageQueryDto (apps/api/src/modules/member-portal/member-portal.dto.ts:62) | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | — | ✓ | SENSITIVE |
| `Post` | `/api/v1/member/support` | `createSupport` (`apps/api/src/modules/member-portal/member-portal.controller.ts:177`) | CreateMemberSupportDto (apps/api/src/modules/member-portal/member-portal.dto.ts:49) | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | `member.support.created` (member-portal.service.ts:563) | ✓ | SENSITIVE |
| `Get` | `/api/v1/member/referrals` | `referrals` (`apps/api/src/modules/member-portal/member-portal.controller.ts:185`) | MemberPageQueryDto (apps/api/src/modules/member-portal/member-portal.dto.ts:62) | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | — | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/member/referrals` | `createReferral` (`apps/api/src/modules/member-portal/member-portal.controller.ts:193`) | CreateMemberReferralDto (apps/api/src/modules/member-portal/member-portal.dto.ts:54) | `AllowAnonymous`, `MemberGuard` | member cookie → org/member/outlet | `member.referral.created` (member-portal.service.ts:645) | — | SENSITIVE; no literal spec path |

### 4.19 Staff auth (password/OTP/Google) (18)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Post` | `/api/v1/auth/otp/request` | `request` (`apps/api/src/platform/auth/auth-otp.controller.ts:25`) | AuthOtpRequestDto (apps/api/src/platform/auth/otp.dto.ts:77) | `HTTP200`, `AllowAnonymous`, `FINT` | session optional; no tenant | `auth.otp.requested` (otp.service.ts:189) | ✓ | SENSITIVE |
| `Post` | `/api/v1/auth/otp/resend` | `resend` (`apps/api/src/platform/auth/auth-otp.controller.ts:33`) | AuthOtpResendDto (apps/api/src/platform/auth/otp.dto.ts:85) | `HTTP200`, `AllowAnonymous`, `FINT` | session optional; no tenant | `auth.otp.resent` (otp.service.ts:232) | ✓ | SENSITIVE |
| `Post` | `/api/v1/auth/otp/verify` | `verify` (`apps/api/src/platform/auth/auth-otp.controller.ts:41`) | AuthOtpVerifyDto (apps/api/src/platform/auth/otp.dto.ts:90) | `HTTP200`, `AllowAnonymous`, `FINT` | session optional; no tenant | `auth.otp.verified` (otp.service.ts:284); `auth.login (LOGIN purpose)` (auth.service.ts:647) | ✓ | SENSITIVE |
| `Post` | `/api/v1/auth/google/start` | `googleStart` (`apps/api/src/platform/auth/auth-otp.controller.ts:65`) | GoogleStartDto (apps/api/src/platform/auth/otp.dto.ts:97) | `HTTP200`, `AllowAnonymous`, `FINT` | session optional; no tenant | — | — | SENSITIVE; no literal spec path |
| `Get` | `/api/v1/auth/google/callback` | `googleCallbackGet` (`apps/api/src/platform/auth/auth-otp.controller.ts:73`) | GoogleCallbackDto (apps/api/src/platform/auth/otp.dto.ts:56) | `AllowAnonymous`, `FINT` | session optional; no tenant | `auth.google_login / member.auth.google_login` (auth.service.ts:647,575) | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/auth/google/callback` | `googleCallbackPost` (`apps/api/src/platform/auth/auth-otp.controller.ts:83`) | GoogleCallbackDto (apps/api/src/platform/auth/otp.dto.ts:56) | `HTTP200`, `AllowAnonymous`, `FINT` | session optional; no tenant | `member.auth.google_login` (auth.service.ts:575); `auth.google_login / member.auth.google_login` (auth.service.ts:647,575) | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/auth/register` | `register` (`apps/api/src/platform/auth/auth.controller.ts:36`) | RegisterWithVerificationDto (apps/api/src/platform/auth/otp.dto.ts:102) | `AllowAnonymous`, `FPWD` | session optional; no tenant | `auth.registered` (auth.service.ts:198) | ✓ | SENSITIVE |
| `Post` | `/api/v1/auth/login` | `login` (`apps/api/src/platform/auth/auth.controller.ts:53`) | LoginDto (apps/api/src/platform/auth/auth.dto.ts:11) | `HTTP200`, `AllowAnonymous`, `FPWD` | session optional; no tenant | `auth.login` (auth.service.ts:258) | ✓ | SENSITIVE |
| `Post` | `/api/v1/auth/refresh` | `refresh` (`apps/api/src/platform/auth/auth.controller.ts:67`) | — | `HTTP200`, `AllowAnonymous` | session optional; no tenant | — | ✓ | SENSITIVE |
| `Post` | `/api/v1/auth/logout` | `logout` (`apps/api/src/platform/auth/auth.controller.ts:83`) | — | `HTTP200`, `AllowAnonymous` | session optional; no tenant | — | ✓ | SENSITIVE |
| `Post` | `/api/v1/auth/logout-all` | `logoutAll` (`apps/api/src/platform/auth/auth.controller.ts:98`) | — | `HTTP200`, `AuthOnly` | session only; no tenant | `auth.logout_all` (auth.service.ts:288) | ✓ | SENSITIVE |
| `Get` | `/api/v1/auth/me` | `me` (`apps/api/src/platform/auth/auth.controller.ts:110`) | — | `AuthOnly` | session only; no tenant | — | ✓ | SENSITIVE |
| `Post` | `/api/v1/auth/switch-organization` | `switchOrganization` (`apps/api/src/platform/auth/auth.controller.ts:116`) | SwitchOrganizationDto (apps/api/src/platform/auth/auth.dto.ts:39) | `HTTP200`, `AuthOnly` | session only; no tenant | — | ✓ | SENSITIVE |
| `Post` | `/api/v1/auth/mfa/setup` | `setupMfa` (`apps/api/src/platform/auth/auth.controller.ts:126`) | — | `HTTP200`, `AuthOnly` | session only; no tenant | — | ✓ | SENSITIVE |
| `Post` | `/api/v1/auth/mfa/enable` | `enableMfa` (`apps/api/src/platform/auth/auth.controller.ts:133`) | EnableUserMfaDto (apps/api/src/platform/auth/auth.dto.ts:18) | `HTTP200`, `AuthOnly` | session only; no tenant | `auth.mfa.enabled` (auth.service.ts:718) | ✓ | SENSITIVE |
| `Post` | `/api/v1/auth/mfa/disable` | `disableMfa` (`apps/api/src/platform/auth/auth.controller.ts:140`) | DisableUserMfaDto (apps/api/src/platform/auth/auth.dto.ts:22) | `HTTP200`, `AuthOnly` | session only; no tenant | `auth.mfa.disabled` (auth.service.ts:747) | ✓ | SENSITIVE |
| `Post` | `/api/v1/auth/forgot-password` | `forgotPassword` (`apps/api/src/platform/auth/auth.controller.ts:147`) | ForgotPasswordDto (apps/api/src/platform/auth/auth.dto.ts:30) | `HTTP200`, `AllowAnonymous`, `FPWD` | session optional; no tenant | — | ✓ | SENSITIVE |
| `Post` | `/api/v1/auth/reset-password` | `resetPassword` (`apps/api/src/platform/auth/auth.controller.ts:155`) | PasswordResetWithOtpDto (apps/api/src/platform/auth/otp.dto.ts:108) | `HTTP200`, `AllowAnonymous`, `FPWD` | session optional; no tenant | `auth.password_reset` (auth.service.ts:388) | ✓ | SENSITIVE |

### 4.20 Platform admin / super-admin (11)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Post` | `/api/v1/super-admin/login` | `login` (`apps/api/src/platform/platform-auth/platform.controller.ts:49`) | PlatformLoginDto (apps/api/src/platform/platform-auth/platform.dto.ts:3) | `HTTP200`, `AllowAnonymous`, `FPWD` | session optional; no tenant | `platform.login` (platform-auth.service.ts:329) | ✓ | — |
| `Post` | `/api/v1/super-admin/otp/request` | `otpRequest` (`apps/api/src/platform/platform-auth/platform.controller.ts:74`) | AuthOtpRequestDto (apps/api/src/platform/auth/otp.dto.ts:77) | `HTTP200`, `AllowAnonymous`, `FINT` | session optional; no tenant | `auth.otp.requested` (otp.service.ts:189) | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/super-admin/otp/resend` | `otpResend` (`apps/api/src/platform/platform-auth/platform.controller.ts:82`) | AuthOtpResendDto (apps/api/src/platform/auth/otp.dto.ts:85) | `HTTP200`, `AllowAnonymous`, `FINT` | session optional; no tenant | `auth.otp.resent` (otp.service.ts:232) | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/super-admin/otp/verify` | `otpVerify` (`apps/api/src/platform/platform-auth/platform.controller.ts:90`) | AuthOtpVerifyDto (apps/api/src/platform/auth/otp.dto.ts:90) | `HTTP200`, `AllowAnonymous`, `FINT` | session optional; no tenant | `auth.otp.verified` (otp.service.ts:284); `platform.otp_login (LOGIN purpose)` (platform-auth.service.ts:329) | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/super-admin/reset-password` | `resetPassword` (`apps/api/src/platform/platform-auth/platform.controller.ts:113`) | PasswordResetWithOtpDto (apps/api/src/platform/auth/otp.dto.ts:108) | `HTTP200`, `AllowAnonymous`, `FINT` | session optional; no tenant | `platform.password_reset` (platform-auth.service.ts:258) | — | SENSITIVE; no literal spec path |
| `Post` | `/api/v1/super-admin/logout` | `logout` (`apps/api/src/platform/platform-auth/platform.controller.ts:124`) | — | `HTTP200`, `PF:platform.audit.read`, `MFA-exempt` | platform cookie; no tenant | `platform.logout` (platform-auth.service.ts:352) | ✓ | — |
| `Post` | `/api/v1/super-admin/mfa/setup` | `setupMfa` (`apps/api/src/platform/platform-auth/platform.controller.ts:139`) | — | `PF:platform.audit.read`, `MFA-exempt` | platform cookie; no tenant | — | ✓ | SENSITIVE |
| `Post` | `/api/v1/super-admin/mfa/enable` | `enableMfa` (`apps/api/src/platform/platform-auth/platform.controller.ts:146`) | EnableMfaDto (apps/api/src/platform/platform-auth/platform.dto.ts:10) | `PF:platform.audit.read`, `MFA-exempt` | platform cookie; no tenant | — | ✓ | SENSITIVE |
| `Get` | `/api/v1/super-admin/organizations` | `organizations` (`apps/api/src/platform/platform-auth/platform.controller.ts:153`) | OrganizationQueryDto (apps/api/src/platform/saas-billing/saas-billing.dto.ts:18) | `PF:platform.organizations.read` | platform cookie; no tenant | `platform.organizations.list` (saas-billing.service.ts:85) | ✓ | — |
| `Get` | `/api/v1/super-admin/audit-logs` | `auditLogs` (`apps/api/src/platform/platform-auth/platform.controller.ts:162`) | AuditQueryDto (apps/api/src/platform/platform-auth/platform.dto.ts:18) | `PF:platform.audit.read` | platform cookie; no tenant | — | — | SENSITIVE; no literal spec path |
| `Patch` | `/api/v1/super-admin/organizations/:id/suspend` | `suspend` (`apps/api/src/platform/platform-auth/platform.controller.ts:168`) | PlatformReasonDto (apps/api/src/platform/platform-auth/platform.dto.ts:14) | `PF:platform.organizations.write` | platform cookie; no tenant | `platform.organization.suspended` (platform-admin.service.ts:53) | ✓ | SENSITIVE |

### 4.21 SaaS billing platform (25)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Post` | `/api/v1/super-admin/organizations/:id/reactivate` | `reactivate` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:44`) | PlatformReasonDto (apps/api/src/platform/platform-auth/platform.dto.ts:14) | `HTTP200`, `PF:platform.organizations.write` | platform cookie; no tenant | `platform.organization.reactivated` (saas-billing.service.ts:165) | — | no literal spec path |
| `Get` | `/api/v1/super-admin/organizations/:id/usage` | `organizationUsage` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:55`) | scalar query/path params | `PF:platform.organizations.read` | platform cookie; no tenant | `platform.organizations.usage` (saas-billing.service.ts:130) | — | no literal spec path |
| `Post` | `/api/v1/super-admin/organizations/:id/soft-delete` | `softDelete` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:61`) | PlatformReasonDto (apps/api/src/platform/platform-auth/platform.dto.ts:14) | `HTTP200`, `PF:platform.organizations.write` | platform cookie; no tenant | `platform.organization.soft_deleted` (saas-billing.service.ts:184) | ✓ | SENSITIVE |
| `Post` | `/api/v1/super-admin/organizations/:id/restore` | `restore` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:72`) | PlatformReasonDto (apps/api/src/platform/platform-auth/platform.dto.ts:14) | `HTTP200`, `PF:platform.organizations.write` | platform cookie; no tenant | `platform.organization.restored` (saas-billing.service.ts:202) | — | SENSITIVE; no literal spec path |
| `Get` | `/api/v1/super-admin/organizations/:id/export` | `export` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:83`) | scalar query/path params | `PF:platform.organizations.read` | platform cookie; no tenant | `platform.organization.exported` (saas-billing.service.ts:207) | ✓ | SENSITIVE |
| `Post` | `/api/v1/super-admin/organizations/:id/purge` | `purge` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:92`) | PlatformReasonDto (apps/api/src/platform/platform-auth/platform.dto.ts:14) | `HTTP200`, `PF:platform.organizations.write` | platform cookie; no tenant | `platform.organization.purged` (saas-billing.service.ts:246) | ✓ | SENSITIVE |
| `Get` | `/api/v1/super-admin/plans` | `plans` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:103`) | — | `PF:platform.subscriptions.manage` | platform cookie; no tenant | `platform.plans.list` (saas-billing.service.ts:252) | ✓ | — |
| `Post` | `/api/v1/super-admin/plans` | `createPlan` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:109`) | CreatePlanDto (apps/api/src/platform/saas-billing/saas-billing.dto.ts:27) | `PF:platform.subscriptions.manage` | platform cookie; no tenant | `platform.plan.created` (saas-billing.service.ts:272) | ✓ | — |
| `Patch` | `/api/v1/super-admin/plans/:id` | `updatePlan` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:118`) | UpdatePlanDto (apps/api/src/platform/saas-billing/saas-billing.dto.ts:41) | `PF:platform.subscriptions.manage` | platform cookie; no tenant | `platform.plan.updated` (saas-billing.service.ts:295) | — | no literal spec path |
| `Get` | `/api/v1/super-admin/coupons` | `coupons` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:128`) | — | `PF:platform.subscriptions.manage` | platform cookie; no tenant | `platform.coupons.list` (saas-billing.service.ts:300) | ✓ | — |
| `Post` | `/api/v1/super-admin/coupons` | `createCoupon` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:134`) | CreateCouponDto (apps/api/src/platform/saas-billing/saas-billing.dto.ts:55) | `PF:platform.subscriptions.manage` | platform cookie; no tenant | `platform.coupon.created` (saas-billing.service.ts:317) | ✓ | — |
| `Get` | `/api/v1/super-admin/subscriptions` | `subscriptions` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:143`) | BillingQueryDto (apps/api/src/platform/saas-billing/saas-billing.dto.ts:86) | `PF:platform.subscriptions.manage` | platform cookie; no tenant | `platform.subscriptions.list` (saas-billing.service.ts:322) | ✓ | — |
| `Post` | `/api/v1/super-admin/subscriptions` | `createSubscription` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:152`) | CreateSubscriptionDto (apps/api/src/platform/saas-billing/saas-billing.dto.ts:66) | `PF:platform.subscriptions.manage` | platform cookie; no tenant | `platform.subscription.created` (saas-billing.service.ts:414) | ✓ | — |
| `Get` | `/api/v1/super-admin/subscriptions/:id` | `subscription` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:161`) | scalar query/path params | `PF:platform.subscriptions.manage` | platform cookie; no tenant | `platform.subscription.read` (saas-billing.service.ts:339) | — | no literal spec path |
| `Post` | `/api/v1/super-admin/subscriptions/:id/cancel` | `cancelSubscription` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:167`) | PlatformReasonDto (apps/api/src/platform/platform-auth/platform.dto.ts:14) | `HTTP200`, `PF:platform.subscriptions.manage` | platform cookie; no tenant | `platform.subscription.cancel_scheduled` (saas-billing.service.ts:435) | ✓ | — |
| `Post` | `/api/v1/super-admin/subscriptions/:id/resume` | `resumeSubscription` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:178`) | PlatformReasonDto (apps/api/src/platform/platform-auth/platform.dto.ts:14) | `HTTP200`, `PF:platform.subscriptions.manage` | platform cookie; no tenant | `platform.subscription.resumed` (saas-billing.service.ts:457) | ✓ | — |
| `Post` | `/api/v1/super-admin/subscriptions/:id/checkout` | `checkout` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:189`) | SubscriptionCheckoutDto (apps/api/src/platform/saas-billing/saas-billing.dto.ts:74) | `HTTP200`, `PF:platform.subscriptions.manage` | platform cookie; no tenant | `platform.subscription.checkout_created` (saas-billing.service.ts:534) | ✓ | SENSITIVE |
| `Get` | `/api/v1/super-admin/invoices` | `invoices` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:200`) | BillingQueryDto (apps/api/src/platform/saas-billing/saas-billing.dto.ts:86) | `PF:platform.subscriptions.manage` | platform cookie; no tenant | `platform.invoices.list` (saas-billing.service.ts:685) | — | no literal spec path |
| `Get` | `/api/v1/super-admin/invoices/:id` | `invoice` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:206`) | scalar query/path params | `PF:platform.subscriptions.manage` | platform cookie; no tenant | `platform.invoice.read` (saas-billing.service.ts:712) | ✓ | — |
| `Get` | `/api/v1/super-admin/revenue` | `revenue` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:212`) | BillingQueryDto (apps/api/src/platform/saas-billing/saas-billing.dto.ts:86) | `PF:platform.organizations.read` | platform cookie; no tenant | `platform.revenue.read` (saas-billing.service.ts:722) | ✓ | — |
| `Get` | `/api/v1/super-admin/usage` | `usage` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:218`) | BillingQueryDto (apps/api/src/platform/saas-billing/saas-billing.dto.ts:86) | `PF:platform.organizations.read` | platform cookie; no tenant | `platform.usage.read` (saas-billing.service.ts:756) | ✓ | — |
| `Post` | `/api/v1/super-admin/usage` | `recordUsage` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:224`) | RecordUsageDto (apps/api/src/platform/saas-billing/saas-billing.dto.ts:79) | `HTTP200`, `PF:platform.subscriptions.manage` | platform cookie; no tenant | `platform.usage.recorded` (saas-billing.service.ts:778) | ✓ | — |
| `Get` | `/api/v1/billing/invoices` | `invoices` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:237`) | — | `Inactive`, `P:finance.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Get` | `/api/v1/billing/usage` | `usage` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:243`) | — | `Inactive`, `P:reports.view` | tenant cookie; no outlet-specific check found | — | ✓ | — |
| `Post` | `/api/v1/webhooks/razorpay/platform` | `handle` (`apps/api/src/platform/saas-billing/saas-billing.controller.ts:254`) | unknown + Zod schema | `HTTP200`, `Public` | public; no tenant | `platform.subscription.webhook_*` (saas-billing.service.ts:673) | ✓ | SENSITIVE |

### 4.22 Public webhooks (Meta/email) (3)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Post` | `/api/v1/webhooks/email/:provider` | `handle` (`apps/api/src/modules/email/email-webhook.controller.ts:11`) | unknown + Zod schema | `Public` | public; no tenant | — | ✓ | SENSITIVE |
| `Get` | `/api/v1/webhooks/meta/whatsapp` | `verify` (`apps/api/src/modules/whatsapp/meta-webhook.controller.ts:12`) | unknown + Zod schema | `Public`, `Raw` | public; no tenant | — | ✓ | raw response; SENSITIVE |
| `Post` | `/api/v1/webhooks/meta/whatsapp` | `handle` (`apps/api/src/modules/whatsapp/meta-webhook.controller.ts:31`) | unknown + Zod schema | `Public` | public; no tenant | — | ✓ | SENSITIVE |

### 4.23 Health & metrics (2)

| Verb | Path | Handler (source) | DTO / validation | Auth / guards | Scope | Audit write | Spec signal | Notes |
|---|---|---|---|---|---|---|---|---|
| `Get` | `/health` | `getHealth` (`apps/api/src/platform/health/health.controller.ts:11`) | — | `Public` | public; no tenant | — | svc | — |
| `Get` | `/metrics` | `getMetrics` (`apps/api/src/platform/metrics/metrics.controller.ts:17`) | — | `Public`, `Raw` | public; no tenant | — | ✓ | raw response; SENSITIVE |

## 5. BFF proxy inventory (Next.js)

These are not NestJS endpoints and are excluded from the route total. Each file is a single catch-all handler; the exported verbs are shown.

### 5.1 Admin staff auth BFF — `apps/admin/app/api/auth/[...path]/route.ts`

| Item | Source | Detail |
|---|---|---|
| Allowed roots | `route.ts:14-25` | `login`, `register`, `refresh`, `logout`, `logout-all`, `me`, `switch-organization`, `forgot-password`, `reset-password`, `mfa`. |
| Exact paths | `route.ts:27-33` | `auth/otp/request`, `auth/otp/resend`, `auth/otp/verify`, `auth/google/start`. |
| MFA restriction | `route.ts:48-50` | Only `mfa/setup`, `mfa/enable`, `mfa/disable`; other `mfa/*` paths return 404. |
| Target construction | `route.ts:35-50` | Strips `/api/auth/` and optional `api/v1/`, then forwards to `${API_BASE_URL}/api/v1/auth/<path>` (or the exact path). |
| Forwarded headers | `route.ts:62-68` | `cookie`, `content-type`, `origin`; upstream `set-cookie` and `content-type` returned (`route.ts:79-90`). |
| Not forwarded | `route.ts:62-68` | `idempotency-key` is not forwarded. Staff auth routes inspected do not require it. |
| Verbs | `route.ts:93-96` | `GET`, `POST`, `PATCH`, `DELETE`. |

### 5.2 Admin platform BFF — `apps/admin/app/api/platform/[...path]/route.ts`

| Item | Source | Detail |
|---|---|---|
| Allowed prefixes | `route.ts:10-11` | `super-admin/`, `billing/`, `auth/mfa/`. |
| Exact paths | `route.ts:13-21` | `super-admin/otp/request`, `.../resend`, `.../verify`, `super-admin/refresh`, `super-admin/me`, `super-admin/logout`. |
| Target construction | `route.ts:23-40` | Strips `/api/platform/` and optional `api/v1/`, then forwards to `${API_BASE_URL}/api/v1/<path>`. |
| Forwarded headers | `route.ts:51-59` | `cookie`, `content-type`, `origin`, `idempotency-key`. |
| Response | `route.ts:70-80` | Forwards all upstream `set-cookie` values, content type, status, and body; `Cache-Control: no-store`. |
| Verbs | `route.ts:83-86` | `GET`, `POST`, `PATCH`, `DELETE`. |

### 5.3 Member PWA BFF — `apps/member-pwa/app/api/member/[...path]/route.ts`

| Item | Source | Detail |
|---|---|---|
| Allowed prefixes | `route.ts:10-14` | `member/auth/`, `member/`, `member-invitations`. |
| Exact paths | `route.ts:16-25` | `member/auth/otp/request`, `.../resend`, `.../verify`, `.../google/start`, `.../refresh`, `.../logout`, `.../me`. |
| Target construction | `route.ts:27-42` | Strips `/api/member/` and optional `api/v1/`, then forwards to `${API_BASE_URL}/api/v1/<path>`. |
| Forwarded headers | `route.ts:53-61` | `cookie`, `content-type`, `origin`, `idempotency-key`. |
| Response | `route.ts:72-82` | Forwards all upstream `set-cookie` values, content type, status, and body. |
| Verbs | `route.ts:85-88` | `GET`, `POST`, `PATCH`, `DELETE`. |

### 5.4 Unknown proxy paths

All three BFFs return `{ error: { code: 'NOT_FOUND', ... } }` with `Cache-Control: no-store` when the path is outside the allowlist (`auth/route.ts:54-60`, `platform/route.ts:43-49`, `member/route.ts:45-51`). Prefix allowlists are broader than the implemented NestJS route set; unknown paths that pass the BFF allowlist are forwarded upstream and receive the API's own 404.

## 6. Webhooks, health, metrics, and other public surfaces

| Surface | Verb/path | Verification / behavior | Fail-closed detail | Source |
|---|---|---|---|---|
| Razorpay tenant webhook | `POST /api/v1/webhooks/razorpay` | `@Public()`, Zod payload parse, raw-body HMAC `x-razorpay-signature`, event id header | Missing webhook secret → `PAYMENT_GATEWAY_UNAVAILABLE`; invalid signature rejected | `payments.controller.ts:87-108`, `razorpay.service.ts:28-32,66-83` |
| Razorpay platform webhook | `POST /api/v1/webhooks/razorpay/platform` | `@Public()`, raw-body HMAC and event id | Same Razorpay secret config; platform subscription events audited | `saas-billing.controller.ts:250-272`, `saas-billing.service.ts:673` |
| Meta WhatsApp verification | `GET /api/v1/webhooks/meta/whatsapp` | `@Public()`, `@RawResponse()`, verify token + challenge | Missing/incorrect `META_WEBHOOK_VERIFY_TOKEN` → `INVALID_WEBHOOK_VERIFY_TOKEN` | `meta-webhook.controller.ts:12-29`, `meta-webhook.service.ts:35-44` |
| Meta WhatsApp events | `POST /api/v1/webhooks/meta/whatsapp` | `@Public()`, Zod parse, raw-body `x-hub-signature-256` SHA-256 HMAC | Missing `META_APP_SECRET` → `META_WEBHOOK_SECRET_MISSING`; invalid signature → 401 | `meta-webhook.controller.ts:31-50`, `meta-webhook.service.ts:46-64` |
| Email provider events | `POST /api/v1/webhooks/email/:provider` | `@Public()`, Zod parse, raw-body `x-webhook-signature-256` SHA-256 HMAC | Missing `EMAIL_WEBHOOK_SECRET` → 503; invalid signature → 401; unknown message ids acknowledged without tenant leak | `email-webhook.controller.ts:11-31`, `email-webhook.service.ts:16-44` |
| Health | `GET /health` | `@Public()`; checks Postgres `SELECT 1` and Redis `PING`; returns 503 when not ok | Does not expose tenant data; `svc` spec signal only | `health.controller.ts:6-17`, `health.service.ts:22-44` |
| Metrics | `GET /metrics` | `@Public()`, `@RawResponse()`; Prometheus-style text, aggregate-only in-memory registry | No request bodies, headers, secrets, or tenant ids in labels; no external metrics exporter found | `metrics.controller.ts:7-30`, `metrics.service.ts:7-17`, `metrics.interceptor.ts:51-89` |
| Swagger | `GET /api/docs` | `SwaggerModule.setup('api/docs', ...)` | Outside `api/v1`; no explicit guard metadata found in source | `main.ts:18-24` |

## 7. External integration surfaces

| Integration | API surface / source | Configuration & fail-closed behavior |
|---|---|---|
| Meta WhatsApp Cloud API (tenant messaging) | `LiveWhatsAppGateway.send/verify` POSTs to `${WHATSAPP_API_BASE_URL}/${phoneNumberId}` with Bearer token; `MockWhatsAppGateway` is deterministic and never reports real delivery (`whatsapp.gateway.ts:25-38,41-124`). Routes: integrations + `/whatsapp/*` and Meta webhook. | `WHATSAPP_API_BASE_URL` defaults to `https://graph.facebook.com/v21.0`, `WHATSAPP_PROVIDER_MODE` defaults to `mock` (`packages/config/src/index.ts:39-41`). Provider rejection → `WHATSAPP_PROVIDER_ERROR` (`whatsapp.gateway.ts:87-107`). Webhook secret and verify token are required (`meta-webhook.service.ts:35-64`). |
| Meta WhatsApp Cloud API (auth OTP) | `WhatsAppAuthClient.sendOtp` uses platform-owned credentials and approved template (`whatsapp-auth.client.ts:9-13,29-70`). | Missing token/phone/template → `PROVIDER_NOT_CONFIGURED`; non-2xx → `WHATSAPP_AUTH_PROVIDER_ERROR`. Deliberately does not use tenant marketing accounts. |
| Google OAuth | Staff and member routes: `POST /auth/google/start`, `GET|POST /auth/google/callback`, `POST /member/auth/google/start`, `GET|POST /member/auth/google/callback` (`auth-otp.controller.ts:65-94`, `member-auth.controller.ts:109-134`). Service uses authorize/token/userinfo endpoints (`google-auth.service.ts:8-10`) and Redis state with PKCE/state TTL 10 min (`google-auth.service.ts:11-13,57-86`). | Requires `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` (`packages/config/src/index.ts:53-56`); missing state/config fails closed. **Uncertainty:** configured redirect URIs in `.env.example:75` / `.env.production.example:87` point to `/api/auth/google/callback`, while the API routes are `/api/v1/auth/google/callback` and the admin fallback rewrite forwards `/api/:path*` unchanged (`apps/admin/next.config.ts:20-26`). See section 10. |
| Razorpay | `PaymentsService.checkout/verify`, `RazorpayService.createOrder`, tenant and platform webhooks (`payments.service.ts:208-253`, `razorpay.service.ts:34-83`). | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` are optional secrets (`packages/config/src/index.ts:32-35`); missing credentials/webhook secret fail closed with `PAYMENT_GATEWAY_UNAVAILABLE`. Checkout signature is HMAC over `orderId|paymentId`; webhook signature is HMAC over raw bytes with timing-safe comparison. |
| SMTP / SES / Resend | Only `nodemailer` SMTP transport: `createTransport(config.values.SMTP_URL)`, `MAIL_FROM` (`mail.service.ts:11-14`). Used by staff/member invitations and password-bearing flows. | `SMTP_URL` defaults to `smtp://localhost:1025`, `MAIL_FROM` to `no-reply@example.invalid` (`packages/config/src/index.ts:25-26`). **No SES or Resend adapter found.** Invitation URLs are never logged (`mail.service.ts:16-24`). |
| ClamAV / clamd | `ClamAvService.scan/assertClean` supports `tcp://` clamd INSTREAM and HTTP REST adapter (`clamav.service.ts:23-33,35-55,57-119`). `UploadValidationService` + `ClamAvService` are exported by `UploadsModule`. | INFECTED → `UPLOAD_INFECTED`; ERROR/unhealthy/missing scanner → `UPLOAD_SCAN_UNAVAILABLE`; no pass-through on scan failure. **No HTTP presign/upload route exists**; module comment says it is for a future feature (`uploads.module.ts:5-9`). |
| Redis | `RedisService` uses `ioredis` with `lazyConnect`, 2 retries, offline queue disabled (`redis.service.ts:9-19`). Used for OTP challenges/rate limits, invitation/reset tokens, QR nonces, permission cache versions, automation rate limits, and platform sessions. | `REDIS_URL` is required (`packages/config/src/index.ts:20`). Health checks `PING` (`health.service.ts:22-34`). Worker uses a separate BullMQ Redis connection (`apps/worker/src/main.ts:9-21`). |
| Monitoring | In-process aggregate registry exposed as Prometheus text at `/metrics` (`metrics.service.ts:7-17`, `metrics.controller.ts:7-30`). Global interceptor labels requests by matched route template only (`metrics.interceptor.ts:51-89`). | No Sentry, Datadog, OpenTelemetry, Winston, or external exporter was found in `apps/**` TypeScript source. Health checks only database and Redis. |

## 8. Test-coverage observations (source inspection only; no tests run)

Spec files present include integration specs for attendance, automation, CRM, fitness, member portal, members, memberships, payments, auth, OTP, SaaS billing, plus cross-cutting gates:

- `apps/api/src/platform/access-control/route-permission-coverage.spec.ts:22-29` scans controllers registered by `AppModule` and reads the same Reflector metadata used by guards. This is a CI gate against undocumented routes; it was **not executed**.
- `apps/api/src/platform/tenant/leak-matrix.spec.ts:15-19` covers T1–T22 tenant leak scenarios; not executed.
- `phase1-rbac.integration.spec.ts`, `schema-isolation.spec.ts`, `password-login.guard.spec.ts`, `all-exceptions.filter.spec.ts`, `clamav.service.spec.ts`, `upload-validation.service.spec.ts`, `health.service.spec.ts`, and `metrics.service.spec.ts` were observed; not executed.

Literal-path matching found **169 of 296** routes with at least one `/api/v1/...` string (or `/metrics`) in a spec file; **126** had no literal spec path, and **1** (`/health`) had only a service-level signal. Route-level `Spec signal` in section 4 records this. Audit-write signals were found for **134** routes. Read routes are generally less represented than mutations; notable no-literal-path areas include attendance settings/QR, many fitness plan/exercise routes, WhatsApp conversations/campaigns, member portal list/referral routes, platform OTP/reset/audit-log routes, and several super-admin lifecycle routes. This is a signal for QA prioritization, not a claim that tests are absent.

## 9. UI-only surfaces and missing-backend checks

UI-only Next.js pages (not API endpoints; excluded from the route total):

- Admin (`apps/admin/app`, 22 pages): `/`, `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-otp`, `/preview`, `/member`, `/super-admin`, `/super-admin/login`, `/super-admin/mfa`, `/members`, `/membership-plans`, `/memberships`, `/attendance`, `/attendance/devices`, `/attendance/inside`, `/automation`, `/fitness/trainers`, `/fitness/workout-plans`, `/fitness/diet-plans`, `/fitness/classes`.
- Member PWA (`apps/member-pwa/app`, 7 pages): `/`, `/join`, `/invite`, `/offline`, `/member`, `/member/home`, `/member/login`.

Missing-backend / unmatched-surface findings from source inspection:

| Finding | Evidence | Assessment |
|---|---|---|
| `super-admin/refresh` and `super-admin/me` are BFF-allowlisted but no API route implements them. | `apps/admin/app/api/platform/[...path]/route.ts:18-19`; only `auth.controller.ts:67,110` and `member-auth.controller.ts:136,165` implement refresh/me. | **MISSING BACKEND** for those allowlisted paths. No frontend call site was found; unknown paths would be forwarded upstream and receive API 404. |
| Google OAuth redirect URI points to an unversioned callback path. | `.env.example:75`, `.env.production.example:87` set `/api/auth/google/callback`; API routes are `/api/v1/auth/google/callback` (`auth-otp.controller.ts:73,83`) and `/api/v1/member/auth/google/callback` (`member-auth.controller.ts:117,124`); admin fallback rewrite forwards `/api/:path*` unchanged (`apps/admin/next.config.ts:20-26`). | **UNCERTAIN / LIKELY MISMATCH.** Verify deployed `GOOGLE_REDIRECT_URI` and callback reachability before acceptance. |
| ClamAV and upload validation exist only as services; no HTTP upload/presign route. | `uploads.module.ts:5-9`, `clamav.service.ts:41-55`. | **MISSING BACKEND** if Phase 1 expects a file-upload endpoint. Fail-closed service behavior is implemented, but no route exposes it. |
| All 137 api-client `/api/v1/...` path templates in `packages/api-client/src/index.ts` matched a controller route pattern. | Source comparison of template literals against parsed controller routes. | No missing backend found for existing typed client call sites. |
| No SES/Resend adapter; no external APM/exporter. | `mail.service.ts:1-14`; no Sentry/Datadog/OTel references found. | Integration gap only if those providers are contractually required. |

## 10. Security-sensitive routes and uncertainty register

Security-sensitive groups to prioritize (all are listed with exact source refs in section 4):

- **Authentication/session/MFA/recovery:** all `/api/v1/auth/*`, `/api/v1/member/auth/*`, `/api/v1/super-admin/*login|otp|reset-password|logout|mfa*`, including interactive-auth fail-closed routes.
- **Invitations and member joins:** `/api/v1/invitations`, `/api/v1/invitations/accept`, `/api/v1/member-invitations`, `/api/v1/member-invitations/accept`.
- **Authorization administration:** `/api/v1/roles`, `/api/v1/roles/assign`, `/api/v1/permissions`.
- **Payments and finance mutations:** `/api/v1/payments/checkout|verify|create|:id/refund`, `/api/v1/invoices`, `/api/v1/webhooks/razorpay*`, journal reversal, expense mutations.
- **Messaging integration and consent:** `/api/v1/integrations/whatsapp/*`, `/api/v1/whatsapp/messages|campaigns|conversations`, `/api/v1/integrations/email/*`, `/api/v1/email/campaigns/*`, `/api/v1/notifications/send|consents|suppressions`, email/Meta webhooks.
- **Automation execution and webhook secrets:** `/api/v1/automation/workflows/*`, `/api/v1/automation/executions/*`, `/api/v1/automation/events`, workflow `webhook-secret`.
- **Platform lifecycle and audit:** `/api/v1/super-admin/organizations/:id/suspend|reactivate|soft-delete|restore|export|purge`, subscription cancel/resume/checkout, `/api/v1/super-admin/audit-logs`.
- **Member portal tokens/devices:** `/api/v1/member/qr`, `/api/v1/member/devices*`, `/api/v1/member/renewal/checkout`, `/api/v1/member/classes/:id/book`, support/referral creation.
- **Public telemetry:** `/health`, `/metrics`, `/api/docs`.

Uncertain items explicitly not verified:

| Item | Why uncertain | Source |
|---|---|---|
| Runtime value of `AUTH_PASSWORD_LOGIN_ENABLED` | Source default and both example env files are `false`; deployed env was not inspected. Interactive routes therefore fail closed under the default. | `packages/config/src/index.ts:8-12,42-43`; `.env.example:48`; `password-login.guard.ts:33-44` |
| Google callback reachability | Configured redirect path does not match the API route/bff allowlist without a rewrite adjustment. | `.env.example:75`; `auth-otp.controller.ts:73,83`; `apps/admin/next.config.ts:20-26` |
| Platform MFA exemptions and permission choice on `logout`, `mfa/setup`, `mfa/enable` | These routes use `platform.audit.read` with `@AllowPlatformWithoutMfa()`; intent should be confirmed because they are session/MFA management routes. | `platform.controller.ts:124-151`, `platform.guard.ts:43-56` |
| Allowlist breadth | BFF prefix allowlists permit more paths than the backend implements; unknown paths rely on upstream 404. | `platform/route.ts:10-21`; `member/route.ts:10-25`; `auth/route.ts:14-33` |
| Configured external providers | `WHATSAPP_PROVIDER_MODE` defaults to `mock`; SES/Resend/APM not found; ClamAV endpoint may be `tcp://` or HTTP based on env. | `packages/config/src/index.ts:39-41`; `clamav.service.ts:31-38` |
| Audit completeness | Route tables record only `audit.write` / audit-helper calls found in source. Read routes often have no audit write; this is an observation, not a policy judgment. | `audit.service.ts:20-42`; service audit call sites in section 4 |

No tests were run, no endpoints were exercised, no commits or pushes were made, and no files other than `docs/qa/API_INVENTORY.md` were modified by this inventory task.
