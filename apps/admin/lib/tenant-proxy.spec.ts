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

  it('resolves typed-client paths that include /api/v1', () => {
    expect(
      resolveTenantProxyTarget('/api/tenant/api/v1/members', '', 'http://api:3001'),
    ).toBe('http://api:3001/api/v1/members');

    expect(
      resolveTenantProxyTarget('/api/tenant/api/v1/members/abc/profile', '?x=1', 'http://api:3001'),
    ).toBe('http://api:3001/api/v1/members/abc/profile?x=1');

    expect(
      resolveTenantProxyTarget('/api/tenant/api/v1/organizations/org-1', '', 'http://api:3001'),
    ).toBe('http://api:3001/api/v1/organizations/org-1');

    expect(
      resolveTenantProxyTarget('/api/tenant/api/v1/attendance/check-in', '', 'http://api:3001'),
    ).toBe('http://api:3001/api/v1/attendance/check-in');

    expect(
      resolveTenantProxyTarget('/api/tenant/api/v1/integrations/email', '', 'http://api:3001'),
    ).toBe('http://api:3001/api/v1/integrations/email');

    expect(
      resolveTenantProxyTarget('/api/tenant/api/v1/fitness/trainers/candidates', '', 'http://api:3001'),
    ).toBe('http://api:3001/api/v1/fitness/trainers/candidates');

    expect(
      resolveTenantProxyTarget('/api/tenant/api/v1/inventory/products', '', 'http://api:3001'),
    ).toBe('http://api:3001/api/v1/inventory/products');

    expect(
      resolveTenantProxyTarget('/api/tenant/api/v1/automation/workflows', '', 'http://api:3001'),
    ).toBe('http://api:3001/api/v1/automation/workflows');

    expect(
      resolveTenantProxyTarget('/api/tenant/api/v1/billing/usage', '', 'http://api:3001'),
    ).toBe('http://api:3001/api/v1/billing/usage');

    expect(
      resolveTenantProxyTarget('/api/tenant/api/v1/notifications/send', '', 'http://api:3001'),
    ).toBe('http://api:3001/api/v1/notifications/send');
  });

  it('rejects unknown or platform roots (fail-closed)', () => {
    expect(
      resolveTenantProxyTarget('/api/tenant/super-admin/organizations', '', 'http://api:3001'),
    ).toBeNull();

    expect(
      resolveTenantProxyTarget('/api/tenant/auth/login', '', 'http://api:3001'),
    ).toBeNull();

    expect(
      resolveTenantProxyTarget('/api/tenant/api/v1/super-admin/organizations', '', 'http://api:3001'),
    ).toBeNull();

    expect(
      resolveTenantProxyTarget('/api/tenant/api/v1/auth/login', '', 'http://api:3001'),
    ).toBeNull();

    expect(resolveTenantProxyTarget('/api/tenant/', '', 'http://api:3001')).toBeNull();
    expect(resolveTenantProxyTarget('/api/tenant/api/v1/', '', 'http://api:3001')).toBeNull();
  });
});
