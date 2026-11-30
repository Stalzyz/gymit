# Production Gate Runbook

Purpose: every gate below is **UNVERIFIED** in the audit. This runbook defines exactly how to verify each one and what evidence must be attached before production sign-off. Do not mark a gate PASS from configuration alone — attach command output, provider receipts or screenshots with timestamps.

Nothing in this runbook changes application source. The auth flag stays `AUTH_PASSWORD_LOGIN_ENABLED=false` until gate 1 is signed off.

---

## Gate 1 — Auth signoff and interactive journeys

**Owner:** product/security owner. **Prerequisite:** all other gates completed.

1. Keep `AUTH_PASSWORD_LOGIN_ENABLED=false` through the rollout.
2. Confirm the shipped guard passes: `corepack pnpm guard:fail-closed`.
3. At the go-live change window only, set `AUTH_PASSWORD_LOGIN_ENABLED=true` in the **deployed environment** (not in the repository template).
4. Exercise each portal with a real staging identity: Super Admin, Admin, Staff, Trainer, Client/member.
   - Staff login, email OTP, password reset, refresh, logout, logout-all, `me`.
   - Platform login + mandatory TOTP/recovery code.
   - Member login and invitation acceptance.
5. Verify the server resolves role/org/outlet: change the UI portal dropdown and confirm the same identity cannot gain another portal's permissions.
6. Confirm `refresh`, `logout`, `logout-all`, `me` and `member/auth/me` still work while interactive auth is paused (before the flag change).

**Evidence:** timestamped responses for every role, screen recording of the dropdown test, and the `guard:fail-closed` output from step 2.
**Pass:** all role journeys succeed; no client-supplied role grants access.
**Fail:** keep the flag false, file a P0 bug, revert the environment change.

---

## Gate 2 — India data residency

**Owner:** infrastructure owner.

1. Record the region of every deployed resource: Postgres primary and replicas, Redis, object storage, backups, logs, monitoring, and any third-party processor.
2. Confirm no replica, backup bucket or log sink is outside India.
3. Confirm provider contracts/DPA list India as the processing region for customer personal data.

```sh
# Example — replace with your provider CLI; attach raw output.
aws rds describe-db-instances --query 'DBInstances[].{ID:DBInstanceIdentifier,Region:Region}'
aws s3api get-bucket-location --bucket <backup-bucket>
```

**Evidence:** provider CLI output or console export for each resource, plus DPA extract.
**Pass:** every customer-data store and backup is in India.
**Fail:** migrate or re-provision before launch.

---

## Gate 3 — TLS activation

**Owner:** infrastructure owner.

```sh
for host in gymit.grekam.in member.gymit.grekam.in; do
  echo "== $host"
  curl -sS -o /dev/null -w 'HTTP %{http_code} TLS %{ssl_verify_result}\n' "https://$host/health" || curl -sS -o /dev/null -w 'HTTP %{http_code}\n' "https://$host/"
  echo | openssl s_client -servername "$host" -connect "$host:443" 2>/dev/null | openssl x509 -noout -dates -issuer -subject
done
```

Also hit `https://member.gymit.grekam.in/` and confirm the app loads with no mixed-content errors in the browser console.

**Evidence:** both `curl` outputs, both certificate outputs, browser console screenshot.
**Pass:** valid unexpired cert for each hostname, HTTP redirects to HTTPS, no TLS/browser errors.
**Fail:** do not route production traffic.

---

## Gate 4 — ClamAV real EICAR scan

**Owner:** infrastructure owner. **Prerequisite:** ClamAV running as `clamav` in the deployed stack.

```sh
# Confirm the URL the API actually uses.
docker compose exec api printenv CLAMAV_URL   # expect tcp://clamav:3310

# Upload the standard EICAR test string through the real upload endpoint
# (use a staging identity and a small text file named eicar.txt).
printf 'X5O!P%%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*' > /tmp/eicar.txt
curl -sS -F 'file=@/tmp/eicar.txt' \
  -H "Cookie: gym_access=<staging-access-cookie>" \
  -H "Origin: https://gymit.grekam.in" \
  https://gymit.grekam.in/api/v1/.../uploads | tee /tmp/eicar-response.json
```

Use the real upload route from `API_INVENTORY.md` for your module. Confirm the API returns a rejection with the malware code and that no object was stored.

**Evidence:** `CLAMAV_URL` output, request/response pair, object-storage listing showing no stored file.
**Pass:** EICAR is rejected by the deployed scanner; clean files still upload.
**Fail:** block uploads until the scanner is reachable.

---

## Gate 5 — Production backup restore

**Owner:** infrastructure owner. **Use a disposable restore target only — never overwrite production.**

1. Take a production backup with the configured job.
2. Restore it into a fresh disposable Postgres instance with the same bootstrap roles and migrations.
3. Run the verification suite against the restored database:

```sh
export DATABASE_URL='postgresql://.../<restored-db>?schema=public'
export APP_DATABASE_URL='postgresql://.../<restored-db>?schema=public'
export PLATFORM_DATABASE_URL='postgresql://.../<restored-db>?schema=public'
corepack pnpm prisma:validate
corepack pnpm db:verify
corepack pnpm --filter @gym-saas/api exec vitest run src/platform/tenant/leak-matrix.spec.ts
```

