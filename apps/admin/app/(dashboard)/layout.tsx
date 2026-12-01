import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import Link from 'next/link';
import type { CSSProperties, ReactNode } from 'react';
import { DashboardNav } from '../../components/dashboard-nav';
import { SignOutButton, SignOutEverywhereButton } from '../../components/session-actions';
import { serverApi } from '../../lib/api';
import { isTrainerOnlyRole } from '../../lib/role-access';
import { getStaffSession, safeNext } from '../../lib/staff-session';
import { safeBrandTheme } from '../../lib/branding';

export const dynamic = 'force-dynamic';

export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const requestHeaders = await headers();
  const currentPath = safeNext(requestHeaders.get('x-ui-path') ?? undefined);
  const session = await getStaffSession();
  if (!session) {
    redirect(`/login?${new URLSearchParams({ next: currentPath }).toString()}`);
  }

  const organization = session.organizations[0];
  const roleName = organization?.roleName ?? 'Staff';
  const permissions = organization?.permissions ?? [];
  const trainerOnly = isTrainerOnlyRole(roleName, permissions);

  if (trainerOnly && !currentPath.startsWith('/members')) {
    redirect('/members');
  }
  const contextLabel = organization
    ? `${organization.organizationName} · ${organization.slug}`
    : session.user.email;
  const api = await serverApi();
  let details: Awaited<ReturnType<typeof api.organizations.get>> | null = null;
  if (organization) {
    try {
      details = await api.organizations.get(organization.organizationId);
    } catch {
      // A user without organization-view permission keeps the platform fallback theme.
    }
  }
  const theme = safeBrandTheme(
    (details?.settings?.settingsJson as { theme?: unknown } | undefined)?.theme,
  );
  const themeStyle = {
    '--brand-primary': theme.primaryColor,
    '--brand-secondary': theme.secondaryColor,
    '--brand-accent': theme.accentColor,
    '--brand-background': theme.backgroundColor,
    '--brand-surface': theme.surfaceColor,
    '--brand-panel': theme.surfaceColor,
    '--brand-text': theme.textColor,
  } as CSSProperties;

  return (
    <div className="min-h-screen" style={themeStyle}>
      <div className="mx-auto grid max-w-[1600px] gap-4 px-3 py-4 min-[480px]:grid-cols-[168px_minmax(0,1fr)] sm:gap-6 sm:px-6 sm:py-6 md:grid-cols-[220px_minmax(0,1fr)] lg:grid-cols-[224px_minmax(0,1fr)_240px] xl:grid-cols-[248px_minmax(0,1fr)_256px] xl:px-8">
        <aside
          aria-label="Primary navigation"
          className="rounded-2xl border border-white/10 bg-panel p-4 min-[480px]:sticky min-[480px]:top-4 min-[480px]:h-[calc(100vh-2rem)] min-[480px]:overflow-y-auto sm:p-5 sm:min-[480px]:top-6 sm:min-[480px]:h-[calc(100vh-3rem)]"
        >
          <div className="mb-8">
            <p className="text-sm uppercase tracking-[0.2em] text-accent">Gym SaaS</p>
            <p className="mt-1 text-xs text-slate-500">
              {trainerOnly ? 'Trainer · Members' : 'Admin operations'}
            </p>
          </div>
          <DashboardNav roleName={roleName} permissions={permissions} />
        </aside>

        <main className="min-w-0">
          <header className="mb-8 flex flex-wrap items-end justify-between gap-4 border-b border-white/10 pb-5">
            <div>
              <h1 className="text-2xl font-semibold">
                {trainerOnly ? 'Member Details' : 'Operations'}
              </h1>
              <p className="mt-1 text-xs text-slate-400">{contextLabel}</p>
            </div>
            <div className="flex items-center gap-3 lg:hidden">
              <span className="hidden text-xs text-slate-400 sm:inline">{session.user.email}</span>
              <SignOutButton />
            </div>
          </header>
          {children}
        </main>

        <aside aria-label="Account context" className="hidden lg:block">
          <div className="sticky top-6 space-y-4">
            <section className="rounded-2xl border border-white/10 bg-panel p-5">
              <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                Context
              </p>
              <dl className="mt-4 space-y-3 text-sm">
                <div>
                  <dt className="text-xs text-slate-500">Organization</dt>
                  <dd className="mt-0.5 break-words text-slate-200">
                    {organization?.organizationName ?? 'No organization selected'}
                  </dd>
                </div>
                {organization ? (
                  <div>
                    <dt className="text-xs text-slate-500">Slug</dt>
                    <dd className="mt-0.5 font-mono text-xs text-accent">{organization.slug}</dd>
                  </div>
                ) : null}
                <div>
                  <dt className="text-xs text-slate-500">Signed in as</dt>
                  <dd className="mt-0.5 break-words text-slate-200">{session.user.email}</dd>
                </div>
                <div>
                  <dt className="text-xs text-slate-500">Role</dt>
                  <dd className="mt-0.5 text-slate-200">{roleName}</dd>
                </div>
              </dl>
              <div className="mt-5 space-y-3 border-t border-white/10 pt-4">
                <SignOutButton />
                <SignOutEverywhereButton />
              </div>
            </section>

            {!trainerOnly ? (
              <section className="rounded-2xl border border-white/10 bg-panel p-5">
                <p className="text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-500">
                  Shortcuts
                </p>
                <Link
                  href="/super-admin"
                  className="mt-3 flex min-h-11 items-center rounded-xl border border-white/10 px-3 text-sm text-slate-300 transition hover:border-accent hover:text-accent"
                >
                  Platform admin
                </Link>
              </section>
            ) : null}
          </div>
        </aside>
      </div>
    </div>
  );
}
