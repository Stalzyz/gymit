# Entity Relationships and Schema Conventions

Status: **Finalized; Phases 0–8 implemented and verified** · Last updated: 2026-11-30

Source of truth at runtime is Prisma `schema.prisma` plus hand-written SQL migrations for
constraints Prisma cannot express (composite FKs, RLS, grants). This document is the design
contract those migrations must satisfy.

---

## 1. Global conventions

| Rule | Specification |
| --- | --- |
| Primary keys | UUID v7 (time-sortable), `uuid` type, generated in app (`uuidv7`) or DB |
| Tenant key | `organization_id uuid NOT NULL` on every tenant-owned row, indexed first |
| Outlet key | `outlet_id uuid` on outlet-owned rows, indexed with org |
| Timestamps | `created_at`, `updated_at` `timestamptz`, stored UTC; org timezone used for display/bucketing |
| Soft delete | `deleted_at timestamptz NULL` on operational records; financial rows never deleted |
| Money | `numeric(14,2)`, exposed as `Prisma.Decimal`; never JS `number` for computation |
| Percent/tax rate | `numeric(7,4)` (e.g. 18.0000) |
| Durations | integer days/months; date ranges use `date` or `timestamptz` as noted |
| Enums | Postgres enums for stable states; string + check constraint where states change often |
| JSON | `jsonb` for workflow definitions, settings, event payloads; never store money in JSON |
| Uniqueness | Always scoped: `UNIQUE (organization_id, <natural_key>)` |
| Indexes | Composite `(organization_id, outlet_id, status, created_at desc)` for list endpoints |
| Auditing | Sensitive writes produce `audit_logs`; financial postings are immutable |
| Idempotency | `idempotency_keys` + provider event tables with unique keys |

### Tenant-safe reference pattern

Every child that points at a tenant parent carries a redundant `organization_id`, and the FK
is composite. Example:

```sql
ALTER TABLE members ADD CONSTRAINT members_id_org_key UNIQUE (id, organization_id);

ALTER TABLE invoices
  ADD CONSTRAINT invoices_member_fk
  FOREIGN KEY (member_id, organization_id) REFERENCES members (id, organization_id);
```

This is repeated for every parent/child pair in the diagrams below. Where a diagram shows a
plain relation, read it as `(id, organization_id)`.

### Global tables (no `organization_id`, no RLS)

`users`, `platform_users`, `permissions`, `subscription_plans`, `coupons`, `user_recovery_codes`,
`platform_recovery_codes`, `platform_webhook_events`, `idempotency_keys` (keyed by org scope but
pooled globally), `audit_logs` (carries optional org id for reporting).

OTP challenges are **not** a durable SQL table: they live only in Redis (`otp:challenge:*`,
`otp:recipient:*`, `otp:resend:*`, `otp:rate:*`) with hashed codes, five-minute expiry, five
attempts, a 60-second resend cooldown and single-use consumption. There is no SMS OTP channel or
SMS database field.

Phase 8 platform accounting tables are deliberately outside tenant RLS:
`platform_ledger_entries` and `platform_webhook_events` have no tenant RLS policy and no `gym_app`
grant; only `gym_platform` writes them. Among the new billing tables, `gym_app` can read only
`subscription_invoices` and `usage_records` (RLS-protected, read-only). `db:verify` and the
schema-isolation tests assert these grants.

---

## 2. Domain map

```
platform & identity ──▶ organizations ──▶ outlets
                              │              │
        ┌─────────────────────┼──────────────┼──────────────────┐
        ▼                     ▼              ▼                  ▼
 members/memberships     finance/payments  attendance      staff/fitness
        │                     │              │                  │
        └─────────────────────┴──────────────┴──────────────────┘
                              │
                     domain_events (outbox)
                              ▼
                     automation / notifications
                              ▼
                  whatsapp / email (per-org accounts)
```

---

## 3. Platform, identity and tenancy

```mermaid
erDiagram
    USERS ||--o{ ORGANIZATION_USERS : "membership"
    USERS ||--o{ INVITATIONS : "invited user"
    ORGANIZATIONS ||--o{ ORGANIZATION_USERS : "has members"
    ORGANIZATIONS ||--o{ OUTLETS : "has"
    ORGANIZATIONS ||--o{ ORGANIZATION_SETTINGS : "settings"
    ORGANIZATIONS ||--o{ ORGANIZATION_DOMAINS : "domains"
    ORGANIZATIONS ||--o{ ROLES : "custom roles"
    ROLES ||--o{ ROLE_PERMISSIONS : "grants"
    PERMISSIONS ||--o{ ROLE_PERMISSIONS : "used by"
    ORGANIZATION_USERS ||--o{ USER_OUTLET_ACCESS : "outlet scope"
    OUTLETS ||--o{ USER_OUTLET_ACCESS : "accessible by"
    ORGANIZATIONS ||--o{ SUBSCRIPTIONS : "subscribed"
    SUBSCRIPTION_PLANS ||--o{ SUBSCRIPTIONS : "plan"
    SUBSCRIPTION_PLANS ||--o{ COUPONS : "discount"
    COUPONS ||--o{ SUBSCRIPTIONS : "applied to"
    SUBSCRIPTIONS ||--o{ SUBSCRIPTION_INVOICES : "billed"
    ORGANIZATIONS ||--o{ USAGE_RECORDS : "metered"
    USERS ||--o{ USER_RECOVERY_CODES : "hashes"
    PLATFORM_USERS ||--o{ PLATFORM_RECOVERY_CODES : "hashes"
```

