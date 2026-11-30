import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import type { ReactNode } from 'react';
import { DashboardNav } from '../../components/dashboard-nav';
import { SignOutButton } from '../../components/session-actions';
import { getStaffSession, safeNext } from '../../lib/staff-session';

export const dynamic = 'force-dynamic';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const session = await getStaffSession();
  if (!session) {
    const requestHeaders = await headers();
    const returnTo = safeNext(requestHeaders.get('x-ui-path') ?? undefined);
    redirect(`/login?${new URLSearchParams({ next: returnTo }).toString()}`);
  }

  const organization = session.organizations[0];

  return (
    <main className="mx-auto max-w-6xl px-6 py-10">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-white/10 pb-6">
        <div>
          <p className="text-sm uppercase tracking-[0.2em] text-accent">Gym SaaS</p>
          <h1 className="mt-2 text-2xl font-semibold">Operations</h1>
          <p className="mt-1 text-xs text-slate-400">
            {organization
              ? `${organization.organizationName} · ${organization.slug}`
              : session.user.email}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <span className="text-xs text-slate-400">{session.user.email}</span>
          <SignOutButton />
        </div>
      </header>

      <div className="mt-5">
        <DashboardNav />
      </div>

      <div className="mt-8">{children}</div>
    </main>
  );
}
