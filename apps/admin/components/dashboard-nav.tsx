'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

type NavItem = { href: string; label: string };
type NavGroup = { label: string; items: NavItem[] };

const GROUPS: NavGroup[] = [
  {
    label: 'Membership',
    items: [
      { href: '/members', label: 'Members' },
      { href: '/membership-plans', label: 'Plans' },
      { href: '/memberships', label: 'Memberships' },
    ],
  },
  {
    label: 'Operations',
    items: [
      { href: '/attendance', label: 'Attendance' },
      { href: '/attendance/inside', label: 'Inside now' },
      { href: '/attendance/devices', label: 'Devices' },
    ],
  },
  {
    label: 'Fitness',
    items: [
      { href: '/fitness/trainers', label: 'Trainers' },
      { href: '/fitness/classes', label: 'Classes' },
      { href: '/fitness/workout-plans', label: 'Workout plans' },
      { href: '/fitness/diet-plans', label: 'Diet plans' },
    ],
  },
  {
    label: 'System',
    items: [
      { href: '/automation', label: 'Automation' },
      { href: '/super-admin', label: 'Platform admin' },
    ],
  },
  {
    label: 'Settings',
    items: [
      { href: '/settings', label: 'Organization settings' },
      { href: '/settings/outlets', label: 'Outlets' },
      { href: '/fitness/trainers', label: 'Team invitations' },
    ],
  },
];

function isActive(pathname: string, href: string): boolean {
  if (pathname === href) return true;
  // A child route should highlight its parent only for real path segments.
  return pathname.startsWith(`${href}/`);
}

export function DashboardNav() {
  const pathname = usePathname();
  // Longest href wins so /attendance/devices does not also mark /attendance.
  const activeHref = GROUPS.flatMap((group) => group.items)
    .filter((item) => isActive(pathname, item.href))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href;

  return (
    <nav aria-label="Operations" className="space-y-6">
      {GROUPS.map((group) => (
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
                    aria-current={active ? 'page' : undefined}
                    className={`flex min-h-11 items-center gap-2.5 rounded-xl border px-3 py-2 text-sm transition ${
                      active
                        ? 'border-accent/40 bg-accent/10 text-accent'
                        : 'border-transparent text-slate-300 hover:border-white/10 hover:bg-white/5 hover:text-accent'
                    }`}
                  >
                    <span
                      aria-hidden="true"
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${active ? 'bg-accent' : 'bg-slate-600'}`}
                    />
                    {item.label}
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
