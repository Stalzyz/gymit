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
      <main className="mx-auto max-w-4xl px-6 py-16">
        <p className="text-sm uppercase tracking-[0.2em] text-accent">Gym SaaS</p>
        <h1 className="mt-3 text-4xl font-semibold">Operations platform</h1>
        <p className="mt-4 max-w-2xl text-slate-400">
          Staff sign-in opens the organization-scoped operations dashboard. Sessions are enforced by
          the API; there are no demo records in this UI.
        </p>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Link
            href="/login"
            className="rounded-full border border-accent px-5 py-2 text-sm text-accent hover:bg-accent hover:text-surface"
          >
            Staff sign-in
          </Link>
          <Link
            href="/super-admin/login"
            className="rounded-full border border-white/10 px-5 py-2 text-sm text-slate-300 hover:border-accent hover:text-accent"
          >
            Platform admin sign-in
          </Link>
        </div>

        <section className="mt-10 rounded-2xl border border-white/10 bg-panel p-6">
          <h2 className="text-lg font-medium">API health</h2>
          {health ? (
            <div className="mt-4 space-y-2 text-sm">
              <p>Status: {health.status}</p>
              <p>PostgreSQL: {health.checks.database.ok ? `ok (${health.checks.database.latencyMs} ms)` : 'unavailable'}</p>
              <p>Redis: {health.checks.redis.ok ? `ok (${health.checks.redis.latencyMs} ms)` : 'unavailable'}</p>
              <p>Uptime: {health.uptimeSeconds}s</p>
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
