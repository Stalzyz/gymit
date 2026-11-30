# GYMIT QA Database Inventory

Status: Phase 1 static inventory, generated 2026-11-30.

## Scope and method

- Workspace inspected: `/Users/stalinkumar/Documents/Websites/GYMIT` only.
- Source of truth inspected statically:
  - Prisma schema: `apps/api/prisma/schema.prisma` (2,829 lines).
  - All 17 SQL migrations under `apps/api/prisma/migrations/*/migration.sql`.
  - Runtime DB/context code under `apps/api/src/platform/database`, `apps/api/src/platform/tenant`, guards, services, `scripts/verify-tenant-isolation.sql`, `scripts/phase*-smoke.mjs`, and relevant docs.
- **No database command was executed. No test, migration, smoke script, or verify script was run. No live row counts, live privileges, or live policy state were observed. Nothing in this document should be read as “tests passed”.**
- The only file written during this audit is `docs/qa/DATABASE_INVENTORY.md`. No other file was changed; nothing was committed or pushed.
- Line references are file:line from repository root at the time of inspection. Where a fact is inferred from source text rather than live state, it is labelled as static/inferred.

## 1. Executive count summary

Counts below were computed from source text, not from a live database.

| Item | Count | Evidence |
| --- | ---: | --- |
| Prisma models / mapped tables | 108 / 108 | `apps/api/prisma/schema.prisma:292-2829`; all 108 model blocks include `@@map` |
| Postgres enums | 59 | `apps/api/prisma/schema.prisma:13-2748`; `CREATE TYPE` appears 59 times in migrations |
| SQL migrations | 17 | `apps/api/prisma/migrations/20261129120000_init` through `20261130150000_phase10_auth_contacts` |
| `CREATE TABLE` statements | 108 | all 17 migration files |
| `CREATE INDEX` / `CREATE UNIQUE INDEX` statements | 279 total (86 normal, 193 unique) | all 17 migration files |
| Prisma `@@index` / `@@unique` declarations | 86 / 171 | `apps/api/prisma/schema.prisma` |
| Foreign keys | 219 total; 106 composite | migration DDL text; composite FKs pair child id with `organizationId` |
| Named `CHECK` constraints asserted in tests | 15 | `apps/api/src/platform/database/schema-isolation.spec.ts:329-352` |
| Triggers | 7 | `20261129170000_phase3_crm_finance/migration.sql:760,778,799,819,837,860,881` |
| Trigger functions created/replaced | 8 definitions | 7 in Phase 3 plus replacement at `20261129174000_phase3_invoice_issue_immutability/migration.sql:4` |
| Models with `organizationId` | 99 | static schema scan; includes `audit_logs` nullable and `platform_ledger_entries` platform-owned |
| Models with `outletId` | 13 | static schema scan |
| Models with `deletedAt` | 3 | `Organization`, `Outlet`, `Member` |
| Models with `status` field | 48 | static schema scan |
| Models with `idempotencyKey` field | 3 | `DomainEvent`, `WhatsAppMessage`, `AutomationExecutionStep` |
| Intended RLS-protected tables | 99 | 98 tenant-owned `organizationId` tables (excluding `platform_ledger_entries`) plus `organizations` keyed by `id` |
| Runtime TS source files | 205 | `find apps/api/src -name '*.ts'` |
| Service files importing `withTenantTransaction` | 30 | static grep |
| Files referencing `PlatformPrismaService` | 13 | static grep; includes modules, guards, billing, platform auth, module wiring |

Important interpretation: the schema has 99 tables with an `organizationId` column, but `platform_ledger_entries` is deliberately outside tenant RLS and outside the `gym_app` grant. `organizations` has no `organizationId` column and is instead keyed by `id`. Therefore the intended RLS table set is `(99 - 1 platform_ledger_entries) + 1 organizations = 99`.

## 2. Migration ledger

All paths below are relative to `apps/api/prisma/migrations/`. Class is inferred from DDL text. No data was read or mutated.

| Migration | Lines | Class | What it does / DB audit notes |
| --- | ---: | --- | --- |
| `20261129120000_init/migration.sql` | 420 | Baseline + policy + broad grants | Creates schema, 5 enums, 15 tables, 27 indexes, base FKs, RLS on `organizations`, `organization_users`, 8 tenant tables and `audit_logs`; broad `SELECT/INSERT/UPDATE/DELETE ON ALL TABLES` to `gym_app`, `SELECT` to `gym_platform` at `:418-420`. Hand-written composite FK `user_outlet_access_membership_fk` at `:348-353`; partial unique live subscription at `:355-358`; RLS at `:360-414`. No data mutation found. |
| `20261129131000_rls_empty_context/migration.sql` | 52 | Policy hardening | Replaces Phase 0 policies with `NULLIF(current_setting(...), '')::uuid` so reset/empty custom GUCs fail closed. `DROP POLICY` + recreate for `organizations` `:6-16`, `organization_users` `:18-26`, 8-table loop `:28-42`, `audit_logs` `:44-52`. No table/column/row change. |
| `20261129143000_phase1_auth_rbac/migration.sql` | 117 | Additive + policy + grants | Adds `platform_recovery_codes` `:9`, `organization_user_roles` `:20`, `invitations` `:31`, `InvitationStatus` enum `:6`, 10 indexes `:47-63`, composite FKs `:65-79`; RLS on 2 tenant tables `:81-94`; rewrites `audit_logs` policy so platform rows require `app.is_platform_admin = 'true'` `:96-113`; grants `:115-117`. |
| `20261129160000_phase2_gym_operations/migration.sql` | 445 | Additive + policy + grants | 17 member/membership/attendance/device tables, 6 enums, 41 indexes, composite tenant FKs, 1 unique/partial constraint set, RLS loop over 17 tables `:411-430`, grants `:432-445`. No seed rows found. |
| `20261129170000_phase3_crm_finance/migration.sql` | 919 | Additive + constraints + triggers + policy + grants | 21 CRM/finance tables, 12 enums, 59 indexes, 8 named money CHECKs `:729-740`, partial unique active lead assignment `:742-744`, 7 trigger functions/triggers `:748-883`, RLS loop over 21 tables `:885-904`, grants `:906-919`. No seed rows found. |
| `20261129173000_phase3_payment_invoice_reference/migration.sql` | 12 | Additive | Adds `payments.invoiceId` `:3`, tenant-safe composite FK to `invoices` `:5-9`, index `:11-12`. |
| `20261129174000_phase3_invoice_issue_immutability/migration.sql` | 20 | Function replacement | Replaces `enforce_invoice_immutable()` so issuing may change `status`, `updatedAt`, `issuedAt` while other content stays frozen after issue `:4-20`. Static: this replaces the Phase 3 function body; no table/row change. |
| `20261129200000_phase4_communications/migration.sql` | 550 | Additive + policy + grants | 16 WhatsApp/email/consent/notification tables, 15 enums, 39 indexes, encrypted credential columns, RLS loop over 16 tables `:515-534`, grants `:536-549`. No demo accounts/templates/credentials found. |
| `20261129201000_email_event_message_id/migration.sql` | 7 | Additive | Adds `email_events.providerMessageId` `:4` and org-scoped index `:6-7` for independent bounce/complaint dedupe. |
| `20261130000000_phase5_automation/migration.sql` | 276 | Additive + policy + grants | 10 workflow/event/execution/schedule/DLQ/credential/payment-link tables, 6 enums, 28 indexes, RLS loop over 10 tables `:246-263`, grants `:265-276`. |
| `20261130000100_phase5_index_names/migration.sql` | 8 | Index rename | Renames two 63-byte-truncated index names to stable short names `:4-7`. No data/row change. |
| `20261130000200_phase6_fitness/migration.sql` | 368 | Additive + policy + grants | 16 staff/trainer/workout/diet/class tables, 8 enums, 41 indexes, 7 fitness CHECKs, RLS loop over 16 tables `:338-355`, grants `:357-368`. |
| `20261130010000_phase7_member_portal/migration.sql` | 126 | Additive + policy + grants | 4 member self-service tables, 4 enums, 14 indexes, unique token hashes, RLS loop over 4 tables `:104-119`, grants `:121-126`. |
| `20261130020000_phase8_saas_billing/migration.sql` | 149 | Additive + policy + grant hardening | 3 enums `:5-7`; adds org soft-delete/retention columns `:9-11`, plan trial/grace columns `:13-16`, subscription billing columns `:18-21`; 5 tables `:23-97`; 14 indexes `:99-113`; RLS on `subscription_invoices`/`usage_records` `:124-137`; tenant read-only and platform DML grants/revokes `:139-149`. |
| `20261130021000_phase8_owner_mfa/migration.sql` | 27 | Additive + grants | Adds owner/staff MFA columns to `users` `:4-6`, creates `user_recovery_codes` `:8-22`, grants DML to `gym_app` and revokes DML from `gym_platform` `:24-27`. No RLS because global identity table by design. |
| `20261130022000_phase8_platform_grants/migration.sql` | 14 | Grant hardening | `REVOKE ALL` on coupons/ledger/webhook events and platform identity/recovery tables from `gym_app` `:6-7`; grants DML on billing/platform tables to `gym_platform` `:9-14`. |
| `20261130150000_phase10_auth_contacts/migration.sql` | 31 | Additive + one-time backfill + indexes | Adds email/WhatsApp/Google columns to `users`, `members`, `platform_users` `:4-19`; backfills `emailVerifiedAt = NOW()` for all existing rows in 3 tables `:21-27`; adds unique `googleSubject` indexes `:29-31`. Legacy globally unique `users.phone` is intentionally kept. |

