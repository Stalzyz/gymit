# NitroFIT28 v5.6.4 feature audit for GYMIT

## Scope

This audit reviewed the local `nitrofit28_v5.6.4` source tree, including:

- `src/pages/admins`
- `src/modules/*/routes`
- `src/modules/*/pages`
- `src/modules/*/components`
- `src/pages/admins/SettingsPage.vue`
- `src/modules/shop/pages/PosPage.vue`
- the module metadata files

The goal is to reuse useful product behavior in GYMIT, not to copy NitroFIT28's
Laravel/Vue implementation, demo records, environment files, credentials, or
proprietary branding. GYMIT remains the source of truth for tenant isolation,
server-side authorization, MFA, audit logging, and India-specific payments.

## Module-by-module comparison

| NitroFIT28 module | What it provides | GYMIT status | Decision |
| --- | --- | --- | --- |
| Core admin | Dashboard, members, enquiries, instructors, locations, schedules, settings, reports, announcements | Members, CRM/enquiries, trainers, outlets, classes, finance, attendance, settings and notifications already exist | Keep GYMIT's server-rendered, tenant-scoped implementation |
| `workout-plan` | Exercise library, equipment, workout plans, assignments, workout player/history | Exercises, workout plans, plan items, assignments and member fitness views exist in `apps/api/src/modules/fitness` and the admin fitness screens | Already cloned conceptually; improve with equipment/media, progress history and templates |
| `diet-menu` | Diet plans, meal structures, ingredients, reviews and member planner | Diet plans, meals and assignments exist in the fitness module | Already cloned conceptually; add nutrition metadata and member adherence later |
| `achievement` | Badges, awarding badges and member badge views | No equivalent | Candidate for a later engagement release; use explicit tenant-owned rules and an audit trail |
| `schedule-feedback` | Ratings and reviews for scheduled classes | No equivalent | High-value, small bounded feature after class attendance is finalized |
| `auto-renewal` | Saved payment method/direct debit/card renewal | No equivalent | Do not copy directly. Design against Razorpay's supported recurring-payment APIs, consent, mandate state, retries and cancellation; never store card data |
| `shop` | Products, variants, categories, collections, inventory, POS, orders, tax, receipts and customer checkout | No tenant-safe inventory/order domain yet; payments and invoices exist | Highest commercial gap, but it needs a separate inventory/order ledger rather than a UI-only port |
| `friends` | Member-to-member requests, profiles and social class activity | No equivalent | Defer. It introduces privacy, moderation, blocking and consent requirements not needed for gym operations |
| `addon` | Upload/install application add-ons | Not applicable | Do not clone. Runtime add-ons would enlarge the production attack surface |
| `upgrade` | Self-updating the application | Platform deployment is controlled by Git/Docker/VPS runbooks | Do not expose application self-update in tenant Admin |

## Features already present in GYMIT

The local source comparison confirms these NitroFIT28 ideas are already
represented by production-oriented GYMIT modules:

- member records and member portal invitations
- membership plans, memberships, renewals and invoices
- enquiries/CRM pipeline and follow-up tasks
- outlets/locations
- trainers, availability and trainer assignments
- class schedules, member bookings and atomic waitlists
- QR/device attendance
- exercises, workout plans, diet plans, measurements and member assignments
- finance ledger and payments
- organization branding/settings, notifications, email and WhatsApp integrations
- automation workflows

These should not be duplicated as a second implementation. The improvement
work is to finish their operational details, permissions, tests and production
provider integrations.

## Safe essentials to clone

### 1. Settings organization

NitroFIT28's settings screen groups configuration into app details, billing,
opening times, frontend, notifications and payment methods. GYMIT should expose
the same discoverability through separate organization-scoped sections:

1. Company profile: legal name, address, phone, email and timezone
2. GST/invoice: GSTIN, invoice prefix/sequence, tax defaults and invoice footer
3. Branding: logo, dark logo, favicon, colors and member-facing assets
4. Outlets: address, operating hours and outlet-specific tax/payment settings
5. Email: SMTP account, sender identity and delivery test
6. WhatsApp: provider connection, templates and opt-in policy
7. Payments: Razorpay account behavior, webhook status and refund policy
8. Security/audit: active sessions, invitations, role assignments and audit log

Secrets must remain encrypted at rest, masked in responses, and changed through
explicit rotate/test actions. A tenant must never be able to update another
organization's settings.

### 2. Class operations

The useful NitroFIT28 scheduling behaviors are:

- weekly schedule visibility
- trainer and location selection
- capacity enforcement
- customer booking
- cancellation and waitlist promotion
- class feedback after attendance

