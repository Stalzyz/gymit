# GYMIT Integration Test Report

Audit date: 2026-11-30. "Integration" here means cross-module and cross-process behavior: real Postgres/Redis HTTP flows, BFF proxies, webhooks, external providers and deployment gates.

## Executed internal integrations

| Integration | Evidence | Result |
|---|---|---|
| API ↔ Postgres/Redis | `/health` reported both `database.ok` and `redis.ok`; `db:verify` passed | PASS |
| Auth ↔ mail (Mailpit) | Registration/OTP/invitation suites plus phase 2–8 smokes | PASS |
| Auth ↔ Redis OTP challenges | `otp.service.spec.ts`, `auth-otp.integration.spec.ts`, rate-limit suite | PASS |
| Invitations ↔ RBAC ↔ permission cache | `phase1-rbac.integration.spec.ts` incl. version-key regression | PASS |
| BFF proxies (admin auth, admin platform, member) | 3 route handlers inspected; admin/member builds passed; phase 8 smoke rendered admin routes | PASS (build/route level) |
| Member portal ↔ memberships/attendance/payments | `member-portal.integration.spec.ts`, `smoke:phase7` (125 assertions) | PASS |
| Automation ↔ queue/contract | `automation.integration.spec.ts`, `smoke:phase5` (54 assertions) | PASS |
| Signed webhooks (Razorpay/Meta/email) | Integration specs with local test secrets; `smoke:phase3/4/7/8` | PASS (signature path only) |
| Reverse proxy / static config | `smoke:phase9` Nginx, Grafana, ClamAV service config | PASS (config presence) |

## External provider gates — NOT verified

These are deliberately recorded as **UNVERIFIED**, never PASS:

| Provider / gate | Reason |
|---|---|
| Meta WhatsApp sandbox/live delivery | Mock gateway used; no live WABA credentials. `smoke:phase4` explicitly logged this gate as UNVERIFIED. |
| Hosted email sandbox/live delivery | Local SMTP/Mailpit verified only; no hosted sandbox credentials. `smoke:phase4` logged UNVERIFIED. |
| Google OAuth authorization-code + PKCE | No configured Google client/redirect evidence; service contract covered in code/unit level only. |
| Razorpay live checkout and real webhook receipt | Local signed-payload tests only; no live account/order evidence. |
| Biometric/device integration | Reserved/mock copy in UI; no device supplied. |
| ClamAV real EICAR scan | Requires `CLAMAV_URL=tcp://clamav:3310` in deployed stack. |
| Production backup restore | Earlier restore evidence exists for a local DB; not production. |
| India data residency | No deployment evidence. |
| TLS for `gymit.grekam.in` and `member.gymit.grekam.in` | No certificate/activation evidence. |

## Tooling gaps

`k6`, Postman CLI and OWASP ZAP are not installed locally. The repository's bounded Node load tool was used instead: 98/98 requests to `/health`, 0 errors, p95 9.39 ms. No ZAP/Postman/k6 scan result is claimed.

## Conclusion

Internal cross-module integration is **PASS**. All external-provider and deployment-time gates remain **BLOCKED / UNVERIFIED** and must be evidenced before production sign-off.
