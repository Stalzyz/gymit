# Upload validation before presign

No S3 presign/upload endpoint exists in the API yet. When one is added it must
import `UploadsModule` and call these services **before** issuing a presigned
PUT URL:

```ts
const validated = this.uploads.validate({ data, contentType, filename });
await this.scanner.assertClean(data, validated.filename);
// only now generate the short-lived, org-scoped presigned URL
```

- `UploadValidationService` enforces the SECURITY.md §6 allowlist: exact magic
  bytes, matching MIME type/extension and a 10 MB limit. File contents and
  bytes are never logged; errors carry stable codes only.
- `ClamAvService` resolves `CLAMAV_URL`. Production uses `tcp://clamav:3310`
  and clamd's native `zINSTREAM` protocol (see
  `docs/runbooks/SECURITY_OPERATIONS.md`); `http(s)://` endpoints use a REST
  adapter (local dev/tests, `CLAMAV_SCAN_URL`). Only an `OK`/`CLEAN` verdict
  permits presign; `FOUND`/`INFECTED`, errors and timeouts fail closed with
  no override switch.

See `upload-validation.service.spec.ts` and `clamav.service.spec.ts` for the
executable gates referenced in `docs/security/AUDIT_EVIDENCE.md`.