4. Spot-check row counts for `organizations`, `users`, `members`, `invoices`, and confirm RLS still denies cross-tenant reads.

**Evidence:** backup id/timestamp, restore command output, all command outputs, row-count query result.
**Pass:** restore completes and every verification passes on restored data.
**Fail:** fix backup job before launch.

---

## Gate 6 — Meta WhatsApp real delivery

**Owner:** integrations owner. **Prerequisite:** live WABA credentials and a verified template.

1. Set real `META_APP_ID`, `META_APP_SECRET`, `META_WABA_ID`, `META_ACCESS_TOKEN`, `META_WEBHOOK_VERIFY_TOKEN` in the deployed environment.
2. Connect the integration through the real UI/API for one staging tenant.
3. Send a test template message to a consented staging number; capture the provider message id.
4. Trigger a real inbound reply and confirm the webhook is accepted and persisted.

```sh
curl -sS -X POST https://gymit.grekam.in/api/v1/integrations/whatsapp/<id>/test \
  -H "Cookie: gym_access=<staging-access-cookie>" \
  -H "Origin: https://gymit.grekam.in"
```

**Evidence:** provider dashboard message log with id, webhook delivery log, API response, notification row in DB.
**Pass:** real outbound delivery and real inbound webhook both recorded. Until then report **UNVERIFIED**.
**Fail:** leave WhatsApp features disabled; do not claim delivery.

---

## Gate 7 — Hosted email delivery

**Owner:** integrations owner. **Prerequisite:** hosted SMTP credentials and a verified sending domain.

1. Set real `SMTP_URL`, `EMAIL_FROM`, and any provider API credentials.
2. Trigger registration email OTP, invitation, and password reset for staging addresses you control.
3. Read the real inbox and record message ids and delivery timestamps.
4. Confirm OTP verification and invitation acceptance work using codes/tokens from those real emails.

**Evidence:** inbox screenshots with headers/message ids, API responses, DB verification timestamps.
**Pass:** all three email types delivered and usable from a hosted provider. Local Mailpit evidence does not satisfy this gate.

---

## Gate 8 — Google OAuth (only if enabled)

**Owner:** integrations owner.

1. Configure a real Google OAuth client with the deployed redirect URI and PKCE.
2. Complete the authorization-code flow for a staging identity; confirm server-side role/org resolution.
3. Confirm no token or role claim from the client is trusted.

**Evidence:** provider consent screen, callback response, session claims, DB audit row.
**Pass:** real code+PKCE exchange succeeds. If not configured, leave the option hidden and report **NOT APPLICABLE / DISABLED**.

---

## Gate 9 — Razorpay live checkout and webhooks

**Owner:** payments owner.

1. Set real `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` in the deployed environment.
2. Create a small live/staging order through the real checkout route and pay it with a real payment method.
3. Confirm the real Razorpay webhook is received, signature verified, event id deduplicated, and the subscription/invoice is activated.
4. Confirm a replayed webhook event id is ignored.

**Evidence:** Razorpay dashboard payment and webhook logs, API responses, activated subscription row, dedup evidence.
**Pass:** real payment + real webhook + idempotent processing. Signed local payloads do not satisfy this gate.

---

## Gate 10 — Devices / biometrics

**Owner:** product/infrastructure owner.

1. If devices are in scope, connect one real device and record check-in/check-out events end to end.
2. If not in scope, confirm the UI copy is explicitly marked reserved and no live integration is claimed.

**Evidence:** device event log or screenshot of reserved copy.
**Pass:** real events verified, or explicitly deferred with no live claim.

---

## Gate 11 — External scanners (optional but recommended)

`k6`, Postman CLI and OWASP ZAP are not installed in the audit environment.

```sh
# From a machine with the tools installed, point them at the deployed staging origin.
k6 run --vus 20 --duration 30s scripts/load-test.mjs   # or your k6 script
zap-cli quick-scan --self-contained --start-options '-config api.disablekey=true' https://gymit.grekam.in
```

Attach raw reports. Until then use the repository's bounded Node load tool result and state that ZAP/Postman/k6 were not run.

---

## Sign-off record

Copy this table into the deployment ticket and fill it only with attached evidence.

| Gate | Status | Evidence link | Verified by | Date |
|---|---|---|---|---|
| 1 Auth/journeys | UNVERIFIED | | | |
| 2 India residency | UNVERIFIED | | | |
| 3 TLS | UNVERIFIED | | | |
| 4 ClamAV EICAR | UNVERIFIED | | | |
| 5 Backup restore | UNVERIFIED | | | |
| 6 Meta WhatsApp | UNVERIFIED | | | |
| 7 Hosted email | UNVERIFIED | | | |
| 8 Google OAuth | UNVERIFIED / N/A | | | |
| 9 Razorpay | UNVERIFIED | | | |
| 10 Devices | UNVERIFIED / N/A | | | |
| 11 Scanners | UNVERIFIED / N/A | | | |

Production sign-off requires every applicable row to read PASS. The repository flag changes only after that record is complete.
