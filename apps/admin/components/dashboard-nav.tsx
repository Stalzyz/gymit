'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';
import { isTrainerOnlyRole } from '../lib/role-access';
import {
  BadgeIcon,
  CalendarIcon,
  CheckInIcon,
  DumbbellIcon,
  InventoryIcon,
  LeadIcon,
  PlanIcon,
  SettingsIcon,
  UsersIcon,
  WalletIcon,
} from './nav-icons';

type NavItem = { href: string; label: string; icon: ReactNode; permission?: string };
type NavGroup = { label: string; items: NavItem[] };

const TRAINER_GROUPS: NavGroup[] = [
  {
    label: 'Members',
    items: [{ href: '/members', label: 'Members', icon: <UsersIcon /> }],
  },
];

const ADMIN_GROUPS: NavGroup[] = [
  {
    label: 'Members',
    items: [
      { href: '/members', label: 'Members', icon: <UsersIcon />, permission: 'members.view' },
      { href: '/membership-plans', label: 'Plans', icon: <PlanIcon />, permission: 'memberships.view' },
      { href: '/memberships', label: 'Memberships', icon: <BadgeIcon />, permission: 'memberships.view' },
    ],
  },
  {
    label: 'Gyms & Trainers',
    items: [
      { href: '/settings/outlets', label: 'Gyms & Outlets', icon: <PlanIcon />, permission: 'outlets.view' },
      { href: '/fitness/trainers', label: 'Trainers', icon: <DumbbellIcon />, permission: 'trainers.view' },
      { href: '/attendance', label: 'Attendance', icon: <CheckInIcon />, permission: 'attendance.view' },
      { href: '/fitness/classes', label: 'Classes', icon: <CalendarIcon />, permission: 'classes.view' },
    ],
  },
  {
    label: 'Admin',
    items: [
      { href: '/payments', label: 'Payments', icon: <WalletIcon />, permission: 'payments.view' },
      { href: '/finance', label: 'Finance & Expenses', icon: <WalletIcon />, permission: 'finance.view' },
      { href: '/inventory', label: 'Inventory', icon: <InventoryIcon />, permission: 'inventory.view' },
      { href: '/enquiries', label: 'Enquiries', icon: <LeadIcon />, permission: 'enquiries.view' },
      { href: '/settings', label: 'Settings', icon: <SettingsIcon />, permission: 'settings.manage' },
    ],
  },
];

export function isNavActive(pathname: string, href: string): boolean {
  if (pathname === href) return true;
  return pathname.startsWith(`${href}/`);
}

export function DashboardNav({
  onNavigate,
  roleName,
  permissions,
}: {
  onNavigate?: () => void;
  roleName?: string;
  permissions?: readonly string[];
}) {
  const pathname = usePathname();
  const trainerOnly = isTrainerOnlyRole(roleName, permissions);
  const permissionSet = permissions && permissions.length > 0 ? new Set(permissions) : null;
  const groups = trainerOnly
    ? TRAINER_GROUPS
    : ADMIN_GROUPS.map((group) => ({
        ...group,
        items: group.items.filter(
          (item) => !item.permission || !permissionSet || permissionSet.has(item.permission),
        ),
      })).filter((group) => group.items.length > 0);

  const activeHref = groups
    .flatMap((group) => group.items)
    .filter((item) => isNavActive(pathname, item.href))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    <nav aria-label="Operations" className="space-y-6">
      {groups.map((group) => (
        <div key={group.label}>
          <p className="px-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
            {group.label}
          </p>
          <ul className="mt-2 space-y-1">
            {group.items.map((item) => {
              const active = item.href === activeHref;
              return (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    className={`flex min-h-14 items-center gap-2.5 rounded-xl border px-3 py-2 text-sm transition ${
                      active
                        ? 'border-accent/40 bg-accent/10 text-accent'
                        : 'border-transparent text-slate-300 hover:border-white/10 hover:bg-white/5 hover:text-accent'
                    }`}
                  >
                    <span className={active ? 'text-accent' : 'text-slate-400'}>{item.icon}</span>
                    <span>{item.label}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}
