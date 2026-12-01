import { describe, expect, it } from 'vitest';
import { resolveTenantProxyTarget } from './tenant-proxy';

describe('resolveTenantProxyTarget', () => {
  it('resolves allowed tenant API roots with query strings', () => {
    expect(
      resolveTenantProxyTarget('/api/tenant/payments', '?limit=50', 'http://localhost:3001/'),
    ).toBe('http://localhost:3001/api/v1/payments?limit=50');

    expect(
      resolveTenantProxyTarget('/api/tenant/enquiries/123', '', 'http://api:3001'),
    ).toBe('http://api:3001/api/v1/enquiries/123');

    expect(
      resolveTenantProxyTarget('/api/tenant/finance/overview', '', 'http://api:3001'),
    ).toBe('http://api:3001/api/v1/finance/overview');
  });

  it('rejects unknown or platform roots (fail-closed)', () => {
    expect(
      resolveTenantProxyTarget('/api/tenant/super-admin/organizations', '', 'http://api:3001'),
    ).toBeNull();

    expect(
      resolveTenantProxyTarget('/api/tenant/auth/login', '', 'http://api:3001'),
    ).toBeNull();

    expect(resolveTenantProxyTarget('/api/tenant/', '', 'http://api:3001')).toBeNull();
  });
});
