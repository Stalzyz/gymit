import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from './index';

const jsonResponse = (body: unknown, status = 200, ok = true) => ({
  ok,
  status,
  json: async () => body,
});

describe('createApiClient', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('unwraps the data envelope and sends tenant selection headers', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      jsonResponse({ data: { id: 'outlet-1' }, meta: { requestId: 'r1' } }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const api = createApiClient({
      baseUrl: 'http://localhost:3001/',
      organizationId: '11111111-1111-1111-1111-111111111111',
      outletId: '22222222-2222-2222-2222-222222222222',
    });
    const outlet = await api.get<{ id: string }>('/api/v1/outlets/1');

    expect(outlet).toEqual({ id: 'outlet-1' });
    const [, init] = fetchMock.mock.calls[0]!;
    const headers = init?.headers as Headers;
    expect(headers.get('X-Organization-Id')).toBe('11111111-1111-1111-1111-111111111111');
    expect(headers.get('X-Outlet-Id')).toBe('22222222-2222-2222-2222-222222222222');
  });

  it('throws a typed ApiError with the stable code and request id', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse(
          { error: { code: 'OUTLET_ACCESS_DENIED', message: 'Not allowed', requestId: 'r2' } },
          403,
          false,
        ),
      ),
    );

    const api = createApiClient({ baseUrl: 'http://localhost:3001' });
    await expect(api.outlets.list()).rejects.toMatchObject({
      name: 'ApiError',
      status: 403,
      code: 'OUTLET_ACCESS_DENIED',
      requestId: 'r2',
    } satisfies Partial<ApiError>);
  });

  it('updates client tenant selection after a successful switch', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      jsonResponse({ data: { organizationId: '33333333-3333-3333-3333-333333333333' } }),
    );
    vi.stubGlobal('fetch', fetchMock);

    const api = createApiClient({ baseUrl: 'http://localhost:3001' });
    await api.auth.switchOrganization({
      organizationId: '33333333-3333-3333-3333-333333333333',
    });
    await api.outlets.list();

    const headers = fetchMock.mock.calls[1]?.[1]?.headers as Headers;
    expect(headers.get('X-Organization-Id')).toBe('33333333-3333-3333-3333-333333333333');
  });

  it('exposes typed Phase 2 groups with the documented routes', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      jsonResponse({ data: [], meta: { page: 1, limit: 20, total: 0, totalPages: 0 } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createApiClient({ baseUrl: 'http://localhost:3001' });
    const id = '44444444-4444-4444-4444-444444444444';

    const page = await api.members.list({ search: 'Asha', status: 'ACTIVE' });
    expect(page.meta?.total).toBe(0);
    await api.memberships.activate(id);
    await api.attendance.qr.verify('a-signed-token');
    await api.attendance.devices.test(id);

    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      'http://localhost:3001/api/v1/members?search=Asha&status=ACTIVE',
    );
    expect(fetchMock.mock.calls[1]?.[1]?.method).toBe('POST');
    expect(fetchMock.mock.calls[1]?.[0]).toBe(`http://localhost:3001/api/v1/memberships/${id}/activate`);
    expect(fetchMock.mock.calls[2]?.[0]).toBe('http://localhost:3001/api/v1/attendance/qr/verify');
    expect(fetchMock.mock.calls[3]?.[0]).toBe(`http://localhost:3001/api/v1/attendance/devices/${id}/test`);
  });

  it('exposes typed Phase 8 platform, billing and MFA routes', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      jsonResponse({ data: [] }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createApiClient({ baseUrl: 'http://localhost:3001' });
    const orgId = '55555555-5555-4555-8555-555555555555';
    const planId = '66666666-6666-4666-8666-666666666666';

    await api.platform.login({ email: 'admin@example.invalid', password: 'pw', code: '123456' });
    await api.platform.organizations({ search: 'Gym', status: 'TRIAL' });
    await api.platform.billing.plans();
    await api.platform.billing.createPlan({
      name: 'Growth',
      priceMonthly: 999,
      featuresJson: ['fitness'],
      limitsJson: { members: 100 },
    });
    await api.platform.billing.checkout(planId, { interval: 'QUARTERLY' });
    await api.platform.billing.invoices({ organizationId: orgId });
    await api.platform.billing.recordUsage({ organizationId: orgId, metric: 'members', quantity: 3 });
    await api.billing.invoices();
    await api.billing.mfa.setup();
    await api.billing.mfa.enable('123456');

    const urls = fetchMock.mock.calls.map(([url]) => url);
    expect(urls[0]).toBe('http://localhost:3001/api/v1/super-admin/login');
    expect(JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string)).toMatchObject({ code: '123456' });
    expect(urls[1]).toBe(
      'http://localhost:3001/api/v1/super-admin/organizations?search=Gym&status=TRIAL',
    );
    expect(urls[2]).toBe('http://localhost:3001/api/v1/super-admin/plans');
    expect(fetchMock.mock.calls[3]?.[1]?.method).toBe('POST');
    expect(urls[4]).toBe(`http://localhost:3001/api/v1/super-admin/subscriptions/${planId}/checkout`);
    expect(urls[5]).toBe(
      `http://localhost:3001/api/v1/super-admin/invoices?organizationId=${orgId}`,
    );
    expect(urls[6]).toBe('http://localhost:3001/api/v1/super-admin/usage');
    expect(urls[7]).toBe('http://localhost:3001/api/v1/billing/invoices');
    expect(urls[8]).toBe('http://localhost:3001/api/v1/auth/mfa/setup');
    expect(urls[9]).toBe('http://localhost:3001/api/v1/auth/mfa/enable');
  });

  it('exposes self-service session revocation routes', async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) =>
      jsonResponse({ data: { loggedOutAll: true } }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const api = createApiClient({ baseUrl: 'http://localhost:3001' });

    await api.auth.logoutAll();
    await api.platform.logout();

    const calls = fetchMock.mock.calls;
    expect(calls[0]?.[0]).toBe('http://localhost:3001/api/v1/auth/logout-all');
    expect(calls[0]?.[1]?.method).toBe('POST');
    expect(calls[1]?.[0]).toBe('http://localhost:3001/api/v1/super-admin/logout');
    expect(calls[1]?.[1]?.method).toBe('POST');
  });
});
