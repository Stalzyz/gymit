# Backup and restore runbook

Backups are part of the India residency gate: the database dump, object-storage snapshot,
Redis snapshot and monitoring retention must stay in an India region. Never configure a
cross-region replica or DR bucket outside India.

## 1. What is backed up

| Store | Mechanism | Schedule | Retention |
| --- | --- | --- | --- |
| PostgreSQL | `pg_dump -Fc` (logical, consistent) | daily + before each deploy | 30 daily, 12 monthly |
| Object storage | S3 versioning + in-region sync of bucket metadata/objects | daily | 30 daily, 12 monthly |
| Redis | RDB snapshot (`appendonly yes` + `BGSAVE`) | daily | 7 daily |
| Prometheus/Grafana/Alertmanager | named Docker volumes snapshotted with the host volume driver | daily | 14 daily |

Financial rows are immutable after posting; restores must never rewrite history in place.
Restore into a clean instance first, compare, then decide whether a production restore is needed.

## 2. Take a backup

```bash
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p ".infra/backups/$STAMP"

# Logical database dump. Container env supplies the owner credentials.
docker compose exec -T postgres \
  sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' \
  > ".infra/backups/$STAMP/gym_saas.dump"

sha256sum ".infra/backups/$STAMP/gym_saas.dump" \
  > ".infra/backups/$STAMP/gym_saas.dump.sha256"

# Object storage: versioning must be enabled and the bucket must be in India.
aws s3api get-bucket-versioning --bucket "$S3_BUCKET" --region "$S3_REGION" \
  > ".infra/backups/$STAMP/s3-versioning.json"
aws s3api get-bucket-location --bucket "$S3_BUCKET" \
  > ".infra/backups/$STAMP/s3-region.json"

# Redis RDB snapshot.
docker compose exec -T redis redis-cli BGSAVE
docker compose cp "redis:/data/dump.rdb" ".infra/backups/$STAMP/dump.rdb"

# Monitoring state (optional but useful for continuity of dashboards/alerts).
docker run --rm -v "gym-saas_grafana-data:/data" -v "$PWD/.infra/backups/$STAMP:/backup" \
  alpine tar czf /backup/grafana-data.tgz -C /data .
```

Copy the backup set to approved India-region encrypted storage (same region as the source).
Record the checksum and the bucket key in the change ticket. A backup with no checksum or no
region evidence is not acceptable.

## 3. Restore drill (required evidence)

Use a separate Compose project so production volumes are untouched. The drill environment
must keep the India region values but use different passwords and a different host port.

```bash
DRILL=restore-$STAMP
cp .env.production.example ".env.$DRILL"
# Edit .env.$DRILL: POSTGRES_PORT=55433, unique *_PASSWORD values,
# DEPLOYMENT_REGION/DATA_RESIDENCY_* unchanged and still India.

docker compose -p "gym-$DRILL" --env-file ".env.$DRILL" up -d postgres
docker compose -p "gym-$DRILL" exec -T postgres \
  sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --exit-on-error --no-owner' \
  < ".infra/backups/$STAMP/gym_saas.dump"
```

Verify the restored instance with read-only SQL and schema checks:

```bash
docker compose -p "gym-$DRILL" exec -T postgres \
  sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc \
    "SELECT count(*) FROM information_schema.tables WHERE table_schema = '"'"'public'"'"';"'

docker compose -p "gym-$DRILL" exec -T postgres \
  sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc \
    "SELECT count(*) FROM pg_policies WHERE schemaname = '"'"'public'"'"';"'

docker compose -p "gym-$DRILL" exec -T postgres \
  sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc \
    "SELECT rolname, rolbypassrls FROM pg_roles WHERE rolname IN ('"'"'gym_app'"'"','"'"'gym_platform'"'"');"'
```

Expected evidence: the table count matches the source instance, `pg_policies` is non-empty
for tenant tables, `gym_app` has `rolbypassrls = f` and `gym_platform` has `rolbypassrls = t`.
If a full application-level check is needed, point a throwaway API container at the drill DB
with `APP_DATABASE_URL` / `PLATFORM_DATABASE_URL` overrides and run `pnpm db:verify`.

Tear down the drill and record the result:

```bash
docker compose -p "gym-$DRILL" down -v
# Save all output and the checksum comparison in .infra/evidence/<stamp>/restore-drill.log.
```

## 4. Production restore (incident only)

1. Freeze writes at the edge (`docker compose --profile prod stop nginx`) and announce the incident.
2. Re-confirm the India region of the target instance and the backup copy.
3. Restore into a **new** in-region instance using the drill commands above, never over a live DB.
4. Run `prisma:deploy` (no-op when already current), `db:verify` and the post-deploy checks in
   `DEPLOYMENT.md` against the new instance.
5. Repoint `APP_DATABASE_URL` / `PLATFORM_DATABASE_URL` in `.env.production`, restart `api` and
   `worker`, then re-enable nginx. Follow `ROLLBACK.md` if verification fails.
6. Preserve the failed instance for forensics; do not delete it until the incident is closed.

A restore is complete only when application health is green and the evidence log records the
checksum, region, row/policy counts and approver.
