# Entity Relationships and Schema Conventions

Status: **Finalized; Phases 0–10 implemented, ledger extended by post-Phase-10 grant/credential migrations** · Last updated: 2026-11-30

Source of truth at runtime is Prisma `schema.prisma` plus hand-written SQL migrations for
constraints Prisma cannot express (composite FKs, RLS, grants). This document is the design
contract those migrations must satisfy.

---

## 1. Global conventions

| Rule | Specification |
| --- | --- |
| Naming | **Physical table names are snake_case; physical column names are camelCase.** `schema.prisma` uses `@@map` for tables only — no field-level `@map` — so a column such as `organizationId` is spelled exactly that way in SQL, indexes and migrations. The names below are authoritative physical names. |
| Primary keys | `uuid` (`@db.Uuid`) with `@default(uuid())` in `schema.prisma`. No UUID v7 generator or DB-side `uuidv7()` exists in this schema; callers that need ordered ids may supply their own value, but the declared default is v4. |
| Tenant key | `"organizationId" UUID NOT NULL` on every tenant-owned row, indexed first |
| Outlet key | `"outletId" UUID` on outlet-owned rows, indexed with org |
| Timestamps | `"createdAt"`, `"updatedAt"` `TIMESTAMPTZ(6)`, stored UTC; org timezone used for display/bucketing |
| Soft delete | `"deletedAt" TIMESTAMPTZ(6) NULL` on operational records; financial rows never deleted |
| Money | `numeric(14,2)`, exposed as `Prisma.Decimal`; never JS `number` for computation |
| Percent/tax rate | `numeric(7,4)` (e.g. 18.0000) |
| Durations | integer days/months; date ranges use `date` or `timestamptz` as noted |
| Enums | Postgres enums for stable states; string + check constraint where states change often |
| JSON | `jsonb` for workflow definitions, settings, event payloads; never store money in JSON |
| Uniqueness | Always scoped: `UNIQUE ("organizationId", <naturalKey>)` |
| Indexes | Composite `("organizationId", "outletId", "status", "createdAt" DESC)` for list endpoints |
| Auditing | Sensitive writes produce `audit_logs`; financial postings are immutable |
| Idempotency | `"idempotency_keys"` is a **tenant-owned, FORCE RLS** table with `UNIQUE ("organizationId", "scope", "key")`; provider webhook/event tables add their own org-scoped dedupe keys. It is not a global pool. |

### Tenant-safe reference pattern

Every child that points at a tenant parent carries a redundant `organizationId`, and the FK
is composite. Example:

```sql
ALTER TABLE members ADD CONSTRAINT members_id_org_key UNIQUE (id, organizationId);

ALTER TABLE invoices
  ADD CONSTRAINT invoices_member_fk
  FOREIGN KEY (memberId, organizationId) REFERENCES members (id, organizationId);
```

This is repeated for every parent/child pair in the diagrams below. Where a diagram shows a
plain relation, read it as `(id, organizationId)`.

### Global tables (no `organizationId`, no RLS)

`users`, `platform_users`, `permissions`, `subscription_plans`, `coupons`, `user_recovery_codes`,
`platform_recovery_codes`, `platform_webhook_events` and `audit_logs` (carries an optional org id
for reporting). `idempotency_keys` is **not** in this list: it carries `organizationId`, has
FORCE ROW LEVEL SECURITY and is listed in the RLS loop of `20261129120000_init`, so keys are scoped
to one tenant, not pooled globally.

OTP challenges are **not** a durable SQL table: they live only in Redis (`otp:challenge:*`,
`otp:recipient:*`, `otp:resend:*`, `otp:rate:*`) with hashed codes, five-minute expiry, five
attempts, a 60-second resend cooldown and single-use consumption. There is no SMS OTP channel or
SMS database field.

