# Deployment runbook

Phase 9 production-readiness assets are implemented and locally verified; automated executable
gate results are in `docs/security/AUDIT_EVIDENCE.md`, and the operator procedures are in this
runbook set (`DEPLOYMENT.md`, `BACKUP_RESTORE.md`, `ROLLBACK.md`, `MONITORING.md`,
`SECURITY_OPERATIONS.md`). This runbook records **how** to deploy and what evidence to keep. A local
`pg_dump`/`pg_restore` drill into a clean database passed; a production-backup restore must still
be repeated in the rollout change ticket. Gates that require a production rollout (India residency
evidence, TLS activation, ClamAV EICAR scan, production backup restore, Meta authentication/message
delivery and hosted-email delivery) remain `PENDING DEPLOYMENT`; no deployment-time PASS is claimed
for them.

## 0. Deployment-time India data residency gate (hard requirement)

India residency is a **deployment-time constraint**, not an application switch. Before any
production rollout, confirm with evidence that *all* stores below are provisioned in an India
region: PostgreSQL, object storage (S3-compatible), backups, application logs, Prometheus/Grafana
storage and Alertmanager notification path. No cross-region replicas or DR targets outside India.

Record the region for each store in `.env.production` (`DEPLOYMENT_REGION`,
`DATA_RESIDENCY_COUNTRY`, `DATA_RESIDENCY_REVIEW_REF`, `DATA_RESIDENCY_APPROVED_BY`) and save the
provider output in the evidence directory.

```bash
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p ".infra/evidence/$STAMP"

# Example only — use the equivalent read-only command for your provider.
aws rds describe-db-instances --region ap-south-1 \
  --query 'DBInstances[*].{Id:DBInstanceIdentifier,Region:DBInstanceRegion.Name}' \
  > ".infra/evidence/$STAMP/rds-region.json"
aws s3api get-bucket-location --bucket gym-saas-prod-in \
  > ".infra/evidence/$STAMP/s3-region.json"
grep -E '^(DEPLOYMENT_REGION|DATA_RESIDENCY_)' .env.production \
  > ".infra/evidence/$STAMP/residency-env.txt"
```

Acceptance evidence: region output for every store is an India region; the change ticket and
approver are recorded; no store reports a non-India region. **Stop the deployment if any
store is outside India.** The same check is repeated on rollback (`ROLLBACK.md`).

## 1. Prepare configuration

```bash
cp .env.production.example .env.production
cp .env.grafana.example .env.grafana
# Fill every replace-me value from the secret manager. Never commit either file.
# .env.production: app secrets, DB/Redis/S3 URLs, CLAMAV_URL.
# .env.grafana: Grafana admin credentials and the Alertmanager webhook URL.
```

App containers receive `.env.production`; Grafana receives only `.env.grafana`. Both files are
optional at Compose parse time so local development still works without them.

Interactive auth is fail-closed: keep `AUTH_PASSWORD_LOGIN_ENABLED=false` for the initial rollout
(it defaults to `false`; CI/test opt in). The guard rejects password login/registration/recovery,
email OTP request/resend/verify and Google start for staff, members and super admins before any
credential is checked. Anonymous OTP routes are behind the same flag with explicit rate limits;
refresh, logout, logout-all, `me` and MFA management keep working so sessions can be cleaned up.
The UI screens (`/login`, `/super-admin/login`, `/register`, `/verify-otp`, `/forgot-password`,
`/reset-password`) show a paused state from the same flag. Flip the flag to `true` only in the
approved go-live change after the gates and deployment evidence are signed off.

WhatsApp OTP and Google sign-in are credential-gated. Supply the platform Meta Cloud API access
token, phone-number id and approved `AUTHENTICATION` template name, plus Google client id, secret
and redirect URI, from the secret manager; without them those routes fail closed with
`503 PROVIDER_NOT_CONFIGURED`. Meta template approval/delivery remains `PENDING DEPLOYMENT`, as does
hosted-email delivery. Registration must not require WhatsApp: the visible **Skip for now** path
provisions the workspace with email OTP verification alone. No SMS channel exists to fall back to.

## 2. Edge/TLS preparation

