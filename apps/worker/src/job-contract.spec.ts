import { describe, expect, it } from 'vitest';
import { hasTenantScope } from './job-contract';

describe('hasTenantScope', () => {
  it('accepts a job carrying an organization id', () => {
    expect(hasTenantScope({ organizationId: 'org-1', eventId: 'evt-1' })).toBe(true);
  });

  it('rejects jobs without a tenant or with an empty tenant', () => {
    expect(hasTenantScope({ eventId: 'evt-1' })).toBe(false);
    expect(hasTenantScope({ organizationId: '' })).toBe(false);
    expect(hasTenantScope(null)).toBe(false);
  });
});
