# Security operations runbook

Phase 9 production-readiness assets are added; gates are evidenced with the commands below and
stored under `.infra/evidence/<timestamp>/`. Two deployment-time requirements are non-negotiable:
**India data residency** and the **ClamAV sidecar** with fail-closed upload scanning.

## 1. India residency verification (deployment and every review)

Every data store — PostgreSQL, object storage, backups, logs, Prometheus/Grafana/Alertmanager
volumes — must remain in an India region. Check with provider read-only commands and keep the
output. No cross-region replicas or DR targets outside India.

```bash
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p ".infra/evidence/$STAMP"
grep -E '^(DEPLOYMENT_REGION|DATA_RESIDENCY_)' .env.production \
  | tee ".infra/evidence/$STAMP/residency.txt"
aws s3api get-bucket-location --bucket "$S3_BUCKET" \
  | tee ".infra/evidence/$STAMP/s3-region.json"
```

Any non-India region invalidates the deployment; follow `ROLLBACK.md` and escalate.

## 2. ClamAV sidecar and the upload scan hook

The API scan hook resolves `CLAMAV_URL` from its environment. Production supplies
`tcp://clamav:3310`; clamd speaks the native `INSTREAM` protocol (no HTTP layer). The hook must
send `zINSTREAM\0` + file bytes + zero-length chunk, accept only `OK`, and treat `FOUND`, errors,
timeouts or connection failures as a rejection. No application code is changed by deployment —
this endpoint contract is what the hook consumes.

```bash
# Confirm the API container sees the same endpoint and fail-closed policy.
docker compose exec api sh -c 'node -e "console.log(process.env.CLAMAV_URL, process.env.CLAMAV_FAIL_CLOSED, process.env.CLAMAV_SCAN_TIMEOUT_MS)"' \
  | tee ".infra/evidence/$STAMP/clamav-env.txt"

# Sidecar health and signature engine.
docker inspect --format '{{.State.Health.Status}}' "$(docker compose ps -q clamav)" \
  | tee ".infra/evidence/$STAMP/clamav-health.txt"
docker compose exec clamav clamdscan --version \
  | tee ".infra/evidence/$STAMP/clamav-version.txt"
docker compose logs --since 24h clamav | grep -Ei 'database updated|successfully notified' \
  | tee ".infra/evidence/$STAMP/clamav-updates.txt"

# Clean file must be OK, EICAR test file must be FOUND.
printf 'clean test payload' > /tmp/gym-clamav-clean.txt
docker compose exec -T clamav clamdscan --stream --no-summary - < /tmp/gym-clamav-clean.txt \
  | tee ".infra/evidence/$STAMP/clamav-clean.txt"

printf '%s' 'X5O!P%@AP[4\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*' > /tmp/gym-eicar.txt
docker compose exec -T clamav clamdscan --stream --no-summary - < /tmp/gym-eicar.txt \
  | tee ".infra/evidence/$STAMP/clamav-eicar.txt" || true
```

Acceptance: container is `healthy` (after signature load), clean scan prints `OK`, EICAR scan
prints `FOUND`, and `CLAMAV_FAIL_CLOSED=true`. If `ClamAvUnavailable` fires in Prometheus,
uploads are to be treated as unavailable — do not disable the hook.

## 3. Secrets and access

- All secrets live in the secret manager; `.env.production` and `.env.grafana` are generated
  locally and never committed. Every `replace-me` value must be rotated before go-live.
- Rotate `SESSION_SECRET`, `JWT_ACCESS_SECRET`, `REFRESH_TOKEN_SECRET`, `OTP_SECRET`,
  `ENCRYPTION_MASTER_KEY`, DB role passwords, S3 keys and provider webhook secrets on a fixed
  cadence and immediately after any suspected exposure.

```bash
# Names only — never write secret values to evidence files.
docker compose exec api sh -c 'env | cut -d= -f1 | sort' \
  > ".infra/evidence/$STAMP/api-env-keys.txt"
# After updating values in .env.production:
docker compose --profile prod up -d --force-recreate api worker
curl -fsS "http://127.0.0.1:${HTTP_PORT:-8080}/health" \
  | tee ".infra/evidence/$STAMP/health-after-rotation.json"
# Grafana credentials are isolated in .env.grafana:
docker compose --profile prod up -d --force-recreate grafana
```

No secret may appear in API logs or responses:
`docker compose logs --since 1h api | grep -Ei 'secret|password|token='` must be empty.

## 4. Dependency and image hygiene

```bash
corepack pnpm audit --audit-level=high \
  | tee ".infra/evidence/$STAMP/pnpm-audit.txt"
docker compose --profile prod images \
  > ".infra/evidence/$STAMP/images.txt"
```

CI runs `pnpm audit --audit-level=high` on every push/PR; only high/critical advisories block.
Dependabot opens weekly PRs for npm (pnpm lockfile), GitHub Actions and each Dockerfile. Review
those PRs with the same checks; do not merge a dependency bump that breaks the health gate.

## 5. TLS and edge

```bash
openssl s_client -connect gymit.grekam.in:443 -servername gymit.grekam.in </dev/null 2>/dev/null \
  | openssl x509 -noout -dates -issuer \
  | tee ".infra/evidence/$STAMP/tls-admin.txt"
openssl s_client -connect member.gymit.grekam.in:443 -servername member.gymit.grekam.in </dev/null 2>/dev/null \
  | openssl x509 -noout -dates -issuer \
  | tee ".infra/evidence/$STAMP/tls-member.txt"
docker compose exec nginx nginx -t \
  | tee ".infra/evidence/$STAMP/nginx-test.txt"
curl -fsS "http://127.0.0.1:${HTTP_PORT:-8080}/health" \
  | tee ".infra/evidence/$STAMP/edge-health.json"
curl -s -o /dev/null -w '%{http_code}\n' "http://127.0.0.1:${HTTP_PORT:-8080}/metrics" \
  | tee ".infra/evidence/$STAMP/metrics-blocked.txt"
```

Expected: TLS certificate is current, `nginx -t` succeeds, `/health` returns the API envelope,
`/metrics` returns `403` (Prometheus scrapes `api:3001/metrics` internally).

## 6. Security acceptance gates

Evidence lives in the runbooks as follows:

| Gate | Evidence |
| --- | --- |
| Backup restored to a clean instance | `BACKUP_RESTORE.md` drill log |
| No critical/high dependency finding open | `pnpm-audit.txt` + CI |
| India residency enforced at deploy | `residency.txt`, provider region output |
| ClamAV sidecar with fail-closed hook | `clamav-*.txt` |
| Monitoring/alerting operational | `MONITORING.md` `promtool`, targets and alerts output |
| Rollback rehearsed | `ROLLBACK.md` post-rollback evidence |

If any gate is unverified, record it as `UNVERIFIED` in the change ticket; do not mark it passed.