### Table notes

| Table | Key fields / constraints |
| --- | --- |
| `organizations` | `id`, `name`, `slug` **globally unique**, `status` (TRIAL/ACTIVE/PAST_DUE/SUSPENDED), `timezone`, `currency`, `logo_url`, `state_code` (for GST), `deleted_at`, `retention_expires_at` (platform-only churn lifecycle, 90-day retention) |
| `organization_settings` | `organization_id UNIQUE`, `settings_json` (branding, membership rules, invoice prefix, working hours) |
| `organization_domains` | `organization_id`, `domain UNIQUE`, `verified_at`; unused in v1 except reserved subdomain |
| `users` | `email UNIQUE`, `password_hash`, `status`, `last_login_at`; global identity; `email_verified_at` (Prisma `emailVerifiedAt`, mandatory email OTP verification), `whatsapp_number`, `whatsapp_verified_at` (optional, previously verified/linked numbers only), `google_subject UNIQUE` (set after code + PKCE exchange); `mfa_enabled`, `mfa_secret_encrypted` for optional owner/staff MFA. No SMS OTP field and no durable OTP table |
| `user_recovery_codes` | `userId`, `codeHash UNIQUE`, `usedAt`; hashed single-use recovery codes for user MFA |
| `platform_users` | separate table, `mfa_secret_encrypted`, `mfa_enabled`; platform staff only, `SUPER_ADMIN` MFA mandatory and `SUPPORT` not gated |
| `platform_recovery_codes` | `platformUserId`, `codeHash UNIQUE`, `usedAt`; hashed single-use recovery codes for platform MFA |
| `organization_users` | `UNIQUE (organization_id, user_id)`, `status`, `joined_at`, `title` |
| `invitations` | `organization_id`, `email`, `role_id`, `token_hash`, `expires_at`, `accepted_at`; one active per email per org |
| `outlets` | `UNIQUE (organization_id, code)`, address, phone, `status`; `organization_id` immutable |
| `roles` | `UNIQUE (organization_id, name)`, `is_system`, `outlet_scoped boolean` |
| `permissions` | global `key UNIQUE` (`members.view`), `description`, `module` |
| `role_permissions` | `UNIQUE (role_id, permission_id)`, `organization_id` for RLS |
| `user_outlet_access` | `UNIQUE (organization_id, user_id, outlet_id)`, optional permission overrides JSON |
| `subscriptions` | `UNIQUE (organization_id)` for active row via partial index, `plan_id`, `coupon_id`, `status`, period, `trial_ends_at`, `grace_ends_at`, `cancel_at_period_end`, `last_failure_at` |
| `subscription_plans` | global, `price_monthly/quarterly/yearly numeric`, `billing_interval` (`BillingInterval`), `trial_days` (default 14), `grace_days` (default 7), `features_json`, `limits_json`, `is_active` |
| `coupons` | global, `code UNIQUE`, `percent_off`/`amount_off`, `applies_to_plan_id`, `max_redemptions`, `redemptions`, `status` (`CouponStatus`), `expires_at`; can override plan trial |
| `subscription_invoices` | `organization_id`, `subscription_id`, `invoice_number UNIQUE (organization_id, invoice_number)`, `amount`, `tax_amount`, `total_amount`, `currency` (INR), status (`SubscriptionInvoiceStatus`), `razorpay_*_id`; `gym_app` read-only |
| `usage_records` | `organization_id`, `metric`, `quantity`, `recorded_at`; aggregated per day, `UNIQUE (organization_id, metric, recorded_at)`; `gym_app` read-only |
| `platform_ledger_entries` | platform-only, no tenant RLS policy and no `gym_app` grant; `entry_type` (`PlatformLedgerEntryType`), `amount`, `currency`, `reference`, `occurred_at`, optional `subscription_invoice_id` |
| `platform_webhook_events` | platform-only, no tenant RLS policy and no `gym_app` grant; `UNIQUE (provider, event_id)`, `payload_hash`, `processed_at`; event-id dedupe for renewal webhooks |

**Distinction to preserve:** `users` are global identities; `organization_users` is the
tenancy edge. Role assignments and outlet access both carry `organization_id`. The additive
auth-contact migration adds the verification columns to `users` and tenant `members`; a unique
index on `users.google_subject` allows one linked Google identity per global user. Registration
requires email OTP verification but a skipped WhatsApp verification never blocks provisioning.

---

