import { ApiError, createApiClient } from '@gym-saas/api-client';
import type { HealthStatus } from '@gym-saas/types';
import Link from 'next/link';
import { SignOutButton } from '../components/session-actions';
import { getStaffSession } from '../lib/staff-session';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const session = await getStaffSession();
  const api = createApiClient({ baseUrl: process.env.API_BASE_URL ?? 'http://localhost:3001' });
  let health: HealthStatus | null = null;
  let healthError: string | null = null;

  try {
    health = await api.get<HealthStatus>('/health');
  } catch (cause) {
    healthError = cause instanceof ApiError ? `${cause.code}: ${cause.message}` : 'Unknown API error';
  }

  const degraded =
    !health || health.status !== 'ok' || !health.checks.database.ok || !health.checks.redis.ok;

  if (!session) {
    return (
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6 sm:py-12">
        <header className="flex flex-wrap items-start justify-between gap-6">
          <div className="max-w-2xl">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Gym IT · Operations</p>
            <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">
              One workspace for every gym operation
            </h1>
            <p className="mt-4 text-sm leading-7 text-slate-400 sm:text-base">
              Members, attendance, fitness, finance and automation live behind one
              organization-scoped session. Password sign-in is paused until production readiness is
              signed off, so this overview shows no gym records.
            </p>
          </div>
          <div
            role="status"
            className="rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4 text-sm text-amber-100 sm:max-w-xs"
          >
            <p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-300">
              Sign-in paused
            </p>
            <p className="mt-2 leading-6">
              The server is refusing passwords. You can review the read-only UI preview without a
              session.
            </p>
          </div>
        </header>

        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Link
            href="/preview"
            className="rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-surface transition hover:opacity-90"
          >
            Preview dashboard
          </Link>
          <Link
            href="/login"
            className="rounded-full border border-white/15 px-5 py-2.5 text-sm text-slate-200 transition hover:border-accent hover:text-accent"
          >
            Staff sign-in
          </Link>
          <Link
            href="/super-admin/login"
            className="rounded-full border border-white/10 px-5 py-2.5 text-sm text-slate-400 transition hover:border-accent hover:text-accent"
          >
            Platform admin sign-in
          </Link>
        </div>

        <section aria-label="Audiences" className="mt-10 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
          {[
            {
              title: 'Owner & staff',
              body: 'Organization-scoped operations with permissions for each role and outlet.',
              href: '/login',
              action: 'Staff sign-in',
            },
            {
              title: 'Trainers',
              body: 'Assigned members, classes, workout plans and session schedules.',
              href: '/login',
              action: 'Trainer sign-in',
            },
            {
              title: 'Members',
              body: 'A mobile-first portal for membership, attendance and class booking.',
              href: process.env.MEMBER_WEB_BASE_URL ?? 'http://localhost:3100',
              action: 'Member portal',
            },
            {
              title: 'Platform admin',
              body: 'SaaS controls, subscriptions, audit logs and tenant lifecycle.',
              href: '/super-admin/login',
              action: 'Super Admin sign-in',
            },
          ].map((card) => (
            <article
              key={card.title}
              className="flex flex-col rounded-2xl border border-white/10 bg-panel p-5 transition hover:border-accent/50"
            >
              <h2 className="text-lg font-medium">{card.title}</h2>
              <p className="mt-2 flex-1 text-sm leading-6 text-slate-400">{card.body}</p>
              <Link href={card.href} className="mt-5 text-sm font-medium text-accent hover:underline">
                {card.action} →
              </Link>
            </article>
          ))}
        </section>

        <section className="mt-6 grid gap-4 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="rounded-2xl border border-white/10 bg-panel p-6">
            <h2 className="text-lg font-medium">What the preview shows</h2>
            <ul className="mt-4 grid gap-3 text-sm text-slate-400 sm:grid-cols-2">
              <li>• The three-rail operations layout used after sign-in.</li>
              <li>• Membership, operations, fitness and system sections.</li>
              <li>• Empty states instead of invented records or demo users.</li>
              <li>• Separate paths for staff and platform sessions.</li>
            </ul>
            <p className="mt-5 text-xs text-slate-500">
              The preview never calls a protected API and never sets a session cookie.
            </p>
          </div>

          <div className="rounded-2xl border border-white/10 bg-panel p-6">
            <h2 className="text-lg font-medium">API health</h2>
            {health ? (
              <div className="mt-4 space-y-2 text-sm">
                <p>Status: {health.status}</p>
                <p>
                  PostgreSQL:{' '}
                  {health.checks.database.ok ? `ok (${health.checks.database.latencyMs} ms)` : 'unavailable'}
                </p>
                <p>
                  Redis:{' '}
                  {health.checks.redis.ok ? `ok (${health.checks.redis.latencyMs} ms)` : 'unavailable'}
                </p>
                <p>Uptime: {health.uptimeSeconds}s</p>
              </div>
            ) : (
              <p aria-live="polite" className="mt-4 text-sm text-rose-400">
                Unable to reach API: {healthError}
              </p>
            )}
          </div>
        </section>
      </main>
    );
  }

  const organization = session.organizations[0];

  return (
    <main className="mx-auto max-w-5xl px-6 py-12">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-sm uppercase tracking-[0.2em] text-accent">Gym SaaS</p>
          <h1 className="mt-2 text-3xl font-semibold">Welcome back, {session.user.name}</h1>
          <p className="mt-1 text-sm text-slate-400">
            {organization ? `${organization.organizationName} · ${organization.slug}` : session.user.email}
          </p>
        </div>
        <SignOutButton />
      </header>

      {degraded ? (
        <div role="status" className="mt-6 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-sm text-amber-200">
          Some services are degraded. Existing sessions remain valid, but some screens may be
          unavailable. {healthError ? `Details: ${healthError}` : ''}
        </div>
      ) : null}

      <section className="mt-8 grid gap-4 sm:grid-cols-3">
        {[
          { href: '/members', label: 'Members', description: 'Search records and manage profiles.' },
          { href: '/membership-plans', label: 'Plans', description: 'Review plans and pricing.' },
          { href: '/attendance', label: 'Attendance', description: 'Check-ins, devices and who is inside.' },
        ].map((card) => (
          <Link
            key={card.href}
            href={card.href}
            className="rounded-2xl border border-white/10 bg-panel p-5 transition hover:border-accent"
          >
            <h2 className="text-lg font-medium">{card.label}</h2>
            <p className="mt-2 text-sm text-slate-400">{card.description}</p>
          </Link>
        ))}
      </section>

      <section className="mt-6 rounded-2xl border border-white/10 bg-panel p-6">
        <h2 className="text-lg font-medium">API health</h2>
        {health ? (
          <div className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
            <p>Status: {health.status}</p>
            <p>Uptime: {health.uptimeSeconds}s</p>
            <p>PostgreSQL: {health.checks.database.ok ? `ok (${health.checks.database.latencyMs} ms)` : 'unavailable'}</p>
            <p>Redis: {health.checks.redis.ok ? `ok (${health.checks.redis.latencyMs} ms)` : 'unavailable'}</p>
          </div>
        ) : (
          <p aria-live="polite" className="mt-4 text-sm text-rose-400">
            Unable to reach API: {healthError}
          </p>
        )}
      </section>
    </main>
  );
}
