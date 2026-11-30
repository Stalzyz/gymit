# ClamAV sidecar and the API scan hook

Production uses the `clamav` service in `docker-compose.yml` (profile `prod`). It is a
sidecar of the API, on the same private Compose network, not a public endpoint. The
host port is bound to `127.0.0.1` only for operator verification.

## Endpoint contract

| Name | Production value | Meaning |
| --- | --- | --- |
| `CLAMAV_URL` | `tcp://clamav:3310` | Endpoint the API upload scan hook resolves from its environment. |
| `CLAMAV_SCAN_TIMEOUT_MS` | `5000` | Per-scan timeout; the hook must fail closed on timeout. |
| `CLAMAV_FAIL_CLOSED` | `true` | Reject/quarantine the object when clamd is unavailable or errors. |
| `UPLOAD_MAX_BYTES` | `10485760` | 10 MB application limit; nginx allows 12 MB for framing. |

`clamd` speaks the native ClamAV protocol, not HTTP. The hook contract is:

1. Connect to `clamav:3310` over TCP inside the Compose network.
2. Send `zINSTREAM\0`, then the file bytes in chunks, then a zero-length chunk.
3. Accept only the `OK` reply. `FOUND`, an error reply, a timeout, or a
   connection failure must fail closed (no object becomes visible to tenants).
4. Log only the scan result and a correlation id — never file contents.

No application code is changed by the deployment work in this directory. The sidecar,
its configuration, the environment wiring and the verification commands below are
the deployment half of the hook. When the application hook is added, it consumes
`CLAMAV_URL` unchanged; no image or Compose edit is required.

## Configuration

`docker-compose.yml` sets `CLAMD_CONF_*` variables on the official image so the
image's other defaults stay intact. `clamd.conf.example` is the equivalent config
for a standalone daemon and documents the effective values. Signature updates run
in-container via `freshclam` (`FRESHCLAM_CONF_Checks=12`) into the persistent
`clamav-data` volume.

## Operator verification

```bash
docker compose --profile prod ps clamav
docker inspect --format '{{.State.Health.Status}}' "$(docker compose ps -q clamav)"
docker compose exec clamav clamdscan --version
printf 'clean test payload' > /tmp/gym-clamav-clean.txt
docker compose exec -T clamav clamdscan --stream --no-summary - < /tmp/gym-clamav-clean.txt
```

The last command must report `OK` (exit 0). A `FOUND`/error result or an unhealthy
container blocks promotion; see `docs/runbooks/SECURITY_OPERATIONS.md`.
