import type { Membership } from '@gym-saas/types';
import { EmptyState, ErrorState } from '../../../components/state-views';
import { messageOf, serverApi } from '../../../lib/api';

export const dynamic = 'force-dynamic';

export default async function MembershipsPage() {
  const api = await serverApi();
  let memberships: Membership[] = [];
  let error: string | null = null;
  let total = 0;

  try {
    const page = await api.memberships.list({ limit: 100 });
    memberships = page.data;
    total = page.meta?.total ?? page.data.length;
  } catch (cause) {
    error = messageOf(cause);
  }

  return (
    <section className="rounded-2xl border border-white/10 bg-panel p-6">
      <div className="flex items-baseline justify-between">
        <h2 className="text-xl font-medium">Memberships</h2>
        <p className="text-sm text-slate-400">{total} total</p>
      </div>
      {error ? <ErrorState message={error} /> : null}
      <table className="mt-5 w-full text-left text-sm">
        <thead className="text-slate-400">
          <tr>
            <th className="py-2">Member</th>
            <th>Status</th>
            <th>Start</th>
            <th>Expiry</th>
            <th>Days left</th>
          </tr>
        </thead>
        <tbody>
          {memberships.map((membership) => (
            <tr key={membership.id} className="border-t border-white/5">
              <td className="py-2 font-mono text-xs">{membership.memberId.slice(0, 8)}</td>
              <td>{membership.status}</td>
              <td>{membership.startDate}</td>
              <td>{membership.expiryDate}</td>
              <td>{membership.daysRemaining}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!error && memberships.length === 0 ? (
        <div className="mt-4">
          <EmptyState message="No memberships recorded yet. Assign a plan to a member to see it here." />
        </div>
      ) : null}
    </section>
  );
}
