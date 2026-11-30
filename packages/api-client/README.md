# packages/api-client

Typed client for the NestJS `/api/v1` API. It uses cookie credentials, sends
`X-Organization-Id` / `X-Outlet-Id` as server-validated selections, and throws `ApiError`
with the stable API error code and request id.

```ts
const api = createApiClient({ baseUrl: 'http://localhost:3001' });
await api.auth.login({ email, password });
api.setTenant({ organizationId });
await api.outlets.list();
```

`request()` returns the full `{ data, meta }` envelope; `get/post/patch/delete/list` return
the unwrapped `data` and are the preferred methods. `paged()` keeps pagination metadata for
list endpoints. Typed groups exist for auth, organizations, outlets, roles/permissions,
invitations, platform administration, members, membership plans, memberships, attendance,
signed QR and devices.
