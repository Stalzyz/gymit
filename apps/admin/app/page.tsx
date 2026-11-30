import { ApiError, createApiClient } from '@gym-saas/api-client';
import type { HealthStatus } from '@gym-saas/types';
import Link from 'next/link';

export const dynamic = 'force-dynamic';

export default async function Home() {
  const api = createApiClient({ baseUrl: process.env.API_BASE_URL ?? 'http://localhost:3001' });
  let health: HealthStatus | null = null;
  let error: string | null = null;

  try {
    health = await api.get<HealthStatus>('/health');
  } catch (cause) {
    error = cause instanceof ApiError ? `${cause.code}: ${cause.message}` : 'Unknown API error';
  }

  return (
    <main className="mx-auto max-w-4xl px-6 py-16">
      <p className="text-sm uppercase tracking-[0.2em] text-accent">Gym SaaS</p>
      <h1 className="mt-3 text-4xl font-semibold">Operations platform</h1>
      <p className="mt-4 max-w-2xl text-slate-400">
        Authentication, organizations, outlets, members, plans, memberships and attendance are
        served by the NestJS API. Every screen uses typed clients and real API data — there are no
        demo records in this UI.
      </p>
      <div className="mt-8 flex flex-wrap gap-3 text-sm">
        <Link href="/members" className="rounded-full border border-white/10 px-4 py-2 hover:border-accent hover:text-accent">
          Members
        </Link>
        <Link href="/membership-plans" className="rounded-full border border-white/10 px-4 py-2 hover:border-accent hover:text-accent">
          Plans
        </Link>
        <Link href="/attendance" className="rounded-full border border-white/10 px-4 py-2 hover:border-accent hover:text-accent">
          Attendance
        </Link>
      </div>

      <section className="mt-10 rounded-2xl border border-white/10 bg-panel p-6">
        <h2 className="text-lg font-medium">API health</h2>
        {health ? (
          <div className="mt-4 space-y-2 text-sm">
            <p>
              Status:{' '}
              <span className={health.status === 'ok' ? 'text-accent' : 'text-amber-400'}>
                {health.status}
              </span>
            </p>
            <p>PostgreSQL: {health.checks.database.ok ? `ok (${health.checks.database.latencyMs} ms)` : 'unavailable'}</p>
            <p>Redis: {health.checks.redis.ok ? `ok (${health.checks.redis.latencyMs} ms)` : 'unavailable'}</p>
            <p>Uptime: {health.uptimeSeconds}s</p>
          </div>
        ) : (
          <p className="mt-4 text-sm text-rose-400">Unable to reach API: {error}</p>
        )}
      </section>
    </main>
  );
}
