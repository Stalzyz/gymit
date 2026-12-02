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
  'attendance',
  'automation',
  'billing',
  'email',
  'fitness',
  'integrations',
  'inventory',
  'notifications',
  'orders',
  'permissions',
  'whatsapp',
]);

export function resolveTenantProxyTarget(
  pathname: string,
  search: string,
  apiBaseUrl: string,
): string | null {
  // The typed client already prefixes its methods with `/api/v1`, so browser
  // calls arrive as `/api/tenant/api/v1/<root>`. The auth and platform BFFs
  // strip that prefix; this proxy must accept both shapes or every tenant
  // mutation 404s before it reaches NestJS.
  const path = pathname
    .replace(/^\/api\/tenant\/?/, '')
    .replace(/^api\/v1\//, '')
    .split('/')
    .filter(Boolean)
    .join('/');
  const root = path.split('/')[0] ?? '';
  if (!ALLOWED_TENANT_ROOTS.has(root)) return null;
  return `${apiBaseUrl.replace(/\/$/, '')}/api/v1/${path}${search}`;
}