Phase 8 platform accounting tables are deliberately outside tenant RLS:
`platform_ledger_entries` and `platform_webhook_events` have no tenant RLS policy and no `gym_app`
grant; only `gym_platform` writes them. Among the new billing tables, `gym_app` can read only
`subscription_invoices` and `usage_records` (RLS-protected, read-only). The global
`subscription_plans` catalogue is also SELECT-only for `gym_app`; plan writes belong to
`gym_platform` (`20261130160000_tenant_plan_grants`). `db:verify` and the schema-isolation tests
assert these grants.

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
| `organizations` | `id`, `name`, `slug` **globally unique**, `status` (TRIAL/ACTIVE/PAST_DUE/SUSPENDED), `timezone`, `currency`, `logoUrl`, `stateCode` (for GST), `deletedAt`, `retentionExpiresAt` (platform-only churn lifecycle, 90-day retention) |
| `organization_settings` | `organizationId UNIQUE`, `settingsJson` (branding, membership rules, invoice prefix, working hours) |
| `organization_domains` | `organizationId`, `domain UNIQUE`, `verifiedAt`; unused in v1 except reserved subdomain |
| `users` | `email UNIQUE`, `passwordHash`, `status`, `lastLoginAt`; global identity; `emailVerifiedAt` (mandatory email OTP verification), `whatsappNumber`, `whatsappVerifiedAt` (optional, previously verified/linked numbers only), `googleSubject UNIQUE` (set after code + PKCE exchange); `mfaEnabled`, `mfaSecretEncrypted` for optional owner/staff MFA. No SMS OTP field and no durable OTP table |
| `user_recovery_codes` | `userId`, `codeHash UNIQUE`, `usedAt`; hashed single-use recovery codes for user MFA |
| `platform_users` | separate table, `mfaSecretEncrypted`, `mfaEnabled`; platform staff only, `SUPER_ADMIN` MFA mandatory and `SUPPORT` not gated |
| `platform_recovery_codes` | `platformUserId`, `codeHash UNIQUE`, `usedAt`; hashed single-use recovery codes for platform MFA |
| `organization_users` | `UNIQUE (organizationId, userId)`, `status`, `joinedAt`, `title` |
| `invitations` | `organizationId`, `email`, `roleId`, `tokenHash`, `expiresAt`, `acceptedAt`; one active per email per org |
| `outlets` | `UNIQUE (organizationId, code)`, address, phone, `status`; `organizationId` immutable |
| `roles` | `UNIQUE (organizationId, name)`, `isSystem`, `outletScoped boolean` |
| `permissions` | global `key UNIQUE` (`members.view`), `description`, `module` |
| `role_permissions` | `UNIQUE (roleId, permissionId)`, `organizationId` for RLS |
| `user_outlet_access` | `UNIQUE (organizationId, userId, outletId)`, optional permission overrides JSON |
| `subscriptions` | `UNIQUE (organizationId)` for active row via partial index, `planId`, `couponId`, `status`, period, `trialEndsAt`, `graceEndsAt`, `cancelAtPeriodEnd`, `lastFailureAt` |
| `subscription_plans` | global, `priceMonthly`/`priceQuarterly`/`priceYearly` `numeric(14,2)`, `billingInterval` (`BillingInterval`), `trialDays` (default 14), `graceDays` (default 7), `featuresJson`, `limitsJson`, `isActive`; `gym_app` SELECT-only, `gym_platform` writes plans |
| `coupons` | global, `code UNIQUE`, `percentOff`/`amountOff`, `appliesToPlanId`, `maxRedemptions`, `redemptions`, `status` (`CouponStatus`), `expiresAt`; can override plan trial |
| `subscription_invoices` | `organizationId`, `subscriptionId`, `invoiceNumber UNIQUE (organizationId, invoiceNumber)`, `amount`, `taxAmount`, `totalAmount`, `currency` (INR), status (`SubscriptionInvoiceStatus`), `razorpayOrderId`/`razorpayPaymentId`; `gym_app` read-only |
| `usage_records` | `organizationId`, `metric`, `quantity`, `recordedAt`; aggregated per day, `UNIQUE (organizationId, metric, recordedAt)`; `gym_app` read-only |
| `platform_ledger_entries` | platform-only, no tenant RLS policy and no `gym_app` grant; `entryType` (`PlatformLedgerEntryType`), `amount`, `currency`, `reference`, `occurredAt`, optional `subscriptionInvoiceId` |
| `platform_webhook_events` | platform-only, no tenant RLS policy and no `gym_app` grant; `UNIQUE (provider, eventId)`, `payloadHash`, `processedAt`; event-id dedupe for renewal webhooks |

