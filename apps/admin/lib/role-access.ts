const ADMIN_CAPABILITY_PERMISSIONS = [
  'payments.view',
  'settings.manage',
  'outlets.manage',
  'staff.manage',
  'enquiries.view',
  'memberships.manage',
] as const;

export function isTrainerOnlyRole(roleName?: string, permissions?: readonly string[]): boolean {
  if (roleName?.toLowerCase() === 'trainer') return true;
  if (!permissions || permissions.length === 0) return false;
  return !ADMIN_CAPABILITY_PERMISSIONS.some((perm) => permissions.includes(perm));
}