Destructive/policy summary from static DDL scan:

- No `DROP TABLE`, `DROP COLUMN`, `TRUNCATE`, or SQL `DELETE FROM` statement was found in migrations.
- The only row-mutating statements found are the three `UPDATE` backfills in Phase 10 (`:25-27`).
- `DROP POLICY` appears only in the policy-recreation migrations: 4 in `rls_empty_context` (3 literal + one looped 8-table recreation) and 1 literal rewrite of `audit_logs` in Phase 1.
- `ALTER INDEX ... RENAME` appears only in the Phase 5 index-name fix.

## 3. Schema conventions and tenancy model

### 3.1 Naming and keys

- Prisma field names are camelCase and are **not** remapped to snake_case; e.g. `organizationId` is the literal Postgres column name. This is explicitly noted in `20261129120000_init/migration.sql:343-346`.
- `docs/database/ENTITY_RELATIONSHIPS.md:10-22` describes snake_case names (`organization_id`) and UUID v7 primary keys, while the schema uses `organizationId` and `@default(uuid())` (e.g. `apps/api/prisma/schema.prisma:450`). No `uuidv7()` usage was found under `apps/api/src`. Treat this as documentation drift, not proven runtime behaviour.
- Primary keys are UUIDs. Most models use Prisma `@default(uuid())`; the migration tables themselves do not declare DB defaults for those columns.
- Money uses `@db.Decimal(14,2)`; tax/rate fields commonly use 4-decimal numeric types.
- Timestamps are `TIMESTAMPTZ(6)` with UTC storage intent (`docs/database/ENTITY_RELATIONSHIPS.md:14`).

### 3.2 Tenant key distribution

- 99 of 108 models carry `organizationId`.
- 13 models carry `outletId`: `UserOutletAccess`, `Member`, `AttendanceRecord`, `AttendanceDevice`, `AttendanceSetting`, `Enquiry`, `TrialBooking`, `Invoice`, `Expense`, `DomainEvent`, `StaffProfile`, `TrainerSession`, `ClassSchedule`.
- RLS is org-level only; outlet restrictions are application-level (`docs/architecture/MULTI_TENANCY.md:256-261`; `apps/api/src/platform/tenant/tenant-context.service.ts:64-95,197-203`).
- Soft delete exists only on `organizations.deletedAt` (`schema.prisma:459`, added `phase8_saas_billing:9-11`), `outlets.deletedAt` (`schema.prisma:634`), and `members.deletedAt` (`schema.prisma:831`). Financial rows are intended to be immutable rather than soft-deleted.
- 48 models have a `status` field; enum definitions start at `schema.prisma:13` and continue through `:2748`.

### 3.3 Global / platform-owned exceptions

These tables have no tenant RLS policy by design:

| Table | Tenancy | Reason / evidence |
| --- | --- | --- |
| `users` | Global identity | `schema.prisma:292-341`; API-layer/auth controls only; `docs/architecture/MULTI_TENANCY.md:262-264` |
| `user_recovery_codes` | Global identity | `schema.prisma:344-355`; created `phase8_owner_mfa:8-22` |
| `platform_users` | Global platform identity | `schema.prisma:357-375` |
| `platform_recovery_codes` | Global platform identity | `schema.prisma:377-388` |
| `permissions` | Global catalogue | `schema.prisma:390-399`; seeded idempotently at app init in `apps/api/src/modules/roles/roles.service.ts:31-45` |
| `subscription_plans` | Global SaaS catalogue | `schema.prisma:401-421` |
| `coupons` | Global SaaS catalogue | `schema.prisma:424-443`; platform-owned; `REVOKE ALL` from `gym_app` at `phase8_platform_grants:6` |
| `platform_webhook_events` | Platform-owned provider dedupe | `schema.prisma:800-809`; no `organizationId`; no `gym_app` grant |
| `platform_ledger_entries` | Platform accounting, has `organizationId` for reporting | `schema.prisma:782-797`; deliberately no RLS/no `gym_app` grant (`docs/architecture/MULTI_TENANCY.md:265-269`) |
| `organizations` | Tenant root keyed by `id` | RLS policy uses `id`, not `organizationId` (`init:364-375`, `rls_empty_context:6-16`) |

