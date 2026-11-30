# Settings Module Inventory

| Area | Authority | Current status | Next evidence |
|---|---|---|---|
| Organisation profile | Gym Admin | Basic name/state/timezone API + UI | Full legal/contact/address fields |
| Organisation branding | Gym Admin | Logo URL/name API + UI | Asset storage, colours, preview and publish |
| Platform organisation branding | Super Admin | Name/logo update API + audited UI | Organisation selector and policy checks |
| Platform branding | Super Admin | Not implemented | Persisted platform profile/assets |
| White-label policy | Super Admin | Not implemented | Plan/organisation entitlement enforcement |
| Subscription entitlements | Super Admin | Existing billing APIs | Settings-level enforcement tests |
| Outlets | Gym Admin | Existing CRUD API | Settings navigation and hours/holiday controls |
| Users and permissions | Gym Admin | Existing invitation/RBAC APIs | Settings UI and outlet assignment |
| Communication integrations | Platform/Gym Admin | Existing provider modules | Encrypted settings UI and verification flows |
| Invoice settings | Gym Admin | Existing finance surface | Historical snapshot and settings UI |
| Member PWA branding | Gym Admin | Authenticated runtime theme applied | Assets, portal-specific controls and publish workflow |
| Regional preferences | Gym Admin | Basic timezone/state fields | Currency/date/financial-year settings |
| Security | Platform/Gym Admin | Existing auth/MFA/session controls | Settings navigation and audit coverage |
| Data and privacy | Gym Admin | Partial export/audit capabilities | Retention and deletion workflows |

“Not implemented” means deliberately not exposed as a fake control.
