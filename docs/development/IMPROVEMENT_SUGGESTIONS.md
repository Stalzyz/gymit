# Improvement suggestions

Status: **follow-up backlog; does not change Phase 0–9 evidence** · Last updated: 2026-11-30

These suggestions come from the local preview of `http://localhost:3000` (admin),
`http://localhost:3100` (member PWA) and `http://localhost:3001/api/docs`, plus the remaining
deployment-time gates in `docs/security/AUDIT_EVIDENCE.md`. They are prioritised for the first
production rollout targeting `gymit.grekam.in` and `member.gymit.grekam.in`.

Nothing here reopens a completed phase. Each item needs its own evidence if it becomes a gate.

UI pass landed on 2026-11-30: P1-1 is complete; P1-5 has the invitation states (password-reset
flow remains open); P1-7 has the degraded-health banner (429 retry guidance remains open). The
same pass added grouped/active staff navigation, shared empty/error states, a locally generated
member QR with expiry controls, and the honest `/join` referral-information route. Deployment-time
gates are unchanged.

## P0 — complete before public rollout

| ID | Suggestion | Why | Acceptance | Effort |
| --- | --- | --- | --- | --- |
| P0-1 | Activate DNS and one multi-SAN TLS certificate for `gymit.grekam.in` and `member.gymit.grekam.in`. | The committed Nginx config expects both hostnames; the local preview only proves `localhost`. | Both names resolve to the edge; `openssl s_client` output for each hostname is stored under `.infra/evidence/`; `nginx -t` passes; port 80 returns 308. | S |
| P0-2 | Attach India data-residency evidence to the rollout ticket. | Residency is a deployment constraint, not an application flag; no code test can prove provider region. | Provider/region output for Postgres, S3, Redis, backups, logs and monitoring plus an approver name in the ticket. | S |
| P0-3 | Repeat the restore drill using the real production backup. | The clean-DB local drill passed, but a production rollout needs production-format evidence. | Encrypted backup checksum, restore into an empty DB, `db:verify` PASS, 109 tables / 99 policies, recorded in the change ticket. | M |
| P0-4 | Verify the deployed ClamAV sidecar with EICAR. | Unit tests prove fail-closed logic, not sidecar health or signatures. | Clean file returns `OK`; EICAR returns `FOUND`; unavailable scanner is rejected; `CLAMAV_FAIL_CLOSED=true` confirmed in the running container. | S |
| P0-5 | Supply real Meta and hosted-email sandbox credentials, or record a deliberate launch waiver. | Local SMTP, consent and signed webhooks are verified, but live sandbox delivery is still `PENDING DEPLOYMENT`. | Either a delivered Meta template (including the approved `AUTHENTICATION` template used by WhatsApp OTP) + hosted email in the sandbox with delivery IDs, or a signed product decision to launch without them. | M |
| P0-6 | Confirm the fail-closed interactive-auth flag in the go-live change. | `AUTH_PASSWORD_LOGIN_ENABLED` defaults to `false` and gates all interactive auth flows, not only password login. | Flag value, denied password/OTP/Google responses (`403 PASSWORD_LOGIN_DISABLED`), continued refresh/logout/`me`, and `PROVIDER_NOT_CONFIGURED` when optional providers lack credentials are recorded in the evidence directory. | S |

## P1 — before inviting real gyms

| ID | Suggestion | Why | Acceptance | Effort |
| --- | --- | --- | --- | --- |
| P1-1 | Make the admin landing page session-aware: redirect to sign-in when unauthenticated, and to an operations overview when authenticated. | The local admin root is a static “Operations platform”/health page; it does not guide a first-time operator. | Unauthenticated visit lands on staff login; authenticated visit shows org/outlet context, health summary and primary actions. No client-side authorization decision replaces backend guards. | M |
| P1-2 | Add a first-run onboarding wizard for organization, outlet, roles and staff invitations. | Creates real records through the API instead of demo data, preserving the no-hardcoded-records rule. | Registration collects full name, email, password and WhatsApp number; email OTP verification is mandatory, WhatsApp shows **Skip for now** and skipping never blocks workspace provisioning. Wizard writes real org-scoped DB rows and resumes safely after refresh. | L |
| P1-3 | Surface subscription state in both apps. | The backend already returns `X-Subscription-Warning` in grace and restricts post-grace routes; the UI does not explain it. | Trial days remaining, grace warning, read-only banner and billing link appear from backend state; `PAST_DUE`/`SUSPENDED` users can still reach billing only. | M |
| P1-4 | Implement the upload presign endpoint behind validation + ClamAV. | `UploadValidationService` and `ClamAvService` exist, but no HTTP endpoint issues presigned PUT URLs yet. | Any presign request first passes MIME/magic-byte/extension/size checks, then a clean scan result; `FOUND`, timeout or scanner error returns no URL. | M |
| P1-5 | Add member invitation and password-reset states to the PWA. | The sign-in screen links to an invitation flow, but expired/invalid tokens need clear recovery paths. | Invalid, expired, already-accepted and successful invite states are distinguishable; recovery uses email OTP; no SMS path is implied and WhatsApp OTP appears only for previously verified/linked numbers. | M |
| P1-6 | Improve optional MFA recovery-code management for `SUPER_ADMIN`. | Platform MFA enrollment is optional; recovery-code lifecycle and operator UX should remain robust. | Codes are generated server-side, hashed at rest, single-use, audited, and require an authenticated platform session to view/regenerate. | M |
| P1-7 | Handle `429 RATE_LIMITED` and degraded health in the UI. | Rate limits and health checks exist; the apps should not show a generic error. | A 429 shows retry-after guidance; `/health` degradation shows a non-blocking maintenance banner without exposing internals. | S |
| P1-8 | Run an accessibility pass on admin and member PWA. | The member login form and admin links are usable in the snapshot, but keyboard/contrast/label quality is not evidenced. | Lighthouse accessibility score recorded; all forms keyboard-navigable; labels and focus rings visible; no critical axe violations. | S |