## 4. Full table inventory

Created-in codes:

- `P0` = `20261129120000_init`
- `P1R` = `20261129131000_rls_empty_context`
- `P1` = `20261129143000_phase1_auth_rbac`
- `P2` = `20261129160000_phase2_gym_operations`
- `P3` = `20261129170000_phase3_crm_finance`
- `P3a` = `20261129173000_phase3_payment_invoice_reference`
- `P3b` = `20261129174000_phase3_invoice_issue_immutability`
- `P4` = `20261129200000_phase4_communications`
- `P4a` = `20261129201000_email_event_message_id`
- `P5` = `20261130000000_phase5_automation`
- `P5a` = `20261130000100_phase5_index_names`
- `P6` = `20261130000200_phase6_fitness`
- `P7` = `20261130010000_phase7_member_portal`
- `P8` = `20261130020000_phase8_saas_billing`
- `P8a` = `20261130021000_phase8_owner_mfa`
- `P8b` = `20261130022000_phase8_platform_grants`
- `P10` = `20261130150000_phase10_auth_contacts`

`U/I` means Prisma `@@unique` / `@@index` declaration counts. Physical index counts are higher because hand-written composite/partial indexes exist only in SQL.

### 4.1 Identity, platform catalogue, tenant root and governance

| Table | Prisma model | Schema lines | Created in | Tenancy / lifecycle | U/I | Purpose |
| --- | --- | --- | --- | --- | ---: | --- |
| `users` | `User` | 292-341 | P0:20 | NO-ORG, status | 0/0 | Global gym owner/staff identity; password/MFA/contact fields |
| `user_recovery_codes` | `UserRecoveryCode` | 344-355 | P8a:8 | NO-ORG | 0/1 | Hashed single-use MFA recovery codes for gym users |
| `platform_users` | `PlatformUser` | 357-375 | P0:35 | NO-ORG | 0/0 | Platform Super Admin/support identity and MFA |
| `platform_recovery_codes` | `PlatformRecoveryCode` | 377-388 | P1:9 | NO-ORG | 0/1 | Hashed single-use platform MFA recovery codes |
| `permissions` | `Permission` | 390-399 | P0:50 | NO-ORG | 0/0 | Canonical permission catalogue |
| `subscription_plans` | `SubscriptionPlan` | 401-421 | P0:60 | NO-ORG | 0/0 | SaaS plan catalog, features/limits JSON, trial/grace days |
| `coupons` | `Coupon` | 424-443 | P8:23 | NO-ORG, status | 0/1 | Platform discount codes and redemption limits |
| `organizations` | `Organization` | 449-549 | P0:77 | id-scoped RLS, soft delete, status | 0/0 | Tenant root; retention lifecycle and all tenant child relations |
| `organization_users` | `OrganizationUser` | 551-572 | P0:93 | org, status | 3/1 | User membership in a tenant; org-switcher bootstrap |
| `organization_user_roles` | `OrganizationUserRole` | 574-588 | P1:20 | org | 2/1 | Role assignments to memberships |
| `invitations` | `Invitation` | 590-611 | P1:31 | org, status | 1/2 | Staff invitations with hashed token and pending uniqueness |
| `organization_settings` | `OrganizationSettings` | 613-622 | P0:107 | org | 0/0 | Per-org JSON settings singleton |
| `outlets` | `Outlet` | 624-654 | P0:117 | org, soft delete, status | 2/1 | Gym locations/branches |
| `roles` | `Role` | 656-673 | P0:133 | org | 2/0 | Tenant roles, system flag and outlet-scoped flag |
| `role_permissions` | `RolePermission` | 675-687 | P0:146 | org | 1/1 | Role-to-permission mapping |
| `user_outlet_access` | `UserOutletAccess` | 689-704 | P0:156 | org + outlet | 1/0 | Explicit staff outlet grants; composite membership FK |
| `subscriptions` | `Subscription` | 706-729 | P0:168 | org, status | 0/2 | Tenant plan subscription, trial/grace/cancel lifecycle |
| `subscription_invoices` | `SubscriptionInvoice` | 733-762 | P8:40 | org, status | 2/2 | Tenant-visible SaaS billing read model |
| `usage_records` | `UsageRecord` | 766-779 | P8:63 | org | 1/1 | Tenant-visible metered usage read model |
| `platform_ledger_entries` | `PlatformLedgerEntry` | 782-797 | P8:74 | org column, platform-owned, no RLS | 0/2 | Platform accounting entries; no `gym_app` grant |
| `platform_webhook_events` | `PlatformWebhookEvent` | 800-809 | P8:87 | NO-ORG, platform-owned | 1/0 | Provider webhook dedupe and payload hash |
| `audit_logs` | `AuditLog` | 1649-1664 | P0:184 | nullable org; platform rows need admin context | 0/2 | Immutable-style audit trail; rewritten policy in P1 |
| `idempotency_keys` | `IdempotencyKey` | 1666-1678 | P0:200 | org | 1/1 | Org/scope/key idempotency claims with stored responses |
| `domain_events` | `DomainEvent` | 1680-1696 | P0:213 | org + outlet | 1/1 | Outbox events with `idempotencyKey` uniqueness |

### 4.2 Phase 2 — members, memberships, attendance and devices

| Table | Prisma model | Schema lines | Created in | Tenancy / lifecycle | U/I | Purpose |
| --- | --- | --- | --- | --- | ---: | --- |
| `members` | `Member` | 815-872 | P2:15 | org + outlet, soft delete, status | 4/2 | Member master record |
| `member_profiles` | `MemberProfile` | 874-892 | P2:35 | org | 3/0 | Extended member profile |
| `member_documents` | `MemberDocument` | 894-908 | P2:50 | org | 1/1 | Member document/file metadata |
| `member_notes` | `MemberNote` | 910-926 | P2:62 | org | 1/1 | Staff notes on members |
| `member_tags` | `MemberTag` | 928-940 | P2:75 | org | 2/0 | Tenant member tags |
| `member_tag_assignments` | `MemberTagAssignment` | 942-955 | P2:84 | org | 2/0 | Member-tag join |
| `membership_plans` | `MembershipPlan` | 957-974 | P2:96 | org, status | 2/0 | Sellable membership/PT/service plans |
| `membership_plan_versions` | `MembershipPlanVersion` | 976-992 | P2:110 | org | 2/0 | Immutable-ish plan versions |
| `member_memberships` | `MemberMembership` | 994-1020 | P2:124 | org, status | 1/2 | Member's purchased plan instance |
| `membership_freezes` | `MembershipFreeze` | 1022-1038 | P2:143 | org | 1/1 | Membership freeze windows |
| `membership_history` | `MembershipHistory` | 1040-1056 | P2:157 | org | 1/1 | Membership event/history rows |
| `attendance_records` | `AttendanceRecord` | 1058-1080 | P2:172 | org + outlet | 1/2 | Check-in/check-out records |
| `attendance_devices` | `AttendanceDevice` | 1082-1102 | P2:189 | org + outlet, status | 2/0 | Registered devices |
| `device_credentials` | `DeviceCredential` | 1104-1118 | P2:203 | org | 1/0 | Encrypted device credentials |
| `biometric_mappings` | `BiometricMapping` | 1120-1135 | P2:216 | org | 3/0 | External biometric identity mappings |
| `device_events` | `DeviceEvent` | 1137-1152 | P2:227 | org | 2/0 | Device-delivered events with dedupe |
| `attendance_settings` | `AttendanceSetting` | 1154-1168 | P2:240 | org + outlet | 2/0 | Per-outlet attendance settings |

