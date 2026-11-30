import Link from 'next/link';
import type { ReactNode } from 'react';

const PREVIEW_GROUPS = [
  {
    label: 'Membership',
    items: [
      { label: 'Members', href: '/preview#members' },
      { label: 'Plans', href: '/preview#plans' },
      { label: 'Memberships', href: '/preview#memberships' },
    ],
  },
  {
    label: 'Operations',
    items: [
      { label: 'Attendance', href: '/preview#attendance' },
      { label: 'Inside now', href: '/preview#inside-now' },
      { label: 'Devices', href: '/preview#devices' },
    ],
  },
  {
    label: 'Fitness',
    items: [
      { label: 'Trainers', href: '/preview#trainers' },
      { label: 'Classes', href: '/preview#classes' },
      { label: 'Workout plans', href: '/preview#workout-plans' },
      { label: 'Diet plans', href: '/preview#diet-plans' },
    ],
  },
  {
    label: 'System',
    items: [
      { label: 'Automation', href: '/preview#automation' },
      { label: 'Platform admin', href: '/super-admin/login' },
    ],
  },
];

/**
 * Read-only UI preview. It deliberately lives outside the authenticated
 * dashboard route group: no session is created, no protected API is called and
 * no tenant data is rendered. Sidebar links stay inside the preview except
 * the explicitly labelled platform sign-in path.
 */
export default function PreviewLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen">
      <div className="mx-auto grid max-w-[1600px] gap-4 px-3 py-4 min-[480px]:grid-cols-[168px_minmax(0,1fr)] sm:gap-6 sm:px-6 sm:py-6 md:grid-cols-[220px_minmax(0,1fr)] lg:grid-cols-[224px_minmax(0,1fr)_240px] xl:grid-cols-[248px_minmax(0,1fr)_256px] xl:px-8">
        <aside
          aria-label="Preview navigation"
          className="rounded-2xl border border-white/10 bg-panel p-4 min-[480px]:sticky min-[480px]:top-4 min-[480px]:h-[calc(100vh-2rem)] min-[480px]:overflow-y-auto sm:p-5 sm:min-[480px]:top-6 sm:min-[480px]:h-[calc(100vh-3rem)]"
        >
          <div className="mb-8">
            <p className="text-sm uppercase tracking-[0.2em] text-accent">Gym SaaS</p>
            <p className="mt-1 text-xs text-slate-500">UI preview</p>
          </div>
          <nav aria-label="Preview sections" className="space-y-6">
            {PREVIEW_GROUPS.map((group) => (
              <div key={group.label}>
                <p className="px-3 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                  {group.label}
                </p>
                <ul className="mt-2 space-y-1">
                  {group.items.map((item) => (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        className="flex min-h-11 items-center gap-2.5 rounded-xl border border-transparent px-3 py-2 text-sm text-slate-300 transition hover:border-white/10 hover:bg-white/5 hover:text-accent"
                      >
                        <span
                          aria-hidden="true"
                          className="h-1.5 w-1.5 shrink-0 rounded-full bg-slate-600"
                        />
                        {item.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </nav>
          <Link
            href="/"
            className="mt-8 flex min-h-11 items-center rounded-xl border border-white/10 px-3 text-sm text-slate-300 transition hover:border-accent hover:text-accent"
          >
            ← Operations overview
          </Link>
        </aside>

        <main className="min-w-0">
          <header className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Read-only preview</p>
              <h1 className="mt-2 text-2xl font-semibold">Operations</h1>
              <p className="mt-1 text-xs text-slate-400">No session · no organization · no tenant data</p>
            </div>
            <Link
              href="/login"
              className="rounded-full border border-accent px-4 py-2 text-sm text-accent transition hover:bg-accent hover:text-surface"
            >
              Staff sign-in
            </Link>
          </header>
          <div
            role="status"
            className="mb-6 rounded-xl border border-amber-400/40 bg-amber-400/10 px-4 py-3 text-sm text-amber-100"
          >
            This is a UI-only preview. Nothing here is authenticated, and no gym records are loaded.
            Sidebar items jump to preview sections; protected pages still require a real session.
          </div>
          {children}
        </main>

        <aside aria-label="Preview context" className="hidden lg:block">
          <div className="sticky top-6 space-y-4">
            <section className="rounded-2xl border border-white/10 bg-panel p-5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                Context
              </p>
              <dl className="mt-4 space-y-3 text-sm">
                <div>
                  <dt className="text-xs text-slate-500">Organization</dt>
                  <dd className="mt-0.5 text-slate-300">No organization selected</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Signed in as</dt>
                  <dd className="mt-0.5 text-slate-300">Nobody — preview only</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Permissions</dt>
                  <dd className="mt-0.5 text-slate-300">None requested</dd>
                </div>
              </dl>
            </section>

            <section className="rounded-2xl border border-white/10 bg-panel p-5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                Next steps
              </p>
              <Link
                href="/login"
                className="mt-3 flex min-h-11 items-center rounded-xl border border-white/10 px-3 text-sm text-slate-300 transition hover:border-accent hover:text-accent"
              >
                Staff sign-in
              </Link>
              <Link
                href="/super-admin/login"
                className="mt-2 flex min-h-11 items-center rounded-xl border border-white/10 px-3 text-sm text-slate-300 transition hover:border-accent hover:text-accent"
              >
                Platform sign-in
              </Link>
            </section>
          </div>
        </aside>
      </div>
    </div>
  );
}
