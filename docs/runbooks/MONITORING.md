# Monitoring and alerting runbook

Stack: Prometheus + Alertmanager + Grafana, with a Blackbox exporter for HTTP/TCP probes and
the ClamAV sidecar. All state stays in the India deployment region. Metrics are aggregate-only:
no request bodies, tenant identifiers, secrets or file contents.

## 1. What is collected

| Job | Target | Purpose |
| --- | --- | --- |
| `gym-api-metrics` | `api:3001/metrics` | `http_requests_total`, `http_errors_total`, `http_requests_in_flight`, `health_check_status`, uptime |
| `gym-api-health` | Blackbox → `http://api:3001/health` | HTTP 200 + `"status":"ok"`, probe duration; also drives API dependency gauges |
| `clamav-tcp` | Blackbox → `clamav:3310` | Confirms the INSTREAM port the upload hook uses is reachable |
| `prometheus`, `blackbox-exporter` | self | Scrape health |

`api:3001/metrics` and `api:3001/health` are private to the Compose network; nginx returns 403
for `/metrics` and passes `/health` through for load balancers and operators.

The BullMQ worker deliberately has no HTTP healthcheck. Its process health is visible in
`docker compose ps`; Redis availability and API health are alerted from the API probes.

## 2. Validate configuration before rollout

```bash
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
mkdir -p ".infra/evidence/$STAMP"

docker compose exec prometheus \
  promtool check config /etc/prometheus/prometheus.yml \
  | tee ".infra/evidence/$STAMP/prometheus-config.txt"
docker compose exec prometheus \
  promtool check rules /etc/prometheus/alerts.yml \
  | tee ".infra/evidence/$STAMP/prometheus-rules.txt"
docker compose exec prometheus \
  wget -qO- http://127.0.0.1:9090/api/v1/status/config > /dev/null
```

Both `promtool` commands must report success. After editing either file, reload without a restart:

```bash
curl -fsS -X POST "http://127.0.0.1:${PROMETHEUS_PORT:-9095}/-/reload"
```

## 3. Health, targets and alerts

```bash
curl -fsS "http://127.0.0.1:${PROMETHEUS_PORT:-9095}/-/healthy"
curl -fsS "http://127.0.0.1:${PROMETHEUS_PORT:-9095}/api/v1/targets?state=active" \
  | tee ".infra/evidence/$STAMP/targets.json"
curl -fsS "http://127.0.0.1:${PROMETHEUS_PORT:-9095}/api/v1/alerts" \
  | tee ".infra/evidence/$STAMP/alerts.json"
curl -fsS "http://127.0.0.1:${ALERTMANAGER_PORT:-9096}/api/v2/status" \
  > ".infra/evidence/$STAMP/alertmanager-status.json"
```

Every job in `targets.json` must be `health="up"`. Evidence for a healthy rollout includes the
target list with no down targets and an alert list with no firing critical alerts.

Alert rules (see `infrastructure/docker/prometheus/alerts.yml`):

| Alert | Condition | Severity |
| --- | --- | --- |
| `ApiScrapeDown` | `up{job="gym-api-metrics"} == 0` for 1m | critical |
| `ApiHealthProbeFailing` | `probe_success{job="gym-api-health"} == 0` for 2m | critical |
| `ApiErrorRateHigh` | 5xx/4xx ratio > 5% over 5m | warning |
| `ApiLatencyHigh` | `/health` probe duration > 500 ms for 5m | warning |
| `ApiInFlightSaturation` | in-flight requests > 100 for 5m | warning |
| `RedisUnavailable` / `PostgresUnavailable` | `health_check_status == 0` for 2m | critical |
| `ClamAvUnavailable` | TCP probe to `clamav:3310` fails for 2m | warning |

Escalation: critical → on-call immediately; warning → business-hours triage. A ClamAV alert
means uploads must be failing closed; verify before dismissing it.

## 4. Grafana

```bash
set -a; . ./.env.grafana; set +a
curl -fsS -u "$GF_SECURITY_ADMIN_USER:$GF_SECURITY_ADMIN_PASSWORD" \
  "http://127.0.0.1:${GRAFANA_PORT:-3003}/api/health"
curl -fsS -u "$GF_SECURITY_ADMIN_USER:$GF_SECURITY_ADMIN_PASSWORD" \
  "http://127.0.0.1:${GRAFANA_PORT:-3003}/api/dashboards/uid/gym-saas-overview" \
  > ".infra/evidence/$STAMP/dashboard.json"
```

Datasource and dashboard are provisioned from `infrastructure/docker/grafana/`; do not edit
them in the UI (`editable: false`). The dashboard shows API scrape/health, Postgres, Redis,
ClamAV, error ratio, health latency and in-flight requests. The Prometheus `deployment_region`
external label is `india` and must not be changed to a non-India value.

## 5. Responding to alerts

1. Confirm the alert in Grafana and capture a dashboard screenshot/URL in the incident log.
2. Check `docker compose --profile prod ps` and `docker compose logs --since 15m api`.
3. For dependency alerts, re-run the edge probe:
   `curl -i "http://127.0.0.1:${HTTP_PORT:-8080}/health"`; a `503` confirms degraded.
4. For ClamAV, run the scan verification in `SECURITY_OPERATIONS.md`.
5. Fix forward or follow `ROLLBACK.md`; re-run §2–§3 after the fix and attach evidence.