### 4.3 Phase 3 — CRM, payments, GST invoices and finance

| Table | Prisma model | Schema lines | Created in | Tenancy / lifecycle | U/I | Purpose |
| --- | --- | --- | --- | --- | ---: | --- |
| `lead_sources` | `LeadSource` | 1174-1186 | P3:41 | org | 2/0 | CRM lead source catalogue |
| `enquiries` | `Enquiry` | 1188-1219 | P3:51 | org + outlet, status | 1/2 | Leads/enquiries |
| `lead_assignments` | `LeadAssignment` | 1221-1238 | P3:72 | org | 1/2 | Lead assignment history; one active per enquiry |
| `lead_activities` | `LeadActivity` | 1240-1257 | P3:85 | org | 1/1 | Calls/visits/notes/status changes |
| `follow_ups` | `FollowUp` | 1259-1281 | P3:99 | org, status | 1/2 | Scheduled follow-ups |
| `tasks` | `Task` | 1283-1305 | P3:116 | org, status | 1/2 | Tenant tasks |
| `trial_bookings` | `TrialBooking` | 1307-1332 | P3:134 | org + outlet, status | 1/2 | Trial class bookings |
| `invoice_sequences` | `InvoiceSequence` | 1334-1346 | P3:152 | org | 2/0 | Per-org/fiscal-year invoice numbering |
| `invoices` | `Invoice` | 1348-1384 | P3:163 | org + outlet, status | 2/2 | GST invoices; immutable after issue |
| `invoice_items` | `InvoiceItem` | 1386-1406 | P3:189 | org | 1/1 | Invoice lines; frozen after issue |
| `payments` | `Payment` | 1408-1443 | P3:207 | org, status | 4/3 | Payments; optional `invoiceId` from P3a |
| `payment_allocations` | `PaymentAllocation` | 1445-1461 | P3:229 | org | 2/1 | Payment-to-invoice allocations with cap trigger |
| `payment_gateway_events` | `PaymentGatewayEvent` | 1463-1484 | P3:241 | org | 2/1 | Gateway event dedupe |
| `payment_gateway_accounts` | `PaymentGatewayAccount` | 1486-1502 | P3:259 | org | 2/0 | Per-tenant encrypted gateway credentials (see risk R6) |
| `refunds` | `Refund` | 1504-1524 | P3:274 | org, status | 2/1 | Refunds with payment cap trigger |
| `credit_notes` | `CreditNote` | 1526-1543 | P3:290 | org | 2/0 | Credit notes |
| `expense_categories` | `ExpenseCategory` | 1545-1559 | P3:304 | org | 2/0 | Expense categories |
| `expenses` | `Expense` | 1561-1585 | P3:315 | org + outlet | 1/2 | Expenses |
| `ledger_accounts` | `LedgerAccount` | 1587-1603 | P3:334 | org | 2/0 | Chart of accounts |
| `journal_entries` | `JournalEntry` | 1605-1625 | P3:347 | org, status | 2/1 | Double-entry journals; immutable when POSTED |
| `journal_lines` | `JournalLine` | 1627-1643 | P3:363 | org | 1/1 | Journal lines; debit/credit one-sided CHECK |

### 4.4 Phase 4 — communications

| Table | Prisma model | Schema lines | Created in | Tenancy / lifecycle | U/I | Purpose |
| --- | --- | --- | --- | --- | ---: | --- |
| `whatsapp_accounts` | `WhatsAppAccount` | 1703-1728 | P4:47 | org, status | 3/1 | WhatsApp sender accounts |
| `whatsapp_credentials` | `WhatsAppCredential` | 1730-1749 | P4:63 | org | 2/0 | Envelope-encrypted WhatsApp tokens |
| `whatsapp_templates` | `WhatsAppTemplate` | 1751-1773 | P4:80 | org, status | 2/1 | Provider templates |
| `whatsapp_messages` | `WhatsAppMessage` | 1775-1801 | P4:97 | org, status | 2/1 | Outbound/inbound messages with idempotency keys |
| `whatsapp_conversations` | `WhatsAppConversation` | 1803-1824 | P4:118 | org, status | 2/1 | Conversation threads |
| `whatsapp_conversation_messages` | `WhatsAppConversationMessage` | 1826-1844 | P4:133 | org | 2/1 | Conversation messages |
| `whatsapp_webhook_events` | `WhatsAppWebhookEvent` | 1846-1861 | P4:148 | org | 2/0 | Provider event dedupe |
| `whatsapp_campaigns` | `WhatsAppCampaign` | 1863-1883 | P4:161 | org, status | 1/1 | WhatsApp campaigns |
| `email_accounts` | `EmailAccount` | 1885-1902 | P4:178 | org, status | 2/0 | Email sender accounts |
| `email_credentials` | `EmailCredential` | 1904-1922 | P4:192 | org | 2/0 | Envelope-encrypted email secrets |
| `email_templates` | `EmailTemplate` | 1924-1940 | P4:208 | org | 2/0 | Email templates |
| `email_campaigns` | `EmailCampaign` | 1942-1963 | P4:222 | org, status | 1/1 | Email campaigns |
| `email_events` | `EmailEvent` | 1965-1985 | P4:239 + P4a:4 | org | 2/2 | Delivery/bounce/complaint events |
| `communication_consents` | `CommunicationConsent` | 1987-2005 | P4:254 | org, status | 2/0 | Member channel/purpose consent |
| `suppression_lists` | `SuppressionList` | 2007-2020 | P4:270 | org | 2/0 | Suppressed recipients |
| `notification_messages` | `NotificationMessage` | 2022-2042 | P4:282 | org, status | 1/1 | In-app notification queue/history |

### 4.5 Phase 5 — automation

