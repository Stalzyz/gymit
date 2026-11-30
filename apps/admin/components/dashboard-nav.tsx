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
    <nav aria-label="Operations" className="flex flex-wrap gap-x-5 gap-y-2 text-sm">
      {GROUPS.map((group) => (
        <div key={group.label} className="flex items-center gap-1.5">
          <span className="text-[10px] uppercase tracking-[0.16em] text-slate-500">{group.label}</span>
          {group.items.map((item) => {
            const active = item.href === activeHref;
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? 'page' : undefined}
                className={`min-h-11 rounded-full border px-3 py-2 transition ${
                  active
                    ? 'border-accent bg-accent/10 text-accent'
                    : 'border-transparent text-slate-300 hover:border-white/10 hover:text-accent'
                }`}
              >
                {item.label}
              </Link>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