GYMIT already implements the first five. The remaining essential is a
tenant-scoped feedback record tied to a completed booking, with one review per
member/booking, staff visibility controls, moderation status, and an audit
event. Ratings should not be accepted merely because a member knows a class ID.

### 3. Workout and diet delivery

The NitroFIT28 components show that members need more than an admin CRUD list:

- a day-by-day plan view
- exercise instructions and optional media
- a workout history/progress view
- diet meals grouped by meal type
- trainer assignment context

GYMIT has the durable plan and assignment foundations. The next safe increment
is progress/history records and controlled media URLs stored through the
approved object-storage flow, not arbitrary remote URLs or copied media.

### 4. POS and inventory, as a bounded domain

The NitroFIT28 POS flow is useful product inspiration: product search, barcode
scan, customer selection, cart, discount/tax calculation, payment, receipt and
location selection. It must be redesigned for GYMIT as:

- tenant and outlet-scoped products and inventory
- immutable stock movements
- server-calculated prices, taxes and discounts
- idempotent order placement
- payment allocation through the existing payment service
- invoice generation through the existing invoice service
- refund and stock-reversal workflows
- audit events for price, tax, stock and refund changes

Do not copy the frontend cart first. Build the domain and integration tests
before exposing POS screens.

**Delivered foundation:** tenant-owned retail products with normalized SKU,
server-controlled decimal price/tax fields and low-stock thresholds;
outlet-owned inventory balances with reservation checks; append-only stock
movements with actor and resulting balance; tenant RLS and composite FKs;
authorized purge support for the immutable ledger; typed API client and Admin
catalog/adjustment/history screen. The durable domain is in place before cart,
payment and receipt screens are added. Next bounded increment: server-calculated
order draft/checkout, payment allocation, invoice/receipt and refund/stock
reversal.

## Recommended delivery order

### Release A: finish existing foundations

- company/GST/invoice settings and favicon/logo storage
- SMTP account setup and delivery test
- class attendance-to-feedback lifecycle
- workout progress/history
- complete tenant-isolation and permission coverage

### Release B: retail essentials

- products and variants
- categories and barcode/SKU
- outlet inventory balances and stock movements
- POS order draft and checkout
- invoice/receipt, refund and reconciliation

### Release C: retention

- achievements and badges
- member challenges and progress milestones
- carefully scoped class reviews
- renewal reminders and payment-failure recovery

### Release D: recurring billing

- only after Razorpay recurring-payment requirements, mandate consent,
  webhook reconciliation, retries, cancellation and support procedures are
  proven in staging
- never store payment credentials or silently enroll a member

## Quality and security rules for every port

- Keep all records keyed by `organizationId`; use composite tenant relations.
- Derive actor, member, outlet and role from the authenticated server context.
- Do not accept client-supplied roles, prices, tax totals, stock balances or
  payment status.
- Require idempotency for checkout, bookings, payments and other retries.
- Audit settings, role changes, discounts, refunds, stock corrections and
  moderation actions.
- Add integration tests for cross-tenant reads/writes before enabling a route.
- Do not import NitroFIT28 `.env*` files, database records, uploads or
  credentials.
- Keep production password login fail-closed until formal sign-off and retain
  Super Admin MFA enforcement.

## Current conclusion

GYMIT should not be replaced with NitroFIT28 code. The local project is most
valuable as a product reference: its settings grouping, member plan delivery,
class feedback idea and POS workflow identify the next product improvements.
The first implementation priority is operational completion of GYMIT settings
and fitness workflows, followed by a new tenant-safe inventory/order domain.

### First deep port completed

The NitroFIT28 PAR-Q/questionnaire behavior has now been implemented as a
GYMIT-native health-screening flow:

- `MemberHealthQuestionnaire` is organization-scoped and protected by RLS.
- The member portal exposes the current questionnaire and accepts submissions.
- Required consent statements and allowed medical flags are validated on the
  server; a medical selection creates a visible risk flag.
- Staff can read the latest questionnaire through the tenant-scoped member API.
- The submission is audit logged and the member PWA exposes a Health screening
  tab.

This port deliberately improves on the source behavior by versioning
submissions, retaining history, preventing unknown fields, deriving identity
from the session, and never trusting client-provided member IDs.

The NitroFIT28 class-feedback behavior has also been ported:

- Feedback is linked to a real tenant booking and schedule.
- Members can submit one 1–5 rating after the scheduled class ends.
- Duplicate reviews are rejected server-side.
- Comments are length-limited and ratings are database-constrained.
- The member PWA exposes post-class reviews without exposing member selectors.