## 4. Members and membership lifecycle

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ MEMBERS : "owns"
    OUTLETS ||--o{ MEMBERS : "home outlet"
    MEMBERS ||--o| MEMBER_PROFILES : "details"
    MEMBERS ||--o{ MEMBER_DOCUMENTS : "uploads"
    MEMBERS ||--o{ MEMBER_NOTES : "notes"
    MEMBERS ||--o{ MEMBER_TAG_ASSIGNMENTS : "tagged"
    MEMBER_TAGS ||--o{ MEMBER_TAG_ASSIGNMENTS : "applied"
    MEMBERS ||--o{ MEMBER_MEMBERSHIPS : "history"
    MEMBERSHIP_PLANS ||--o{ MEMBER_MEMBERSHIPS : "plan"
    MEMBER_MEMBERSHIPS ||--o{ MEMBERSHIP_FREEZES : "frozen"
    MEMBER_MEMBERSHIPS ||--o{ MEMBERSHIP_HISTORY : "tracked"
```

```mermaid
stateDiagram-v2
    [*] --> PENDING_PAYMENT
    PENDING_PAYMENT --> ACTIVE: payment verified
    PENDING_PAYMENT --> CANCELLED: timeout / manual
    ACTIVE --> FROZEN: freeze
    FROZEN --> ACTIVE: unfreeze (expiry extended by frozen days*)
    ACTIVE --> EXPIRING: scheduler (days_before)
    EXPIRING --> ACTIVE: renewed
    EXPIRING --> EXPIRED: expiry reached
    ACTIVE --> EXPIRED: expiry reached
    EXPIRED --> ACTIVE: renewal creates new membership
    ACTIVE --> CANCELLED: cancelled with reason
    FROZEN --> CANCELLED: cancelled
    CANCELLED --> [*]
```

\* Freeze policy is an open decision (O6).

### Table notes

| Table | Key fields / constraints |
| --- | --- |
| `members` | `UNIQUE (organization_id, member_code)`, `outlet_id`, `name`, `phone`, `email`, `email_verified_at`, `whatsapp_number`, `whatsapp_verified_at`, `gender`, `dob`, `status`, `joined_at`, `deleted_at`, optional `user_id` for PWA login. Tenant-scoped equivalents of the global auth-contact columns; no SMS OTP field |
| `member_profiles` | `UNIQUE (organization_id, member_id)`, address, emergency contact, `medical_notes` (restricted), goals |
| `member_documents` | `file_key`, `document_type`, `verified_at` |
| `member_tags` / assignments | `UNIQUE (organization_id, name)` / `UNIQUE (organization_id, member_id, tag_id)` |
| `membership_plans` | `category` (MEMBERSHIP/PT/SERVICE), `duration_months`, `status`; price and tax live in immutable `membership_plan_versions` rows |
| `member_memberships` | `start_date`, `expiry_date`, `status`, `paid_amount`, `auto_renew`, `frozen_days`; **partial unique index** on `(organization_id, member_id)` where `status IN ('ACTIVE','FROZEN','EXPIRING')` |
| `membership_freezes` | `start_date`, `end_date`, `reason`, `created_by`; an open freeze uses `end_date = start_date` until unfreeze/cancel closes it |
| `membership_history` | `event_type`, `old_value`, `new_value`, `actor_id`, `occurred_at` — append-only; detail API returns it with the membership |
| `member_notes` | `user_id`, `note`, `is_pinned`; text never sent to messaging |

Derived state: `days_remaining`, `outstanding_dues` and `is_checkin_allowed` are computed by
services from membership + invoices + allocations. No editable balance column on `members`.

---

## 5. Attendance and devices

```mermaid
erDiagram
    MEMBERS ||--o{ ATTENDANCE_RECORDS : "checks in"
    OUTLETS ||--o{ ATTENDANCE_RECORDS : "at"
    OUTLETS ||--o{ ATTENDANCE_DEVICES : "has"
    ATTENDANCE_DEVICES ||--o{ DEVICE_CREDENTIALS : "secured by"
    ATTENDANCE_DEVICES ||--o{ BIOMETRIC_MAPPINGS : "maps"
    MEMBERS ||--o{ BIOMETRIC_MAPPINGS : "fingerprint"
    ATTENDANCE_DEVICES ||--o{ DEVICE_EVENTS : "emits"
```

| Table | Key fields / constraints |
| --- | --- |
| `attendance_records` | `organization_id`, `outlet_id`, `member_id`, `check_in`, `check_out`, `method` (QR/BIOMETRIC/MANUAL/STAFF), `created_by`, `source_event_id` |
| `attendance_devices` | `UNIQUE (organization_id, device_identifier)`, `provider`, `status`, `last_seen_at` |
| `device_credentials` | `encrypted_credentials`, `encrypted_dek`, `nonce`, `auth_tag` |
| `biometric_mappings` | `UNIQUE (organization_id, device_id, external_user_id)`, `UNIQUE (organization_id, device_id, member_id)` |
| `device_events` | `UNIQUE (organization_id, device_id, event_id)`, `payload jsonb`, `processed_at`, `error` |
| `attendance_settings` | `UNIQUE (organization_id, outlet_id)`, `configuration_json` (grace window, allowed methods) |

Integrity rules:

- Partial unique index on `attendance_records (organization_id, member_id)` where
  `check_out IS NULL` prevents duplicate active check-ins.
- QR token is a compact HMAC-SHA256 token over `{ organizationId, memberId, nonce, exp }`
  with a 60 s lifetime. The server verifies the signature on every scan and consumes the nonce
  with Redis `NX` so replay is rejected with `409 QR_TOKEN_REPLAY`; a static image of permanent
  secrets is never used.
- Device events are idempotent by `(organization_id, device_id, event_id)`. Every event goes
  through the same member/membership validation as a manual check-in; a successful replay
  returns the stored result with `duplicate: true`, and a failed replay re-raises the stored
  business error without writing attendance.

---

## 6. CRM and enquiries

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ ENQUIRIES : "leads"
    OUTLETS ||--o{ ENQUIRIES : "source outlet"
    LEAD_SOURCES ||--o{ ENQUIRIES : "source"
    ENQUIRIES ||--o{ LEAD_ASSIGNMENTS : "assigned"
    USERS ||--o{ LEAD_ASSIGNMENTS : "assignee"
    ENQUIRIES ||--o{ LEAD_ACTIVITIES : "activity"
    ENQUIRIES ||--o{ FOLLOW_UPS : "follow-ups"
    ENQUIRIES ||--o{ TRIAL_BOOKINGS : "trials"
    ORGANIZATIONS ||--o{ TASKS : "tasks"
    MEMBERS ||--o| ENQUIRIES : "converted from"
```

| Table | Key fields |
| --- | --- |
| `enquiries` | `UNIQUE (organization_id, phone)` is **not** enforced (duplicate leads are valid); fields: `name`, `phone`, `email`, `interested_in`, `source_id`, `status`, `score`, `converted_member_id`, `converted_at` |
| `lead_sources` | `UNIQUE (organization_id, name)` |
| `lead_assignments` | `UNIQUE (organization_id, enquiry_id, user_id)` where active |
| `lead_activities` | `activity_type`, `description`, `actor_id`, `occurred_at` — append-only |
| `follow_ups` | `assigned_to`, `due_at`, `status`, `completed_at`; index `(organization_id, status, due_at)` |
| `tasks` | generic; `assigned_to`, `title`, `due_at`, `status`, `related_type`, `related_id` |
| `trial_bookings` | `outlet_id`, `scheduled_at`, `status`, `trainer_id`; capacity optional |

Conversion is a transaction: create member → optionally create membership → set
`enquiry.converted_member_id`, `status = CONVERTED`, append activity, publish
`enquiry.converted`. History is never deleted.

---

## 7. Payments, invoices and finance

```mermaid
erDiagram
    MEMBERS ||--o{ INVOICES : "billed"
    INVOICES ||--o{ INVOICE_ITEMS : "lines"
    INVOICES ||--o{ PAYMENT_ALLOCATIONS : "allocated"
    PAYMENTS ||--o{ PAYMENT_ALLOCATIONS : "allocates"
    PAYMENTS ||--o{ REFUNDS : "refunded"
    PAYMENTS ||--o{ PAYMENT_GATEWAY_EVENTS : "verified by"
    ORGANIZATIONS ||--o{ EXPENSES : "spend"
    EXPENSE_CATEGORIES ||--o{ EXPENSES : "category"
    LEDGER_ACCOUNTS ||--o{ JOURNAL_LINES : "posted"
    JOURNAL_ENTRIES ||--o{ JOURNAL_LINES : "balanced by"
```

| Table | Key fields / constraints |
| --- | --- |
| `invoices` | `UNIQUE (organization_id, invoice_number)`, `fiscal_year`, `outlet_id`, `member_id`, `subtotal`, `tax`, `total`, `status` (DRAFT/ISSUED/PAID/PARTIAL/VOID), `issued_at`, `due_at`; immutable after ISSUED |
| `invoice_items` | `item_type`, `item_id`, `description`, `quantity`, `unit_price`, `tax_rate`, `amount` |
| `invoice_sequences` | `UNIQUE (organization_id, fiscal_year, prefix)`, `next_number`; `SELECT … FOR UPDATE` inside the invoice transaction for gapless numbering |
| `payments` | `UNIQUE (organization_id, reference)` where reference present, `amount`, `method`, `status`, `paid_at`, `gateway`, `gateway_payment_id`, `is_reconciled` |
| `payment_allocations` | `UNIQUE (organization_id, payment_id, invoice_id)`, `allocated_amount`; `SUM(allocations) <= payment.amount` enforced by service + trigger |
| `payment_gateway_events` | `UNIQUE (organization_id, gateway, event_id)`, `payload jsonb`, `processed_at` |
| `refunds` | `payment_id`, `amount`, `reason`, `status`, `gateway_refund_id`; `SUM(refunds) <= payment.amount` |
| `credit_notes` | `UNIQUE (organization_id, number)`, `invoice_id`, `amount`, `reason` |
| `expenses` | `outlet_id`, `category_id`, `amount`, `date`, `payment_method`, `file_key`, `is_recurring` |
| `ledger_accounts` | `UNIQUE (organization_id, account_code)`, `account_type` |
| `journal_entries` | `UNIQUE (organization_id, reference)`, `entry_date`, `status` (DRAFT/POSTED), `posted_at` |
| `journal_lines` | `journal_entry_id`, `ledger_account_id`, `debit`, `credit`, composite FK to accounts |
| `exchange_rates` | not in v1; INR only |

**Immutability:** once a journal entry is `POSTED`, no UPDATE/DELETE is permitted. Corrections
create a reversing entry. Once an invoice is `ISSUED`, only `status` transitions and credit
notes are allowed; line items are frozen. Enforce with a DB trigger plus service checks.

**Derived balances:** `amount_due = invoice.total - SUM(allocations) - SUM(credit_notes)`.
Never store or trust an editable `balance_due` on `members` or `invoices`.

**Two separate ledgers:** gym→member activity uses tables above. SaaS→gym subscription billing
uses `subscription_invoices` and a separate `platform_ledger_*` set. No shared invoice
sequence, journal or payment table between them. Phase 8 enforces this at the role layer: among
the new billing tables, `gym_app` reads only RLS-protected `subscription_invoices`/`usage_records`,
and has no grant on `platform_ledger_entries` or `platform_webhook_events`.

---

## 8. Staff, trainers and fitness

```mermaid
erDiagram
    ORGANIZATION_USERS ||--o{ STAFF_PROFILES : "staff record"
    OUTLETS ||--o{ STAFF_PROFILES : "posted at"
    STAFF_PROFILES ||--o| TRAINERS : "trainer details"
    TRAINERS ||--o{ TRAINER_AVAILABILITY : "slots"
    TRAINERS ||--o{ TRAINER_SESSIONS : "sessions"
    MEMBERS ||--o{ TRAINER_SESSIONS : "attends"
    TRAINERS ||--o{ TRAINER_ASSIGNMENTS : "assigned members"
    EXERCISES ||--o{ WORKOUT_PLAN_ITEMS : "in plan"
    WORKOUT_PLANS ||--o{ WORKOUT_PLAN_ITEMS : "contains"
    WORKOUT_PLANS ||--o{ MEMBER_WORKOUT_ASSIGNMENTS : "assigned"
    DIET_PLANS ||--o{ DIET_MEALS : "contains"
    DIET_PLANS ||--o{ MEMBER_DIET_ASSIGNMENTS : "assigned"
    MEMBERS ||--o{ MEMBER_MEASUREMENTS : "progress"
    OUTLETS ||--o{ CLASS_SCHEDULES : "hosted"
    CLASS_SCHEDULES ||--o{ CLASS_BOOKINGS : "booked"
```

| Table | Key fields |
| --- | --- |
| `staff_profiles` | `UNIQUE (organization_id, user_id, outlet_id)`, `staff_type`, `salary`, `joined_at` |
| `trainers` | `UNIQUE (organization_id, staff_profile_id)`, `specialization`, `bio`, `certifications jsonb` |
| `trainer_availability` | `UNIQUE (organization_id, trainer_id, day, start_time)`, `end_time` |
| `trainer_assignments` | `UNIQUE (organization_id, trainer_id, member_id)`, `assigned_at`, `ends_at` |
| `trainer_sessions` | `scheduled_at`, `duration_minutes`, `status`, `outlet_id`; conflict check on overlapping sessions for the same trainer |
| `exercises` | `UNIQUE (organization_id, name)`, `muscle_group`, `equipment` |
| `workout_plans` / items | plan `name`, `description`; items `exercise_id`, `sets`, `reps`, `rest_seconds`, `day_index` |
| `diet_plans` / `diet_meals` | meal `meal_type`, `foods_json` |
| `member_workout_assignments` / `member_diet_assignments` | `member_id`, `plan_id`, `assigned_at`, `status` |
| `member_measurements` | `measured_at`, `weight`, `body_fat`, `bmi`, `notes` |
| `class_schedules` | `outlet_id`, `trainer_id`, `capacity`, `start_at`, `end_at`, `recurrence_rule` |
| `class_bookings` | `UNIQUE (organization_id, class_schedule_id, member_id)`, `status` (BOOKED/WAITLISTED/CANCELLED/ATTENDED) |
| `class_waitlists` | `UNIQUE (organization_id, class_schedule_id, member_id)`, `position`; promotion on cancellation |

Capacity is checked with a transaction and row lock on `class_schedules` so concurrent
bookings cannot exceed capacity. Overbooking prevention is a tested acceptance criterion.

These Phase 6 tables are implemented in the `20261130000200_phase6_fitness` migration with
`FORCE ROW LEVEL SECURITY`, 23 composite org-scoped foreign keys, 13 uniqueness/lookup indexes
and 7 domain check constraints. A full class returns `WAITLISTED`; cancelling a booking promotes
the oldest waiting member in the same transaction. Trainer sessions lock the trainer row and
reject overlapping `SCHEDULED` sessions. Session and booking writes use org-scoped
`Idempotency-Key` values, and trainer access to member data is additionally gated on an active
assignment. `db:verify` and `schema-isolation.spec.ts` assert the RLS shape, FKs, indexes,
checks, grants and a rejected cross-tenant booking write.

### Phase 7 member portal tables

| Table | Key fields / constraints |
| --- | --- |
| `members.user_id` | nullable global user link; unique per user and per `(organization_id, user_id)` |
| `member_invitations` | `tokenHash UNIQUE`, `UNIQUE (organization_id, member_id, tokenHash)`, status/index on member, `expiresAt`, `invitedByUserId` |
| `member_devices` | `tokenHash UNIQUE`, status (`ACTIVE`/`REVOKED`), `lastSeenAt`, member/org lookup index |
| `member_support_requests` | `subject`, `message`, status, member/org creation index |
| `member_referrals` | `UNIQUE (organization_id, code)`, `invitedEmail`, status, `convertedMemberId`, member/org creation index |

Invitation tokens and push tokens are stored only as hashes; the invite-to-tenant Redis hint is
short-lived and the durable invitation is re-checked under the issuing tenant's RLS context.
These tables are implemented in the `20261130010000_phase7_member_portal` migration with
`FORCE ROW LEVEL SECURITY`, five composite org-scoped foreign keys and fourteen uniqueness/lookup
indexes. `db:verify` and `schema-isolation.spec.ts` assert the RLS shape, FKs, indexes, grants,
fail-closed empty-context reads and a rejected cross-tenant support write.

### Phase 8 SaaS billing tables

| Table | Key fields / constraints |
| --- | --- |
| `subscriptions` | `organization_id`, `plan_id`, `coupon_id`, status, period, `trial_ends_at`, `grace_ends_at`, `cancel_at_period_end`, `last_failure_at`; status enum includes `TRIALING`/`ACTIVE`/`PAST_DUE`/`CANCELLED`/`SUSPENDED` |
| `subscription_invoices` | org-scoped invoice number, status enum, INR amounts, gateway ids; RLS-protected, `gym_app` read-only |
| `usage_records` | `UNIQUE (organization_id, metric, recorded_at)`; RLS-protected, `gym_app` read-only among the new billing tables |
| `coupons` | global promotion codes with `CouponStatus`, percent/amount off and redemption cap |
| `platform_ledger_entries` | platform-only accounting; no tenant RLS policy, no `gym_app` grant |
| `platform_webhook_events` | global event-id dedupe with `payload_hash`; no tenant RLS policy, no `gym_app` grant |
| `user_recovery_codes` / `platform_recovery_codes` | `codeHash UNIQUE`, `usedAt`; hashed single-use MFA recovery codes |

New enums are `BillingInterval`, `SubscriptionInvoiceStatus`, `CouponStatus` and
`PlatformLedgerEntryType`; Phase 8 also adds fields to `organizations`, `subscription_plans`,
`subscriptions`, `users`, `platform_users` and `platform_recovery_codes`. Three additive migrations
(`20261130020000_phase8_saas_billing`, `20261130021000_phase8_owner_mfa`,
`20261130022000_phase8_platform_grants`) bring the total to 16; a fresh deploy and `db:verify`
pass, with schema-isolation checks covering the platform grant boundary. Phase 8 integration tests,
live smoke and all app builds pass.

---

## 9. WhatsApp and email (per-organization accounts)

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ WHATSAPP_ACCOUNTS : "owns"
    WHATSAPP_ACCOUNTS ||--o{ WHATSAPP_CREDENTIALS : "encrypted token"
    WHATSAPP_ACCOUNTS ||--o{ WHATSAPP_TEMPLATES : "templates"
    WHATSAPP_ACCOUNTS ||--o{ WHATSAPP_CAMPAIGNS : "campaigns"
    WHATSAPP_ACCOUNTS ||--o{ WHATSAPP_MESSAGES : "outbound"
    WHATSAPP_ACCOUNTS ||--o{ WHATSAPP_CONVERSATIONS : "inbox"
    WHATSAPP_CONVERSATIONS ||--o{ WHATSAPP_CONVERSATION_MESSAGES : "thread"
    WHATSAPP_ACCOUNTS ||--o{ WHATSAPP_WEBHOOK_EVENTS : "events"
    ORGANIZATIONS ||--o{ EMAIL_ACCOUNTS : "owns"
    EMAIL_ACCOUNTS ||--o{ EMAIL_CREDENTIALS : "encrypted secret"
    EMAIL_ACCOUNTS ||--o{ EMAIL_TEMPLATES : "templates"
    ORGANIZATIONS ||--o{ EMAIL_CAMPAIGNS : "campaigns"
    EMAIL_CAMPAIGNS ||--o{ EMAIL_EVENTS : "delivery events"
    MEMBERS ||--o{ COMMUNICATION_CONSENTS : "consent"
    ORGANIZATIONS ||--o{ SUPPRESSION_LISTS : "suppressed"
```

| Table | Key fields / constraints |
| --- | --- |
| `whatsapp_accounts` | `UNIQUE (waba_id)`, `phone_number_id` **globally unique** for webhook routing, `business_id`, `display_phone`, `status`, `webhook_status` |
| `whatsapp_credentials` | `UNIQUE (organization_id, account_id)`, `encrypted_access_token`, `encrypted_dek`, `nonce`, `auth_tag`, `token_expires_at` |
| `whatsapp_templates` | `UNIQUE (organization_id, account_id, meta_template_id)`, `name`, `category` (MARKETING/UTILITY/AUTHENTICATION), `status`, `components_json` |
| `whatsapp_campaigns` | `template_id`, `audience_filter_json`, `scheduled_at`, `status`, `sent_count` |
| `whatsapp_messages` | `recipient`, `message_type`, `status`, `provider_message_id`, `template_id`, `idempotency_key UNIQUE`, `cost`, `sent_at` |
| `whatsapp_conversations` | `UNIQUE (organization_id, account_id, contact)`, `assigned_user_id`, `status`, `last_message_at` |
| `whatsapp_conversation_messages` | `direction`, `content`, `provider_message_id UNIQUE`, `media_key`, `occurred_at` |
| `whatsapp_webhook_events` | `account_id`, `event_key UNIQUE`, `payload jsonb`, `processed_at` |
| `email_accounts` | `UNIQUE (organization_id, sender_email)`, `provider` (RESEND/SMTP/SES), `status`, `daily_limit` |
| `email_credentials` | encrypted like WhatsApp credentials |
| `email_templates` | `UNIQUE (organization_id, name)`, `subject`, `html_content`, `variables_json` |
| `email_campaigns` / `email_events` | campaign status/scheduling; event `type` (SENT/DELIVERED/BOUNCE/COMPLAINT/OPEN/CLICK/UNSUBSCRIBE) |
| `communication_consents` | `UNIQUE (organization_id, member_id, channel, purpose)`, `consent_status`, `recorded_at`, `source` |
| `suppression_lists` | `UNIQUE (organization_id, channel, recipient)`, `reason`, `created_at` |

Rules: credentials never returned by APIs; consent + suppression checked in the send path;
message windows and template category policy enforced before provider call; per-org rate
limits in Redis. Inbound webhook tenant resolution uses `phone_number_id` only.

---

## 10. Automation engine

```mermaid
erDiagram
    ORGANIZATIONS ||--o{ AUTOMATION_WORKFLOWS : "owns"
    AUTOMATION_WORKFLOWS ||--o{ AUTOMATION_WORKFLOW_VERSIONS : "versions"
    AUTOMATION_WORKFLOWS ||--o{ AUTOMATION_EXECUTIONS : "runs"
    AUTOMATION_WORKFLOW_VERSIONS ||--o{ AUTOMATION_EXECUTIONS : "pinned version"
    AUTOMATION_EXECUTIONS ||--o{ AUTOMATION_EXECUTION_STEPS : "steps"
    AUTOMATION_WORKFLOWS ||--o{ AUTOMATION_SCHEDULES : "schedules"
    ORGANIZATIONS ||--o{ AUTOMATION_EVENTS : "inbox"
    AUTOMATION_EXECUTIONS ||--o{ AUTOMATION_DLQ : "failures"
```

| Table | Key fields |
| --- | --- |
| `automation_workflows` | `UNIQUE (organization_id, name)`, `status`, `trigger_type`, `current_version_id` |
| `automation_workflow_versions` | `UNIQUE (organization_id, workflow_id, version)`, `definition_json`, `validated_at`, `published_at` |
| `automation_executions` | `UNIQUE (organization_id, workflow_id, event_id)` dedupe, `version_id`, `status`, `deadline_at`, `started_at`, `completed_at`, `cancelled_at` |
| `automation_execution_steps` | `UNIQUE (organization_id, execution_id, node_id)`, `status`, `attempt`, `idempotency_key`, `due_at` for delayed steps |
| `automation_execution_logs` | `execution_id`, `step_id`, `level`, `message`; index `(organization_id, execution_id, created_at)` |
| `automation_schedules` | `next_run_at`, `status`, `rrule`, `last_run_at`; index `(status, next_run_at)` |
| `automation_events` | `UNIQUE (organization_id, event_id)`, `entity_id`, `payload jsonb`, `status`, `processed_at` |
| `automation_dlq` | `UNIQUE (organization_id, execution_id, node_id)`, `error`, `retry_count`, `status`, `resolved_at` |
| `automation_webhook_credentials` | `UNIQUE (organization_id, workflow_id, node_id)`, envelope-encrypted `ciphertext`, `encrypted_dek`, `nonce`, `auth_tag`, `key_version` |
| `automation_payment_links` | `UNIQUE (organization_id, token_hash)`, `member_id`, `amount_paise`, `expires_at` |

Every automation table has `UNIQUE (id, organization_id)` so child foreign keys are composite and
cannot cross an organization boundary; all run under `FORCE ROW LEVEL SECURITY`.

Versioned graph JSON is data, never executable code. A validator restricts node types to a
fixed registry (`trigger`, `condition`, `delay`, `whatsapp`, `email`, `task`, `notification`,
`payment_link`, `member_update`, `webhook`) and allowed edges. Executions pin a version so a
publish never changes a run mid-flight.

---

## 11. Inventory, referrals and system tables

| Group | Tables | Notes |
| --- | --- | --- |
| Inventory | `product_categories`, `products`, `inventory_balances`, `inventory_movements` | movements append-only; balance derived or maintained via transaction |
| Referrals | `referral_codes`, `referrals`, `loyalty_transactions`, `coupons` | `UNIQUE (organization_id, code)`; reward issuance idempotent |
| System | `audit_logs`, `notifications`, `notification_preferences`, `file_attachments`, `webhook_endpoints`, `webhook_deliveries`, `idempotency_keys`, `domain_events` | outbox `domain_events` claimed with `FOR UPDATE SKIP LOCKED` |
| Support (PWA) | `support_requests` | open decision: in-app vs email-only |

`idempotency_keys`: `UNIQUE (organization_id, scope, key)`, `response_json`, `expires_at`.
Used for checkout creation, payment writes, webhook processing and automation actions.

---

## 12. Indexing strategy

| Access pattern | Index |
| --- | --- |
| List endpoints | `(organization_id, outlet_id, status, created_at DESC)` |
| Member lookup by phone | `(organization_id, phone)` |
| Attendance today / inside | `(organization_id, outlet_id, check_in DESC)`, partial `WHERE check_out IS NULL` |
| Expiring memberships | `(organization_id, status, expiry_date)` |
| Follow-ups due | `(organization_id, status, due_at)` |
| Payments / invoices by date | `(organization_id, issued_at DESC)`, `(organization_id, paid_at DESC)` |
| Journal lines by account | `(organization_id, ledger_account_id, entry_date)` |
| Outbox relay | `(processed_at, created_at) WHERE processed_at IS NULL` |
| Queue schedules | `(status, next_run_at)` |
| Webhook dedupe | unique event keys as listed above |

Start with these; add indexes from measured slow queries, not speculation. Every new index
must be justified in the migration comment.

---

## 13. Schema decisions

Phases 1–7 are implemented: `organization_user_roles`, `invitations` and
`platform_recovery_codes` exist with composite organization FKs, one-pending-invitation-per-email-
per-org uniqueness and FORCE RLS on tenant-owned tables; Phase 2 adds immutable plan versions,
membership state/history and attendance constraints; Phase 3 adds the CRM/payment/invoice/expense/
ledger tables in §6 and §7 with composite FKs, money-cap and immutability triggers, locked invoice
numbering and per-org default chart-of-accounts; Phase 4 adds encrypted per-org messaging accounts;
Phase 5 adds automation tables with signed webhook credentials; Phase 6 adds the fitness tables in
§8 with 23 composite FKs, 13 indexes and 7 checks; Phase 7 adds the member portal tables in §8 with
five composite FKs and fourteen uniqueness/lookup indexes. A fresh 13-migration deploy and
`db:verify` passed at the Phase 7 gate on both the primary and throwaway databases. Phase 8 adds the
billing, MFA and grant tables in §3 and §8 with three more migrations (16 total); `db:verify`,
schema-isolation checks and the Phase 2–8 regression smokes pass with them. Phase 8 integration
tests, live smoke and all app builds pass. The additive auth-contact migration adds
`email_verified_at`, `whatsapp_number`, `whatsapp_verified_at` and `google_subject` to `users`, plus
the equivalent email/WhatsApp verification columns to tenant `members`; it adds no OTP, SMS or
other auth-challenge table because those challenges are Redis-only. The remaining items below are
open for later phases.

| # | Question | Decision | Status |
| --- | --- | --- | --- |
| D1 | Concurrent active memberships per member | Disallowed by a partial unique index on `(organization_id, member_id)` for `ACTIVE`/`FROZEN`/`EXPIRING`; no per-org override implemented | Resolved in Phase 2 |
| D2 | Membership price history | Immutable `membership_plan_versions` rows from day one | Resolved in Phase 2 |
| D3 | Freeze extends expiry or pauses clock | Extend expiry by frozen days (O6) | Resolved in Phase 2 |
| D4 | Full double-entry accounting or lightweight ledger | Full double-entry; seed per-org revenue, expense, payment-clearing and refund accounts; post receipts, refunds and expenses; `POSTED` lines immutable, corrections by reversing entries only | Resolved in Phase 3 |
| D5 | GST inclusive vs exclusive pricing | Exclusive prices; CGST+SGST intra-state, IGST inter-state; item HSN/SAC; rate stored as percent | Resolved in Phase 3 |
| D6 | Per-org Razorpay credentials | Platform account only; `payment_gateway_accounts` schema is reserved but no per-org credentials are used | Resolved in Phase 3 |
| D7 | Multi-outlet inventory transfers | Defer; balances per outlet | Deferred beyond Phase 6 |
| D8 | Member ↔ User link for PWA | `members.user_id` nullable unique globally and per org, linked only by a single-use staff-issued email invite | Resolved in Phase 7 |
| D9 | WhatsApp onboarding credentials | Envelope-encrypted per-org token/WABA/phone-number; Embedded Signup fields reserved, not used | Resolved in Phase 4 |
| D10 | Email provider storage | `RESEND`/`SES` accepted in the account enum, SMTP adapter implemented first | Resolved in Phase 4 |
| D11 | SaaS billing timeline | 14-day trial unless plan/coupon overrides, 7-day grace after failed renewal, cancellation at period end; entitlements and usage limits enforced per route, legacy tenants keep full access | Resolved in Phase 8 |
| D12 | Platform accounting isolation | `gym_platform` writes coupons/invoices/usage/ledger/webhook events; `gym_app` reads only RLS-protected invoices/usage and has no grant on `platform_ledger_entries`/`platform_webhook_events` | Resolved in Phase 8 |
| D13 | Per-org custom domains | Deferred; slug-based subdomains only | Deferred in Phase 8 |
| D14 | Auth contact storage | Additive verification/link columns on global `users` and tenant `members`; hashed OTP challenges stay in Redis with five-minute expiry, five attempts, 60-second resend cooldown and single use; no SMS OTP field or table | Resolved for the current auth contract |