| Table | Prisma model | Schema lines | Created in | Tenancy / lifecycle | U/I | Purpose |
| --- | --- | --- | --- | --- | ---: | --- |
| `automation_workflows` | `AutomationWorkflow` | 2099-2125 | P5:16 | org, status | 2/1 | Workflow definitions (data, not executable code) |
| `automation_workflow_versions` | `AutomationWorkflowVersion` | 2127-2145 | P5:34 | org | 2/0 | Versioned workflow graphs |
| `automation_events` | `AutomationEvent` | 2147-2166 | P5:47 | org, status | 2/1 | Trigger events with dedupe |
| `automation_executions` | `AutomationExecution` | 2168-2198 | P5:62 | org, status | 2/1 | Workflow execution instances |
| `automation_execution_steps` | `AutomationExecutionStep` | 2200-2226 | P5:82 | org, status | 2/1 | Step state; index renamed in P5a |
| `automation_execution_logs` | `AutomationExecutionLog` | 2228-2244 | P5:103 | org | 1/1 | Step logs |
| `automation_schedules` | `AutomationSchedule` | 2246-2266 | P5:115 | org, status | 2/1 | Recurring schedules |
| `automation_dlq` | `AutomationDlq` | 2268-2287 | P5:130 | org, status | 2/1 | Dead-letter queue |
| `automation_webhook_credentials` | `AutomationWebhookCredential` | 2289-2308 | P5:144 | org | 2/0 | Encrypted per-node webhook secrets |
| `automation_payment_links` | `AutomationPaymentLink` | 2310-2333 | P5:159 | org, status | 3/1 | Payment-link tokens with hashed token |

### 4.6 Phase 6 — staff, fitness and classes

| Table | Prisma model | Schema lines | Created in | Tenancy / lifecycle | U/I | Purpose |
| --- | --- | --- | --- | --- | ---: | --- |
| `staff_profiles` | `StaffProfile` | 2387-2407 | P6:13 | org + outlet | 2/1 | Staff profile linked to membership |
| `trainers` | `Trainer` | 2409-2432 | P6:26 | org, status | 3/1 | Trainer records |
| `trainer_availability` | `TrainerAvailability` | 2434-2449 | P6:39 | org | 2/0 | Availability windows with validity CHECK |
| `trainer_assignments` | `TrainerAssignment` | 2451-2470 | P6:50 | org, status | 2/1 | Trainer-to-member assignments |
| `trainer_sessions` | `TrainerSession` | 2472-2495 | P6:63 | org + outlet, status | 1/2 | PT sessions with duration CHECK |
| `exercises` | `Exercise` | 2497-2514 | P6:79 | org | 2/0 | Exercise catalogue |
| `workout_plans` | `WorkoutPlan` | 2516-2531 | P6:92 | org | 2/0 | Workout plan templates |
| `workout_plan_items` | `WorkoutPlanItem` | 2533-2552 | P6:102 | org | 2/0 | Plan items with value CHECK |
| `diet_plans` | `DietPlan` | 2554-2569 | P6:116 | org | 2/0 | Diet plan templates |
| `diet_meals` | `DietMeal` | 2571-2586 | P6:126 | org | 2/0 | Diet meals |
| `member_workout_assignments` | `MemberWorkoutAssignment` | 2588-2609 | P6:137 | org, status | 2/1 | Assigned workout plans |
| `member_diet_assignments` | `MemberDietAssignment` | 2611-2632 | P6:152 | org, status | 2/1 | Assigned diet plans |
| `member_measurements` | `MemberMeasurement` | 2634-2651 | P6:167 | org | 1/1 | Body measurements with value CHECK |
| `class_schedules` | `ClassSchedule` | 2653-2676 | P6:180 | org + outlet, status | 1/1 | Class schedule with capacity/time CHECKs |
| `class_bookings` | `ClassBooking` | 2678-2696 | P6:196 | org, status | 2/1 | Member class bookings |
| `class_waitlists` | `ClassWaitlist` | 2698-2717 | P6:208 | org, status | 3/0 | Waitlist positions with positive CHECK |

### 4.7 Phase 7 — member portal

| Table | Prisma model | Schema lines | Created in | Tenancy / lifecycle | U/I | Purpose |
| --- | --- | --- | --- | --- | ---: | --- |
| `member_invitations` | `MemberInvitation` | 2750-2771 | P7:16 | org, status | 2/1 | Member portal invitations with token hash |
| `member_devices` | `MemberDevice` | 2773-2790 | P7:32 | org, status | 1/1 | Member device registrations with token hash |
| `member_support_requests` | `MemberSupportRequest` | 2792-2808 | P7:46 | org, status | 1/1 | Member support tickets |
| `member_referrals` | `MemberReferral` | 2810-2829 | P7:59 | org, status | 2/1 | Referral codes and conversion state |

## 5. RLS, roles and connection handling

### 5.1 Policies

- Baseline policy template: `USING ("organizationId" = NULLIF(current_setting('app.organization_id', true), '')::uuid)` with matching `WITH CHECK`; first introduced in `init:388-403` and hardened for empty GUCs in `rls_empty_context:28-42`.
- Bootstrap exceptions:
  - `organizations` uses `id = app.organization_id` OR membership via `app.user_id` (`init:364-375`, `rls_empty_context:6-16`).
  - `organization_users` exposes only the session user's memberships when no org is selected (`init:377-386`, `rls_empty_context:18-26`).
  - `audit_logs` allows tenant rows by org, and platform rows only when `NULLIF(current_setting('app.is_platform_admin', true), '') = 'true'` (`phase1_auth_rbac:96-113`).
- `platform_ledger_entries` is the single `organizationId` table excluded from RLS by design (`schema-isolation.spec.ts:43-49`; `docs/architecture/MULTI_TENANCY.md:265-269`).
- RLS loops by phase: Phase 2 17 tables (`phase2:411-430`), Phase 3 21 (`phase3:885-904`), Phase 4 16 (`phase4:515-534`), Phase 5 10 (`phase5:246-263`), Phase 6 16 (`phase6:338-355`), Phase 7 4 (`phase7:104-119`), Phase 8 2 (`phase8:124-137`).
- `FORCE ROW LEVEL SECURITY` is applied in the same loops, so even the owner is filtered if it accidentally connects (`docs/architecture/MULTI_TENANCY.md:229-230`).

### 5.2 Roles and connection URLs

| Role | Properties | Used by | Evidence |
| --- | --- | --- | --- |
| `gym` | schema owner; used by Prisma CLI/migrations | migration tooling | `README.md:158-166`; `docs/architecture/MULTI_TENANCY.md:224` |
| `gym_app` | `NOSUPERUSER NOBYPASSRLS LOGIN` | API/worker runtime | `infrastructure/docker/postgres/init/01-app-role.sh:24-26`; `apps/api/src/platform/database/prisma.service.ts:11-15` uses `APP_DATABASE_URL` |
| `gym_platform` | `BYPASSRLS`; cross-tenant admin/billing only | audited platform paths | `01-app-role.sh:28-30`; `platform-prisma.service.ts:5-13` uses `PLATFORM_DATABASE_URL` |
| `gym_readonly` | planned, SELECT-only, RLS applies | analytics later | `docs/architecture/MULTI_TENANCY.md:227` |