**Distinction to preserve:** `users` are global identities; `organization_users` is the
tenancy edge. Role assignments and outlet access both carry `organizationId`. The additive
auth-contact migration adds the verification columns to `users` and tenant `members`; a unique
index on `users.googleSubject` allows one linked Google identity per global user. Registration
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
| `members` | `UNIQUE (organizationId, memberCode)`, `outletId`, `name`, `phone`, `email`, `emailVerifiedAt`, `whatsappNumber`, `whatsappVerifiedAt`, `gender`, `dob`, `status`, `joinedAt`, `deletedAt`, optional `userId` for PWA login. Tenant-scoped equivalents of the global auth-contact columns; no SMS OTP field |
| `member_profiles` | `UNIQUE (organizationId, memberId)`, address, emergency contact, `medicalNotes` (restricted), goals |
| `member_documents` | `fileKey`, `documentType`, `verifiedAt` |
| `member_tags` / assignments | `UNIQUE (organizationId, name)` / `UNIQUE (organizationId, memberId, tagId)` |
| `membership_plans` | `category` (MEMBERSHIP/PT/SERVICE), `durationMonths`, `status`; price and tax live in immutable `membership_plan_versions` rows |
| `member_memberships` | `startDate`, `expiryDate`, `status`, `paidAmount`, `autoRenew`, `frozenDays`; **partial unique index** on `(organizationId, memberId)` where `status IN ('ACTIVE','FROZEN','EXPIRING')` |
| `membership_freezes` | `startDate`, `endDate`, `reason`, `createdBy`; an open freeze uses `endDate = startDate` until unfreeze/cancel closes it |
| `membership_history` | `eventType`, `oldValue`, `newValue`, `actorId`, `occurredAt` — append-only; detail API returns it with the membership |
| `member_notes` | `userId`, `note`, `isPinned`; text never sent to messaging |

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
| `attendance_records` | `organizationId`, `outletId`, `memberId`, `checkIn`, `checkOut`, `method` (QR/BIOMETRIC/MANUAL/STAFF), `createdBy`, `sourceEventId` |
| `attendance_devices` | `UNIQUE (organizationId, deviceIdentifier)`, `provider`, `status`, `lastSeenAt` |
| `device_credentials` | `encryptedCredentials`, `encryptedDek`, `nonce`, `authTag` |
| `biometric_mappings` | `UNIQUE (organizationId, deviceId, externalUserId)`, `UNIQUE (organizationId, deviceId, memberId)` |
| `device_events` | `UNIQUE (organizationId, deviceId, eventId)`, `payload jsonb`, `processedAt`, `error` |
| `attendance_settings` | `UNIQUE (organizationId, outletId)`, `configurationJson` (grace window, allowed methods) |

Integrity rules:

- Partial unique index on `attendance_records (organizationId, memberId)` where
  `checkOut IS NULL` prevents duplicate active check-ins.
- QR token is a compact HMAC-SHA256 token over `{ organizationId, memberId, nonce, exp }`
  with a 60 s lifetime. The server verifies the signature on every scan and consumes the nonce
  with Redis `NX` so replay is rejected with `409 QR_TOKEN_REPLAY`; a static image of permanent
  secrets is never used.
- Device events are idempotent by `(organizationId, deviceId, eventId)`. Every event goes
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
| `enquiries` | `UNIQUE (organizationId, phone)` is **not** enforced (duplicate leads are valid); fields: `name`, `phone`, `email`, `interestedIn`, `sourceId`, `status`, `score`, `convertedMemberId`, `convertedAt` |
| `lead_sources` | `UNIQUE (organizationId, name)` |
| `lead_assignments` | `UNIQUE (organizationId, enquiryId, userId)` where active |
| `lead_activities` | `activityType`, `description`, `actorId`, `occurredAt` — append-only |
| `follow_ups` | `assignedTo`, `dueAt`, `status`, `completedAt`; index `(organizationId, status, dueAt)` |
| `tasks` | generic; `assignedTo`, `title`, `dueAt`, `status`, `relatedType`, `relatedId` |
| `trial_bookings` | `outletId`, `scheduledAt`, `status`, `trainerId`; capacity optional |