1. The committed TLS example targets `gymit.grekam.in` (staff/admin) and
   `member.gymit.grekam.in` (member PWA). Point both DNS names at this edge. For a different
   deployment, replace those two names in
   `infrastructure/docker/nginx/conf.d/tls.conf.example`. `default.conf` stays as the catch-all
   HTTP vhost and handles member routes by path during HTTP-only rehearsals.
2. Place one multi-SAN certificate chain and key, covering both public hostnames, at
   `infrastructure/docker/nginx/certs/fullchain.pem` and `privkey.pem` (gitignored mount).
3. Enable TLS by copying the example into place:
   `cp infrastructure/docker/nginx/conf.d/tls.conf.example infrastructure/docker/nginx/conf.d/tls.conf`
4. Paste `ALERTMANAGER_WEBHOOK_URL` from `.env.grafana` into
   `infrastructure/docker/alertmanager/alertmanager.yml`, replacing the `.invalid` placeholder.

The default configuration is HTTP-only and still passes `/health` through, so local rehearsals
work without certificates. With `tls.conf` enabled, port 80 redirects to HTTPS via 308 and HSTS is
sent on 443.

## 3. Build and validate

```bash
docker compose config --quiet                       # local dev layout unchanged
docker compose --profile prod config --quiet        # production layout
docker compose --profile prod config --services \
  > ".infra/evidence/$STAMP/compose-services.txt"
docker compose --profile prod build \
  > ".infra/evidence/$STAMP/build.log" 2>&1
```

Images are built from the repository root with pnpm 9.15.9 / Node 22 and run as uid 10001.
`DATABASE_URL` at build time is a dummy value used only for Prisma generation; no secret is a
build argument. The Next.js apps bake the internal `API_BASE_URL=http://api:3001` into rewrites.

## 4. Start, migrate and bootstrap

```bash
docker compose --profile prod up -d
docker compose --profile prod ps > ".infra/evidence/$STAMP/ps-after-up.txt"
docker compose exec -w /app/apps/api api pnpm prisma:validate
docker compose exec -w /app/apps/api api pnpm prisma:deploy \
  > ".infra/evidence/$STAMP/migrate.log" 2>&1
docker compose exec api pnpm db:verify \
  > ".infra/evidence/$STAMP/db-verify.log" 2>&1
docker compose exec api pnpm platform:bootstrap \
  > ".infra/evidence/$STAMP/platform-bootstrap.log" 2>&1
```

`prisma:deploy` applies migrations only; never reset a database with real data. All commands run
inside the API container so the RLS-enforced roles and Compose network DNS are used.

## 5. Post-deploy checks

```bash
# Edge pass-through: a degraded API returns 503 here too.
curl -fsS "http://127.0.0.1:${HTTP_PORT:-8080}/health" \
  | tee ".infra/evidence/$STAMP/health.json"

# Internal metrics are intentionally not exposed through nginx.
docker compose exec prometheus wget -qO- http://api:3001/metrics \
  | tee ".infra/evidence/$STAMP/metrics.txt" | head -20

# ClamAV sidecar must be healthy and accept a scan (see SECURITY_OPERATIONS.md).
docker inspect --format '{{.State.Health.Status}}' "$(docker compose ps -q clamav)" \
  | tee ".infra/evidence/$STAMP/clamav-health.txt"

docker compose --profile prod ps \
  > ".infra/evidence/$STAMP/ps-final.txt"
```

For the auth gate, record in the evidence directory: the `AUTH_PASSWORD_LOGIN_ENABLED` value, a
denied interactive auth response (`403 PASSWORD_LOGIN_DISABLED`), continued availability of
refresh/logout/`me`, and whether WhatsApp/Google credentials are present (missing credentials must
return `503 PROVIDER_NOT_CONFIGURED`, never a simulated success).

Prometheus target/alert state and Grafana login checks are in `MONITORING.md`. A rollout is
complete only when every referenced evidence file exists and shows the expected result.

## 6. Common operational commands

```bash
docker compose --profile prod logs -f api worker nginx
docker compose --profile prod restart api
docker compose --profile prod down          # keeps named volumes
```

Do not use `docker compose down -v` on a production host: it deletes Postgres, Redis, ClamAV,
Prometheus, Grafana and Alertmanager volumes.