- Role creation is **outside Prisma migrations**, in the Docker/CI Postgres init script (`01-app-role.sh:15-46`). A fresh database that applies migrations without this bootstrap will fail on grants.
- Defaults are also established there: future tables inherit DML for `gym_app` and SELECT for `gym_platform` (`01-app-role.sh:38-45`). This is why every migration still includes explicit grants.

### 5.3 Transaction-local context

- `withTenantTransaction()` wraps all calls in `prisma.$transaction` with a 10s timeout and 5s max wait, then sets GUCs with `set_config(..., true)` (`apps/api/src/platform/database/tenant-transaction.ts:17-29,68-72`). Transaction-local settings are safe under transaction pooling.
- `withAuthBootstrap()` sets `app.organization_id = ''`, `app.user_id = <verified user>`, `app.is_platform_admin = false` for the org switcher (`tenant-transaction.ts:31-50`).
- `withPlatformContext()` sets an empty org/user and `app.is_platform_admin = true`; comment warns never to call it from tenant handlers (`tenant-transaction.ts:52-66`).
- Tenant resolution validates membership before setting tenant context (`apps/api/src/platform/tenant/tenant-context.service.ts:54-62,97-149`); outlet selection is validated against explicit grants and non-deleted outlets (`:64-95`); `assertOutletAccess()` hides out-of-scope rows as 404 (`:197-203`).
- Member sessions are resolved from cookie identity and live member row, not request-supplied `memberId`/`organizationId` (`apps/api/src/platform/access-control/member.guard.ts:19-24,54-80`).
- Platform auth/guard path is separate and audited (`apps/api/src/platform/access-control/platform.guard.ts:19-74`; `apps/api/src/platform/platform-auth/platform-auth.service.ts`).

### 5.4 Grant matrix (static)

| Table group | `gym_app` | `gym_platform` | Evidence |
| --- | --- | --- | --- |
| Core tenant tables from P0-P7 | SELECT/INSERT/UPDATE/DELETE | SELECT only | `init:418-420`, phase grant blocks at `phase2:432-445`, `phase3:906-919`, `phase4:536-549`, `phase5:265-276`, `phase6:357-368`, `phase7:121-126` |
| `organization_user_roles`, `invitations`, `platform_recovery_codes` | DML | SELECT | `phase1:115-117` |
| `subscription_invoices`, `usage_records` | SELECT only; DML revoked | DML | `phase8:140-149`; `phase8_platform_grants:9-14` |
| `coupons`, `platform_ledger_entries`, `platform_webhook_events` | ALL revoked | DML granted | `phase8:141-149`; `phase8_platform_grants:6` |
| `platform_users`, `platform_recovery_codes` | ALL revoked after P8 hardening | retained | `phase8_platform_grants:7`; `phase8:145-149` |
| `user_recovery_codes` | DML | DML revoked | `phase8_owner_mfa:24-27` |
| Global `users`, `permissions`, `subscription_plans` | DML retained from broad P0 grant | SELECT retained | `init:418-420`; no later revoke found (see risk R2) |

## 6. Constraints, triggers, idempotency and lifecycle enforcement

### 6.1 Referential integrity

- 219 FK constraints were counted in migration DDL; 106 are composite and include `organizationId`, preventing cross-tenant parent references.
- Representative hand-written composite FKs: `user_outlet_access_membership_fk` (`init:348-353`), `organization_user_roles` FKs (`phase1:69-72`), `payments_invoiceId_organizationId_fkey` (`phase3_payment_invoice_reference:5-9`).
- Static verification coverage: `apps/api/src/platform/database/schema-isolation.spec.ts:144-310` asserts a long list of composite FKs and uniqueness constraints; `scripts/verify-tenant-isolation.sql:39-201` checks Phase 0-4 constraint sets and `:231-428` checks later phases and grants.

### 6.2 Uniqueness and idempotency

- Org-scoped natural keys are the norm, e.g. `members_organizationId_memberCode_key` (`phase2:253`), `invoices_organizationId_invoiceNumber_key` (`phase3:445`), `whatsapp_webhook_events_organizationId_accountId_eventKey_key` (`phase4:354`), `automation_events_organizationId_eventId_key` (`phase5:249`).
- Partial uniqueness examples: one live subscription per org (`init:355-358`), one pending invitation per email/org (`phase1:60-63`), one active membership plan assignment (`phase2:287`), one active lead assignment (`phase3:743-744`).
- `IdempotencyService.claim()` deletes expired keys, inserts with `ON CONFLICT DO NOTHING`, and `complete()` stores the response—all inside the same tenant transaction (`apps/api/src/platform/idempotency/idempotency.service.ts:11-62`).
- Idempotency scopes found statically: `whatsapp.send`, `whatsapp.campaign.send` (`modules/whatsapp/whatsapp.service.ts:350,423,473,673,690`), `email.send`, `email.campaign.send` (`modules/email/email.service.ts:245,283,324,404,421`), `payment.create`, `payment.refund`, `payment.capture` (`modules/payments/payments.service.ts:122,161,292,356,429,474`), `notifications.send` (`modules/notifications/notifications.service.ts:98,161,229`), `fitness.session.create`, `fitness.class.booking` (`modules/fitness/fitness.service.ts:347,390,796,827,867`).

### 6.3 Immutability and business CHECKs

| Trigger | Purpose | Evidence |
| --- | --- | --- |
| `journal_entries_posted_immutable` | blocks UPDATE/DELETE of POSTED journals | `phase3:748-762` |
| `journal_lines_posted_immutable` | freezes lines of POSTED journals | `phase3:764-780` |
| `journal_entries_balanced_on_post` | debit must equal credit before POSTED | `phase3:782-801` |
| `invoices_issued_immutable` | freezes issued invoice content; allows status/issuedAt transition after P3b | `phase3:803-821`; `phase3_invoice_issue_immutability:4-20` |
| `invoice_items_frozen_after_issue` | freezes lines after issue | `phase3:823-839` |
| `payment_allocations_within_payment` | allocations cannot exceed payment amount | `phase3:843-862` |
| `refunds_within_payment` | refunds cannot exceed payment amount | `phase3:864-883` |

Named CHECK constraints asserted by `schema-isolation.spec.ts:329-352` include 8 finance constraints (`invoice_total_positive`, `invoice_item_amounts_valid`, `payment_amount_positive`, `payment_allocation_amount_positive`, `refund_amount_positive`, `credit_note_amount_positive`, `expense_positive`, `journal_line_one_sided`) and 7 fitness constraints (`trainer_availability_time_valid`, `trainer_session_duration_valid`, `workout_plan_item_values_valid`, `member_measurement_values_valid`, `class_schedule_capacity_positive`, `class_schedule_time_valid`, `class_waitlist_position_positive`).