Conversion is a transaction: create member → optionally create membership → set
`enquiry.convertedMemberId`, `status = CONVERTED`, append activity, publish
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
| `invoices` | `UNIQUE (organizationId, invoiceNumber)`, `fiscalYear`, `outletId`, `memberId`, `subtotal`, `tax`, `total`, `status` (DRAFT/ISSUED/PAID/PARTIAL/VOID), `issuedAt`, `dueAt`; immutable after ISSUED |
| `invoice_items` | `itemType`, `itemId`, `description`, `quantity`, `unitPrice`, `taxRate`, `amount` |
| `invoice_sequences` | `UNIQUE (organizationId, fiscalYear, prefix)`, `nextNumber`; `SELECT … FOR UPDATE` inside the invoice transaction for gapless numbering |
| `payments` | `UNIQUE (organizationId, reference)` where reference present, `amount`, `method`, `status`, `paidAt`, `gateway`, `gatewayPaymentId`, `isReconciled` |
| `payment_allocations` | `UNIQUE (organizationId, paymentId, invoiceId)`, `allocatedAmount`; `SUM(allocations) <= payment.amount` enforced by service + trigger |
| `payment_gateway_events` | `UNIQUE (organizationId, gateway, eventId)`, `payload jsonb`, `processedAt` |
| `refunds` | `paymentId`, `amount`, `reason`, `status`, `gatewayRefundId`; `SUM(refunds) <= payment.amount` |
| `credit_notes` | `UNIQUE (organizationId, number)`, `invoiceId`, `amount`, `reason` |
| `expenses` | `outletId`, `categoryId`, `amount`, `date`, `paymentMethod`, `fileKey`, `isRecurring` |
| `ledger_accounts` | `UNIQUE (organizationId, accountCode)`, `accountType` |
| `journal_entries` | `UNIQUE (organizationId, reference)`, `entryDate`, `status` (DRAFT/POSTED), `postedAt` |
| `journal_lines` | `journalEntryId`, `ledgerAccountId`, `debit`, `credit`, composite FK to accounts |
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
| `staff_profiles` | `UNIQUE (organizationId, userId, outletId)`, `staffType`, `salary`, `joinedAt` |
| `trainers` | `UNIQUE (organizationId, staffProfileId)`, `specialization`, `bio`, `certifications jsonb` |
| `trainer_availability` | `UNIQUE (organizationId, trainerId, day, startTime)`, `endTime` |
| `trainer_assignments` | `UNIQUE (organizationId, trainerId, memberId)`, `assignedAt`, `endsAt` |
| `trainer_sessions` | `scheduledAt`, `durationMinutes`, `status`, `outletId`; conflict check on overlapping sessions for the same trainer |
| `exercises` | `UNIQUE (organizationId, name)`, `muscleGroup`, `equipment` |
| `workout_plans` / items | plan `name`, `description`; items `exerciseId`, `sets`, `reps`, `restSeconds`, `dayIndex` |
| `diet_plans` / `diet_meals` | meal `mealType`, `foodsJson` |
| `member_workout_assignments` / `member_diet_assignments` | `memberId`, `planId`, `assignedAt`, `status` |
| `member_measurements` | `measuredAt`, `weightKg`, `bodyFatPct`, `bmi`, `notes` |
| `class_schedules` | `outletId`, `trainerId`, `capacity`, `startAt`, `endAt`, `recurrenceRule` |
| `class_bookings` | `UNIQUE (organizationId, scheduleId, memberId)`, `status` (BOOKED/WAITLISTED/CANCELLED/ATTENDED) |
| `class_waitlists` | `UNIQUE (organizationId, scheduleId, memberId)`, `position`; promotion on cancellation |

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
| `members.userId` | nullable global user link; unique per user and per `(organizationId, userId)` |
| `member_invitations` | `tokenHash UNIQUE`, `UNIQUE (organizationId, memberId, tokenHash)`, status/index on member, `expiresAt`, `invitedByUserId` |
| `member_devices` | `tokenHash UNIQUE`, status (`ACTIVE`/`REVOKED`), `lastSeenAt`, member/org lookup index |
| `member_support_requests` | `subject`, `message`, status, member/org creation index |
| `member_referrals` | `UNIQUE (organizationId, code)`, `invitedEmail`, status, `convertedMemberId`, member/org creation index |

