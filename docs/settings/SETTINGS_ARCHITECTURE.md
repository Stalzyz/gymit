# GYM IT Settings Architecture

## Scope

GYM IT has two separate settings authorities:

1. **Super Admin** controls platform identity, tenant governance, subscription entitlements,
   white-label policy and platform security.
2. **Gym Admin** controls only the currently authenticated organisation's profile, branding,
   outlets, staff access and operational preferences.

The browser never supplies an authoritative `organizationId`. Gym Admin requests resolve the
tenant from the authenticated session and tenant context. Platform requests use the platform
session, require platform permissions and are audited.

## Current implementation

- Gym Admin: `/settings` persists organisation name, logo URL, state code and timezone through
  the tenant-scoped organisation API.
- Super Admin: organisation branding updates are available from the Organisations section through
  a platform-permission guarded and audited API endpoint.
- Both settings surfaces use the existing session, RBAC, tenant isolation and API client layers.
- The authenticated Member PWA receives the organization's persisted theme through the server-built
  member session response and applies validated CSS variables without trusting browser tenant input.
- Sensitive integration credentials are not part of these forms and are not returned to clients.

## Runtime resolution target

Branding will resolve in this order:

1. Platform defaults
2. Organisation branding when the platform policy and subscription permit it
3. Outlet override when explicitly permitted
4. User-only appearance preference

Resolved branding must be tenant-scoped, cached with tenant-aware keys and invalidated after
publish. Security warnings, legal disclosures and authentication protections cannot be overridden.

## Delivery stages

1. Organisation profile and basic branding persistence.
2. Settings navigation and outlet/role management.
3. Platform branding policy and subscription entitlements.
4. Dynamic CSS-token branding for admin and Member PWA.
5. Integrations, invoice settings, notifications and privacy workflows.
6. Cross-tenant, entitlement, audit and cache regression coverage.

No stage is considered complete from UI presence alone; each requires API, authorization and
runtime evidence.
