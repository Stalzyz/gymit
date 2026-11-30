# Rollback runbook

Rollback restores the last known-good application revision **without** disabling the India
residency gate or the ClamAV sidecar. Both remain mandatory in every rollback target.

## 0. Before every deploy: make rollback possible

```bash
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
docker compose --profile prod build

# Compose names built images <project>-<service>; tag immutable snapshots.
for svc in api worker admin member-pwa; do
  docker tag "gym-saas-$svc:latest" "gym-saas-$svc:$STAMP"
done
docker images --format '{{.Repository}}:{{.Tag}} {{.ID}}' | grep "gym-saas-" \
  > ".infra/evidence/$STAMP/image-tags.txt"

# Back up the database immediately before the deploy (see BACKUP_RESTORE.md).
# Keep the change ticket, the approved India-region evidence and the env version.
```

Record the previous stamp in the change ticket. An untagged deploy is not rollback-ready.

## 1. Application rollback (preferred)

Create a temporary override that pins the last known-good images:

```bash
PREVIOUS_STAMP=replace-with-last-good-stamp
cat > docker-compose.rollback.yml <<YAML
services:
  api:
    image: gym-saas-api:$PREVIOUS_STAMP
  worker:
    image: gym-saas-worker:$PREVIOUS_STAMP
  admin:
    image: gym-saas-admin:$PREVIOUS_STAMP
  member-pwa:
    image: gym-saas-member-pwa:$PREVIOUS_STAMP
YAML

docker compose --profile prod -f docker-compose.yml -f docker-compose.rollback.yml \
  config --quiet
docker compose --profile prod -f docker-compose.yml -f docker-compose.rollback.yml \
  up -d --no-build api worker admin member-pwa
```

If only the edge is misconfigured, revert just nginx/TLS instead:

```bash
cp infrastructure/docker/nginx/conf.d/tls.conf.example \
   infrastructure/docker/nginx/conf.d/tls.conf.bak
mv infrastructure/docker/nginx/conf.d/tls.conf.bak \
   infrastructure/docker/nginx/conf.d/tls.conf
docker compose --profile prod restart nginx
```

Never remove the `clamav` service or set `CLAMAV_FAIL_CLOSED=false` to make an upload path
work again. If the sidecar is the cause, roll it back to its previous pinned image tag and
verify `clamdscan --stream` before reopening uploads.

## 2. Configuration rollback

```bash
# Restore .env.production / .env.grafana from the secret manager's previous version.
# Re-check residency fields before restarting anything.
grep -E '^(DEPLOYMENT_REGION|DATA_RESIDENCY_|CLAMAV_URL)' .env.production
docker compose --profile prod up -d --force-recreate api worker admin member-pwa grafana
```

## 3. Database migration rollback

Prisma migrations are applied with `prisma migrate deploy`; there is no automatic down path.
**Do not** run `prisma migrate reset`, delete migration folders, or hand-edit applied migrations
on a database with real data.

- Forward-compatible schema change: keep the current schema, roll back application images only.
- Incompatible schema change: restore the pre-deploy backup into a new India-region instance
  using `BACKUP_RESTORE.md` §4, repoint the runtime DB URLs, and restart `api` and `worker`.
- Preserve the failed instance and capture `prisma migrate status` output before changing anything.

```bash
docker compose exec -w /app/apps/api api pnpm exec prisma migrate status \
  | tee ".infra/evidence/$STAMP/migrate-status.txt"
```

## 4. Post-rollback verification and evidence

```bash
curl -fsS "http://127.0.0.1:${HTTP_PORT:-8080}/health" \
  | tee ".infra/evidence/$STAMP/health-after-rollback.json"
docker compose --profile prod ps \
  > ".infra/evidence/$STAMP/ps-after-rollback.txt"
docker inspect --format '{{.State.Health.Status}}' "$(docker compose ps -q clamav)" \
  > ".infra/evidence/$STAMP/clamav-after-rollback.txt"
grep -E '^(DEPLOYMENT_REGION|DATA_RESIDENCY_)' .env.production \
  > ".infra/evidence/$STAMP/residency-after-rollback.txt"
```

Acceptance: API health is `ok`, every app container is healthy/running, ClamAV reports
`healthy`, and residency fields still show an India region. Record the previous stamp, the
reason for rollback and the verifier in the change ticket.