## P2 — scale and operability

| ID | Suggestion | Why | Acceptance | Effort |
| --- | --- | --- | --- | --- |
| P2-1 | Set `turbopack.root` and `outputFileTracingRoot` to the repo root in both Next.js configs. | Builds pass but warn that `package.json` in the home directory was ignored; explicit roots make tracing deterministic. | Production builds complete with no workspace-root warning; trace manifests contain expected workspace files. | S |
| P2-2 | Add authenticated load scenarios. | The current load gate only exercises `/health`, which proves edge/API capacity but not DB-heavy paths. | Run load tests for member login, member profile and a read-only list route with tenant-scoped tokens; keep error rate < 1% and record p95/p99. | M |
| P2-3 | Add E2E tests for the five critical flows. | Live smokes assert API behavior; browser-level regressions are still manual. | Playwright tests for staff login, invite accept, member login, QR check-in and mock checkout pass in CI against real services. | L |
| P2-4 | Add Blackbox probes for the public hostnames. | Prometheus/Alertmanager exist, but external reachability of the two production names is not yet monitored. | `probe_success` for `https://gymit.grekam.in/health` and `https://member.gymit.grekam.in/` with an alert on 5-minute failure. | S |
| P2-5 | Add audit-log retention and export. | Platform actions are audited; retention policy and operator export are not documented. | Configurable retention with evidence, CSV/JSON export restricted to `SUPER_ADMIN` + MFA, and an audit row for the export itself. | M |
| P2-6 | Track the two dev-only moderate advisories to closure. | They do not block the high/critical gate but remain visible. | Dependabot PR reviewed or an exception recorded once `glob`/`minimatch` clear; `pnpm audit --audit-level=high` stays green. | S |
| P2-7 | Document a TLS renewal drill. | Certificates have dates/issuer checks, but renewal is not rehearsed. | Runbook covers ACME/manual renewal, Nginx reload, SAN verification for both hostnames, and evidence filenames. | S |
| P2-8 | Add bundle analysis and static asset caching rules. | Both Next.js apps build cleanly, but no size budget or cache-header evidence exists. | Bundle report saved per release; static PWA assets get long-lived immutable headers; service worker is never cached long-term. | M |

## P3 — future product work

| ID | Suggestion | Notes |
| --- | --- | --- |
| P3-1 | Tenant custom domains | Currently deferred; slug-based subdomains are the supported model. Revisit only with a verification and cookie-scope design. |
| P3-2 | Wider WhatsApp OTP / Google sign-in coverage | Optional and credential-gated: WhatsApp OTP only for previously verified/linked numbers via an approved Meta `AUTHENTICATION` template, Google by authorization code + PKCE; no SMS OTP exists. Expanded use needs delivery evidence before rollout. |
| P3-3 | Cross-outlet analytics and member segmentation | The data model has outlets and memberships; a read-only analytics surface could use aggregate-only queries. |
| P3-4 | WhatsApp template approval workflow | Template sync exists; an operator review queue would reduce delivery mistakes in live Meta mode. |
| P3-5 | Self-serve plan/coupon experimentation | Platform billing admin exists; controlled experiments need audit and finance reconciliation before exposure. |

## Suggested next sprint

1. Close P0-1 through P0-4 in the rollout change ticket.
2. Finish the remaining parts of P1-3, P1-5 and P1-7: subscription state, password reset and 429 guidance.
3. Land P1-4 before enabling any real document uploads.
4. Add P2-1 and P2-4 to remove build noise and monitor the two public hostnames.

Keep every backend authorization rule in place; UI improvements must only explain server decisions, never replace them.
