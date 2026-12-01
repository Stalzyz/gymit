export const ALLOWED_TENANT_ROOTS = new Set([
  'members',
  'membership-plans',
  'memberships',
  'invitations',
  'roles',
  'payments',
  'invoices',
  'enquiries',
  'crm',
  'lead-sources',
  'trials',
  'finance',
  'expenses',
  'expense-categories',
  'organizations',
  'outlets',
]);

export function resolveTenantProxyTarget(
  pathname: string,
  search: string,
  apiBaseUrl: string,
): string | null {
  const path = pathname
    .replace(/^\/api\/tenant\//, '')
    .split('/')
    .filter(Boolean)
    .join('/');
  const root = path.split('/')[0] ?? '';
  if (!ALLOWED_TENANT_ROOTS.has(root)) return null;
  return `${apiBaseUrl.replace(/\/$/, '')}/api/v1/${path}${search}`;
}