Invitation tokens and push tokens are stored only as hashes; the invite-to-tenant Redis hint is
short-lived and the durable invitation is re-checked under the issuing tenant's RLS context.
These tables are implemented in the `20261130010000_phase7_member_portal` migration with
`FORCE ROW LEVEL SECURITY`, five composite org-scoped foreign keys and fourteen uniqueness/lookup
indexes. `db:verify` and `schema-isolation.spec.ts` assert the RLS shape, FKs, indexes, grants,
fail-closed empty-context reads and a rejected cross-tenant support write.

### Phase 8 SaaS billing tables

| Table | Key fields / constraints |
| --- | --- |
| `subscriptions` | `organizationId`, `planId`, `couponId`, status, period, `trialEndsAt`, `graceEndsAt`, `cancelAtPeriodEnd`, `lastFailureAt`; status enum includes `TRIALING`/`ACTIVE`/`PAST_DUE`/`CANCELLED`/`SUSPENDED` |
| `subscription_invoices` | org-scoped invoice number, status enum, INR amounts, gateway ids; RLS-protected, `gym_app` read-only |
| `usage_records` | `UNIQUE (organizationId, metric, recordedAt)`; RLS-protected, `gym_app` read-only among the new billing tables |
| `coupons` | global promotion codes with `CouponStatus`, percent/amount off and redemption cap |
| `platform_ledger_entries` | platform-only accounting; no tenant RLS policy, no `gym_app` grant |
| `platform_webhook_events` | global event-id dedupe with `payloadHash`; no tenant RLS policy, no `gym_app` grant |
| `user_recovery_codes` / `platform_recovery_codes` | `codeHash UNIQUE`, `usedAt`; hashed single-use MFA recovery codes |

New enums are `BillingInterval`, `SubscriptionInvoiceStatus`, `CouponStatus` and
`PlatformLedgerEntryType`; Phase 8 also adds fields to `organizations`, `subscription_plans`,
`subscriptions`, `users`, `platform_users` and `platform_recovery_codes`. Three additive migrations
(`20261130020000_phase8_saas_billing`, `20261130021000_phase8_owner_mfa`,
`20261130022000_phase8_platform_grants`) brought the total to 16 at that gate; a fresh deploy and
`db:verify` passed, with schema-isolation checks covering the platform grant boundary. Phase 8
integration tests, live smoke and all app builds pass.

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
| `whatsapp_accounts` | `UNIQUE (wabaId)`, `phoneNumberId` **globally unique** for webhook routing, `businessId`, `displayPhone`, `status`, `webhookStatus` |
| `whatsapp_credentials` | `UNIQUE (organizationId, accountId)`, `encryptedAccessToken`, `encryptedDek`, `nonce`, `authTag`, `tokenExpiresAt` |
| `whatsapp_templates` | `UNIQUE (organizationId, accountId, metaTemplateId)`, `name`, `category` (MARKETING/UTILITY/AUTHENTICATION), `status`, `componentsJson` |
| `whatsapp_campaigns` | `templateId`, `audienceFilterJson`, `scheduledAt`, `status`, `sentCount` |
| `whatsapp_messages` | `recipient`, `messageType`, `status`, `providerMessageId`, `templateId`, `idempotencyKey UNIQUE`, `cost`, `sentAt` |
| `whatsapp_conversations` | `UNIQUE (organizationId, accountId, contact)`, `assignedUserId`, `status`, `lastMessageAt` |
| `whatsapp_conversation_messages` | `direction`, `content`, `providerMessageId UNIQUE`, `mediaKey`, `occurredAt` |
| `whatsapp_webhook_events` | `accountId`, `eventKey UNIQUE`, `payload jsonb`, `processedAt` |
| `email_accounts` | `UNIQUE (organizationId, senderEmail)`, `provider` (RESEND/SMTP/SES), `status`, `dailyLimit` |
| `email_credentials` | encrypted like WhatsApp credentials |
| `email_templates` | `UNIQUE (organizationId, name)`, `subject`, `htmlContent`, `variablesJson` |
| `email_campaigns` / `email_events` | campaign status/scheduling; event `type` (SENT/DELIVERED/BOUNCE/COMPLAINT/OPEN/CLICK/UNSUBSCRIBE) |
| `communication_consents` | `UNIQUE (organizationId, memberId, channel, purpose)`, `status`, `recordedAt`, `source` |
| `suppression_lists` | `UNIQUE (organizationId, channel, recipient)`, `reason`, `createdAt` |

