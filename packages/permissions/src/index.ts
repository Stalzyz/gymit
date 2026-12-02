import type { PermissionKey } from '@gym-saas/types';

/** Canonical permission keys. Backend guards and frontend navigation import this list. */
export const PERMISSIONS = [
  'members.view', 'members.create', 'members.update', 'members.delete', 'members.medical_notes.view',
  'memberships.view', 'memberships.manage',
  'payments.view', 'payments.create', 'payments.refund', 'payments.export',
  'attendance.view', 'attendance.checkin', 'attendance.checkout',
  'finance.view', 'finance.export', 'expenses.manage',
  'enquiries.view', 'enquiries.manage', 'crm.assign',
  'staff.view', 'staff.manage', 'roles.manage',
  'trainers.view', 'trainers.manage', 'fitness.view', 'fitness.manage',
  'classes.view', 'classes.manage',
  'inventory.view', 'inventory.manage',
  'order.view', 'order.create', 'order.complete',
  'whatsapp.manage', 'email.manage', 'notifications.view',
  'automation.view', 'automation.manage',
  'reports.view', 'reports.export',
  'settings.manage', 'organizations.view', 'organizations.manage',
  'outlets.view', 'outlets.manage',
  'platform.organizations.read', 'platform.organizations.write',
  'platform.subscriptions.manage', 'platform.audit.read',
] as const satisfies readonly PermissionKey[];

export type KnownPermission = (typeof PERMISSIONS)[number];

const TENANT_PERMISSIONS = PERMISSIONS.filter((key) => !key.startsWith('platform.'));

export const SYSTEM_ROLES = {
  GYM_OWNER: { name: 'Gym Owner', permissions: [...TENANT_PERMISSIONS] },
  GYM_MANAGER: {
    name: 'Gym Manager',
    permissions: TENANT_PERMISSIONS.filter(
      (key) => key !== 'settings.manage' && key !== 'organizations.manage' && key !== 'roles.manage',
    ),
  },
  RECEPTIONIST: {
    name: 'Receptionist',
    permissions: ['organizations.view', 'outlets.view', 'members.view', 'members.create',
      'members.update', 'memberships.view', 'memberships.manage', 'attendance.view',
      'attendance.checkin', 'attendance.checkout', 'payments.view', 'payments.create',
      'enquiries.view', 'enquiries.manage', 'classes.view',
      'inventory.view', 'inventory.manage', 'order.view', 'order.create', 'order.complete'],
  },
  SALES_EXECUTIVE: {
    name: 'Sales Executive',
    permissions: ['organizations.view', 'outlets.view', 'enquiries.view', 'enquiries.manage',
      'crm.assign', 'members.view', 'members.create'],
  },
  TRAINER: {
    name: 'Trainer',
    permissions: ['organizations.view', 'outlets.view', 'members.view', 'trainers.view',
      'fitness.view', 'fitness.manage', 'classes.view', 'classes.manage', 'attendance.view'],
  },
  ACCOUNTANT: {
    name: 'Accountant',
    permissions: ['organizations.view', 'payments.view', 'payments.export', 'finance.view',
      'finance.export', 'expenses.manage', 'reports.view', 'reports.export',
      'inventory.view', 'order.view'],
  },
  MEMBER: {
    name: 'Member',
    permissions: ['organizations.view', 'members.view', 'fitness.view', 'classes.view',
      'notifications.view'],
  },
} as const;

export const hasPermission = (
  granted: ReadonlySet<PermissionKey> | readonly string[],
  required: PermissionKey,
): boolean => Array.from(granted as Iterable<string>).includes(required);
