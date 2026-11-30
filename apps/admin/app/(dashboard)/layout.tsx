import Link from 'next/link';
import type { ReactNode } from 'react';

const navigation = [
  { href: '/members', label: 'Members' },
  { href: '/membership-plans', label: 'Plans' },
  { href: '/memberships', label: 'Memberships' },
  { href: '/attendance', label: 'Attendance' },
  { href: '/attendance/inside', label: 'Inside now' },
  { href: '/attendance/devices', label: 'Devices' },
  { href: '/fitness/trainers', label: 'Trainers' },
  { href: '/fitness/classes', label: 'Classes' },
  { href: '/fitness/workout-plans', label: 'Workout plans' },
  { href: '/fitness/diet-plans', label: 'Diet plans' },
  { href: '/automation', label: 'Automation' },
  { href: '/super-admin', label: 'Platform admin' },
];

export default function DashboardLayout({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm uppercase tracking-[0.2em] text-accent">Gym SaaS</p>
          <h1 className="mt-2 text-3xl font-semibold">Operations</h1>
        </div>
        <nav className="flex flex-wrap gap-3 text-sm">
          {navigation.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="rounded-full border border-white/10 px-4 py-2 text-slate-300 hover:border-accent hover:text-accent"
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </header>
      <div className="mt-8">{children}</div>
    </main>
  );
}
