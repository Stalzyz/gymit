# Settings Permission Matrix

| Capability | Super Admin | Gym Admin | Staff/Trainer | Member |
|---|---|---|---|---|
| Platform branding | Full, audited | None | None | None |
| Platform white-label policy | Full, audited | View effective policy | None | None |
| Organisation profile | Cross-tenant, audited | Own organisation | Permission-gated | None |
| Organisation branding | Cross-tenant, audited | Own organisation, policy-gated | Permission-gated | None |
| Outlet management | Platform oversight | Own organisation | Permission-gated | None |
| Staff invitations | Platform oversight | Own organisation | `staff.manage` | None |
| Integration credentials | Platform provider only | Own organisation if enabled | None by default | None |
| Subscription plans | Platform | View/subscribe through billing | None | None |
| Audit logs | Platform, audited | Own tenant scope | Permission-gated | None |

## Enforcement rules

- Backend guards, not hidden buttons, enforce every row.
- Tenant IDs from request bodies are ignored for tenant-scoped operations.
- Secrets are write-only/masked and never returned in API responses.
- Platform exceptional tenant access produces an audit event.
- Suspended/expired tenants cannot bypass settings or feature gates.