### 6.4 Soft delete and retention

- `Organization` soft delete/purge: `softDeleteOrganization()` sets `status = SUSPENDED`, `deletedAt`, and 90-day `retentionExpiresAt`; `restoreOrganization()` clears them; `purgeOrganization()` hard-deletes the organization (`apps/api/src/platform/saas-billing/saas-billing.service.ts:169-248`; controller at `:64-100`).
- `Outlet` and `Member` deletes are soft: `outlets.service.ts:53-65`, `members.service.ts:172`.
- RLS does **not** filter `deletedAt`; application queries must add `deletedAt: null` (examples: `tenant-context.service.ts:82-85`, `members.service.ts:50`, `payments.service.ts:619`).

## 7. CRUD and data-access map from code

Static scan of 205 TypeScript files under `apps/api/src`:

- 30 files import/use `withTenantTransaction`: attendance, automation engine/queue/service, CRM, email, finance, fitness, invitations, member auth/portal, members, membership plans, memberships, notifications, organizations, outlets, invoices, payments, roles, WhatsApp webhook/service, member/tenant guards, audit, OTP, messaging policy, SaaS billing, tenant context.
- 13 files reference `PlatformPrismaService`: automation engine/queue, email webhook, payment webhook, WhatsApp meta webhook, tenant guard, database module/service, platform auth/admin/controller/module, SaaS billing service/lifecycle.
- There is no separate repository layer visible; services call Prisma models directly. `docs/architecture/MULTI_TENANCY.md:376-389` lists unscoped `findUnique({ where: { id } })`, client-controlled org IDs, and raw string interpolation as rejected anti-patterns.
- Global identity writes outside tenant transactions are intentional: `auth.service.ts` (`user`, `userRecoveryCode`), `platform-auth.service.ts` (`platformUser`, `platformRecoveryCode`), `roles.service.ts:39` (`permission` upsert).
- Platform billing uses the BYPASSRLS client: in `saas-billing.service.ts:55-61`, `this.prisma` is `PlatformPrismaService` and `tenantPrisma` is the RLS `PrismaService`; tenant-facing methods use `withTenantTransaction` at `:804,816`.
- Cross-tenant lifecycle transitions update `subscription`, `organization`, and write a `SYSTEM` audit row in one platform transaction (`subscription-lifecycle.ts:12-74`).
- Audit writes route tenant rows through a tenant transaction and platform rows through `withPlatformContext` (`apps/api/src/platform/audit/audit.service.ts:20-42`).

## 8. Sensitive data inventory

| Table / field(s) | Schema line(s) | Stored form / control (static) |
| --- | --- | --- |
| `users.passwordHash`, `users.mfaSecretEncrypted` | 297, 308 | Password hashing uses Argon2id (`apps/api/src/platform/auth/password.service.ts:2-18`); MFA secret encrypted with AES-GCM (`platform-auth/mfa.service.ts:36-43`, `auth.service.ts:687-760`) |
| `user_recovery_codes.codeHash` | 347 | SHA-256 style hash; codes generated and shown once (see `apps/api/scripts/bootstrap-platform-user.mjs:47-69` for platform analogue) |
| `platform_users.passwordHash`, `platform_users.mfaSecretEncrypted` | 361, 364 | Argon2id password hash; AES-GCM MFA encryption (`platform-auth.service.ts:367-404`) |
| `platform_recovery_codes.codeHash` | 380 | Hashed single-use recovery codes (`phase1:9-17`; bootstrap script `:47-54`) |
| `invitations.tokenHash` | 595 | SHA-256 of invite token; raw token only returned to caller, unique indexed (`phase1:36,55`) |
| `device_credentials.encryptedCredentials`, `encryptedDek`, `nonce`, `authTag` | 1108-1111 | AES-256-GCM envelope (`apps/api/src/modules/attendance/device-credentials.service.ts:2-38`) |
| `payment_gateway_accounts.keyIdEncrypted`, `secretEncrypted`, `webhookSecretEncrypted` | 1490-1492 | Encrypted columns exist, but no runtime write/read was found outside a test count (see risk R6) |
| `whatsapp_credentials.encryptedAccessToken`, `encryptedDek`, `nonce`, `authTag` | 1734-1737 | Envelope encryption via `platform/crypto/crypto.service.ts:16-65`; writes at `whatsapp.service.ts:213-216` |
| `email_credentials.encryptedSecret`, `encryptedDek`, `nonce`, `authTag` | 1908-1911 | Envelope encryption; writes at `email.service.ts:131-134` |
| `automation_webhook_credentials.ciphertext`, `encryptedDek`, `nonce`, `authTag` | 2294-2297 | Envelope encryption; writes at `automation.service.ts:555-560` |
| `automation_payment_links.tokenHash` | 2316 | Hashed link token; unique org-scoped token index (`phase5:159,209`) |
| `member_invitations.tokenHash` | 2755 | Hashed invite token; unique indexes at `phase7:73-75` |
| `member_devices.tokenHash` | 2778 | Hashed device token; unique at `phase7:78` |
| `platform_webhook_events.payloadHash` | 804 | Provider payload dedupe hash; platform-owned, no `gym_app` grant |
| JSON containers | e.g. `organization_settings.settingsJson` `:616`, `subscription_plans.featuresJson/limitsJson` `:411-412`, `idempotency_keys.responseJson` `:1671`, `domain_events.payload` `:1688` | JSONB; may contain PII or response payloads depending on caller. No field-level redaction was found in schema; treat as sensitive-by-contents. |

The central envelope encryption helper derives a master key from `ENCRYPTION_MASTER_KEY`, generates a fresh DEK per record, and uses AES-256-GCM for both payload and wrapped DEK (`apps/api/src/platform/crypto/crypto.service.ts:16-65`). MFA uses a separate AES-GCM helper (`platform-auth/mfa.service.ts:36-43`). Password hashing parameters are `argon2id`, memory 65,536, time 3, parallelism 1 (`password.service.ts:2-18`; bootstrap `:35-40`).

## 9. Verification assets present (not executed)