Rules: credentials never returned by APIs; consent + suppression checked in the send path;
message windows and template category policy enforced before provider call; per-org rate
limits in Redis. Inbound webhook tenant resolution uses `phoneNumberId` only.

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
| `automation_workflows` | `UNIQUE (organizationId, name)`, `status`, `triggerType`, `currentVersionId` |
| `automation_workflow_versions` | `UNIQUE (organizationId, workflowId, version)`, `definitionJson`, `validatedAt`, `publishedAt` |
| `automation_executions` | `UNIQUE (organizationId, workflowId, eventId)` dedupe, `versionId`, `status`, `deadlineAt`, `startedAt`, `completedAt`, `cancelledAt` |
| `automation_execution_steps` | `UNIQUE (organizationId, executionId, nodeId)`, `status`, `attempt`, `idempotencyKey`, `dueAt` for delayed steps |
| `automation_execution_logs` | `executionId`, `stepId`, `level`, `message`; index `(organizationId, executionId, createdAt)` |
| `automation_schedules` | `nextRunAt`, `status`, `rrule`, `lastRunAt`; index `(status, nextRunAt)` |
| `automation_events` | `UNIQUE (organizationId, eventId)`, `entityId`, `payload jsonb`, `status`, `processedAt` |
| `automation_dlq` | `UNIQUE (organizationId, executionId, nodeId)`, `error`, `retryCount`, `status`, `resolvedAt` |
| `automation_webhook_credentials` | `UNIQUE (organizationId, workflowId, nodeId)`, envelope-encrypted `ciphertext`, `encryptedDek`, `nonce`, `authTag`, `keyVersion` |
| `automation_payment_links` | `UNIQUE (organizationId, tokenHash)`, `memberId`, `amountPaise`, `expiresAt` |

Every automation table has `UNIQUE (id, organizationId)` so child foreign keys are composite and
cannot cross an organization boundary; all run under `FORCE ROW LEVEL SECURITY`.

Versioned graph JSON is data, never executable code. A validator restricts node types to a
fixed registry (`trigger`, `condition`, `delay`, `whatsapp`, `email`, `task`, `notification`,
`payment_link`, `member_update`, `webhook`) and allowed edges. Executions pin a version so a
publish never changes a run mid-flight.

---

## 11. Inventory, referrals and system tables

| Group | Tables | Notes |
| --- | --- | --- |
| Inventory | `retail_products`, `inventory_balances`, `stock_movements` | products are tenant-owned by normalized SKU; balances are outlet-owned; movements are append-only with `quantityDelta` and resulting `balanceAfter` |
| Referrals | `referral_codes`, `referrals`, `loyalty_transactions`, `coupons` | `UNIQUE (organizationId, code)`; reward issuance idempotent |
| System | `audit_logs`, `notifications`, `notification_preferences`, `file_attachments`, `webhook_endpoints`, `webhook_deliveries`, `idempotency_keys`, `domain_events` | `idempotency_keys` is tenant-owned with FORCE RLS; outbox `domain_events` claimed with `FOR UPDATE SKIP LOCKED` |
| Support (PWA) | `support_requests` | open decision: in-app vs email-only |

`idempotency_keys`: `organizationId`, `UNIQUE (organizationId, scope, key)`, `responseJson`,
`expiresAt`. It is not a global pool: it has FORCE ROW LEVEL SECURITY and the same
`app.organization_id` policy as other tenant tables. Used for checkout creation, payment writes,
webhook processing and automation actions, always inside one tenant context.

---

## 12. Indexing strategy

