# apps/admin

Next.js App Router dashboard for gym owner, manager, receptionist, sales, accountant, trainer
and Super Admin. Phase 2 adds members, membership plans, memberships, attendance, inside-now and
device screens under the `/(dashboard)` route group.

The dashboard calls `apps/api` through `packages/api-client` and shared types from
`packages/types`; it never imports Prisma directly. Server components forward the browser's
session cookie, while tenant and outlet selection remain server-side session state. No demo or
hardcoded business records are rendered.