| Asset | What it statically checks |
| --- | --- |
| `package.json:32` (`db:verify`) | Runs `scripts/verify-tenant-isolation.sql` through Prisma `db execute` with the schema-owner URL |
| `scripts/verify-tenant-isolation.sql:6-35` | Every table with `organizationId` except `platform_ledger_entries`, plus `organizations`, has RLS, FORCE RLS, and a policy |
| `scripts/verify-tenant-isolation.sql:39-201` | Phase 0-4 composite FKs, invitation uniqueness, money/immutability triggers, runtime role properties/grants |
| `scripts/verify-tenant-isolation.sql:231-428` | Phase 5-8 FKs/indexes/grants, including tenant read-only billing and platform-only accounting |
| `scripts/verify-tenant-isolation.sql:439-906` | Two-tenant fail-closed behaviour, org A/B isolation, platform audit visibility, self-membership bootstrap |
| `apps/api/src/platform/database/schema-isolation.spec.ts:23-142` | Live DB introspection of RLS/FORCE/policy shape; expected list is `arrayContaining`, but the loop asserts every discovered org table |
| `schema-isolation.spec.ts:144-310` | Composite FKs and critical uniqueness indexes |
| `schema-isolation.spec.ts:311-353` | Seven finance triggers and 15 named CHECK constraints |
| `schema-isolation.spec.ts:355-437` | `gym_app` no BYPASSRLS; app/platform grant boundaries |
| `apps/api/src/platform/tenant/leak-matrix.spec.ts:19-585` | T1-T12, T14-T22 tenant leak matrix; T13 is in `modules/automation/automation.integration.spec.ts:313` |
| Other integration specs | members, memberships, CRM, finance/payments, communications, fitness, member portal, automation, auth, SaaS billing |
| `scripts/phase2-smoke.mjs` … `phase9-smoke.mjs` | Live HTTP smoke scripts requiring running API/Postgres/Redis/services; create throwaway orgs; no demo data |
| `docs/qa/TESTING_STRATEGY.md:29-31,129,262` | Documents URL roles, smoke expectations, and the intended `gym_app` assertions |

**None of these were run in this audit.** Their presence is an inventory fact, not a pass/fail result.

## 10. QA risk and consistency observations

All items below are static observations requiring runtime or owner review; none are presented as confirmed defects.

| ID | Severity (provisional) | Observation | Evidence / next check |
| --- | --- | --- | --- |
| R1 | High | Platform `purgeOrganization()` hard-deletes the organization, but cascade deletes may be blocked by immutability triggers: `enforce_invoice_immutable()` raises on DELETE of any non-DRAFT invoice, and `enforce_posted_journal_immutable()` raises on any journal DELETE. Purging a tenant with issued invoices or posted journals may fail or be partially blocked. | `saas-billing.service.ts:224-248`; `phase3:748-821`; `phase3_invoice_issue_immutability:4-10`. Verify with a disposable tenant containing issued invoices/posted journals. |
| R2 | High | `gym_app` retains DML on global `subscription_plans` from the broad P0 grant and default privileges; no later REVOKE or verify-script check removes/asserts this. Tenant runtime should likely have SELECT only. | `init:418-420`; `01-app-role.sh:38-41`; no `REVOKE ... subscription_plans` found; `verify-tenant-isolation.sql` has no plan privilege assertion. Check `has_table_privilege('gym_app','public.subscription_plans','INSERT/UPDATE/DELETE')`. |
| R3 | Medium | `platform_ledger_entries` carries `organizationId` but deliberately has no RLS. Safety relies entirely on role separation/revokes; any accidental owner connection or grant bypasses tenant intent. | `schema.prisma:782-797`; `docs/architecture/MULTI_TENANCY.md:265-269`; `phase8_platform_grants:6`. Confirm no `gym_app` grant and that only audited platform code uses `gym_platform`. |
| R4 | Medium | Documentation drift: ERD says snake_case columns, UUID v7 PKs, and describes `idempotency_keys` as globally pooled; schema/migrations use camelCase, `@default(uuid())`, and an org-scoped RLS table with unique `(organizationId, scope, key)`. | `docs/database/ENTITY_RELATIONSHIPS.md:10-22,49-50,493`; `schema.prisma:450,1666-1678`; `init:299,388-403`. Update docs or schema to a single contract. |
| R5 | Medium | Phase 10 backfill marks every pre-existing user, member and platform user as email-verified. This is an explicit trust assumption; unverified legacy accounts cannot be distinguished afterwards. | `phase10:21-27`. Confirm product/security acceptance. |
| R6 | Medium | `payment_gateway_accounts` has encrypted credential columns but runtime payments use global `RazorpayService` config; no per-tenant credential read/write path was found. Either the table is dormant or tenant credential isolation is unimplemented. | `schema.prisma:1486-1502`; `modules/payments/razorpay.service.ts`; `payments.service.ts:208-251`; only test reference at `payments.integration.spec.ts:379`. |
| R7 | Low | Permission cache TTL is 60s and role changes bump a version key, but invitation acceptance rewrites `organizationUserRole` rows without calling `bumpPermissionVersion()`. An existing user re-invited with a new role may retain stale permissions briefly. | `tenant-context.service.ts:14-17,205-245`; `roles.service.ts:115,151,185`; `invitations.service.ts:192-201`. |
| R8 | Low | Migrations are not self-contained on a fresh database: roles and default privileges must be bootstrapped first. | `01-app-role.sh:15-46`; `init:418-420` assumes roles exist. Confirm deploy order. |
| R9 | Low | RLS does not encode soft-delete filtering; correctness depends on every query adding `deletedAt: null`. | `tenant-context.service.ts:82-85`; `members.service.ts:50`; `outlets.service.ts:24,55`; no policy clause references `deletedAt`. |
| R10 | Low | `users.phone` remains globally unique after the Phase 10 email/WhatsApp/Google shift, which may block phone reuse across identities. | `init:233`; `phase10:1-8`; `schema.prisma:296`. Confirm intended identity constraint. |
| R11 | Info | Repository docs state Phase 0-8 “implemented and verified”; this audit performed only static inspection and did not validate live DB state or test results. | `docs/database/ENTITY_RELATIONSHIPS.md:3`; `docs/qa/TESTING_STRATEGY.md`. Request CI/verify output before accepting that claim. |

## 11. Suggested runtime verification checklist (deferred; not performed)

1. Run `pnpm prisma migrate status` / `db:verify` against a disposable database created via `01-app-role.sh`; record results separately. Do not run against production from this audit.
2. Confirm live counts: 108 tables, 59 enums, 99 RLS tables with FORCE and policy, 279 indexes, 219 FKs, 7 triggers.
3. Query `has_table_privilege` for `gym_app` on `subscription_plans` (R2) and confirm no grant on platform accounting tables.
4. Exercise platform purge with issued invoices and posted journals (R1).
5. Confirm Phase 10 `googleSubject` uniqueness and email-verification behaviour with real registration/login flows.
6. Confirm `payment_gateway_accounts` is intentionally unused or wire per-tenant credentials through the envelope-encryption helper (R6).
7. Reconcile ERD naming/UUID/idempotency statements with the schema (R4), and update docs if the schema is authoritative.

---

End of inventory. No database commands, migrations, tests, or smoke scripts were executed during preparation of this document.