| Access pattern | Index |
| --- | --- |
| List endpoints | `(organizationId, outletId, status, createdAt DESC)` |
| Member lookup by phone | `(organizationId, phone)` |
| Attendance today / inside | `(organizationId, outletId, checkIn DESC)`, partial `WHERE checkOut IS NULL` |
| Expiring memberships | `(organizationId, status, expiryDate)` |
| Follow-ups due | `(organizationId, status, dueAt)` |
| Payments / invoices by date | `(organizationId, issuedAt DESC)`, `(organizationId, paidAt DESC)` |
| Journal lines by account | `(organizationId, ledgerAccountId, entryDate)` |
| Outbox relay | `(processedAt, createdAt) WHERE processedAt IS NULL` |
| Queue schedules | `(status, nextRunAt)` |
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
billing, MFA and grant tables in §3 and §8 with three more migrations (16 total at that gate);
`db:verify`, schema-isolation checks and the Phase 2–8 regression smokes pass with them. Phase 8
integration tests, live smoke and all app builds pass. The additive auth-contact migration
(`20261130150000_phase10_auth_contacts`) adds `emailVerifiedAt`, `whatsappNumber`,
`whatsappVerifiedAt` and `googleSubject` to `users`, plus the equivalent email/WhatsApp verification
columns to tenant `members`; it adds no OTP, SMS or other auth-challenge table because those
challenges are Redis-only. Two further migrations extend the ledger after Phase 10:
`20261130160000_tenant_plan_grants` makes the global plan catalogue SELECT-only for `gym_app` and
tightens default table privileges, and `20261130161000_drop_unused_payment_gateway_credentials`
drops the never-used encrypted credential columns while keeping the table and all of its RLS,
FK, uniqueness and grant definitions. Deployment order is bootstrap → migrate → verify (see
`docs/runbooks/DEPLOYMENT.md`). The remaining items below are open for later phases.

| # | Question | Decision | Status |
| --- | --- | --- | --- |
| D1 | Concurrent active memberships per member | Disallowed by a partial unique index on `(organizationId, memberId)` for `ACTIVE`/`FROZEN`/`EXPIRING`; no per-org override implemented | Resolved in Phase 2 |
| D2 | Membership price history | Immutable `membership_plan_versions` rows from day one | Resolved in Phase 2 |
| D3 | Freeze extends expiry or pauses clock | Extend expiry by frozen days (O6) | Resolved in Phase 2 |
| D4 | Full double-entry accounting or lightweight ledger | Full double-entry; seed per-org revenue, expense, payment-clearing and refund accounts; post receipts, refunds and expenses; `POSTED` lines immutable, corrections by reversing entries only | Resolved in Phase 3 |
| D5 | GST inclusive vs exclusive pricing | Exclusive prices; CGST+SGST intra-state, IGST inter-state; item HSN/SAC; rate stored as percent | Resolved in Phase 3 |
| D6 | Per-org Razorpay credentials | Platform account only; `payment_gateway_accounts` remains as a reserved table (RLS, composite uniqueness, FKs and grants intact), but the dormant `keyIdEncrypted`, `secretEncrypted` and `webhookSecretEncrypted` columns were dropped in `20261130161000_drop_unused_payment_gateway_credentials` after confirming no runtime reads/writes and zero populated rows | Resolved; columns removed in the current ledger |
| D7 | Multi-outlet inventory transfers | Defer; balances per outlet | Deferred beyond Phase 6 |
| D8 | Member ↔ User link for PWA | `members.userId` nullable unique globally and per org, linked only by a single-use staff-issued email invite | Resolved in Phase 7 |
| D9 | WhatsApp onboarding credentials | Envelope-encrypted per-org token/WABA/phone-number; Embedded Signup fields reserved, not used | Resolved in Phase 4 |
| D10 | Email provider storage | `RESEND`/`SES` accepted in the account enum, SMTP adapter implemented first | Resolved in Phase 4 |
| D11 | SaaS billing timeline | 14-day trial unless plan/coupon overrides, 7-day grace after failed renewal, cancellation at period end; entitlements and usage limits enforced per route, legacy tenants keep full access | Resolved in Phase 8 |
| D12 | Platform accounting isolation | `gym_platform` writes coupons/invoices/usage/ledger/webhook events and the `subscription_plans` catalogue; `gym_app` reads only RLS-protected invoices/usage plus SELECT on plans, and has no grant on `platform_ledger_entries`/`platform_webhook_events` | Resolved in Phase 8; plan catalogue tightened in `20261130160000_tenant_plan_grants` |
| D13 | Per-org custom domains | Deferred; slug-based subdomains only | Deferred in Phase 8 |
| D14 | Auth contact storage | Additive verification/link columns on global `users` and tenant `members`; hashed OTP challenges stay in Redis with five-minute expiry, five attempts, 60-second resend cooldown and single use; no SMS OTP field or table | Resolved for the current auth contract |
