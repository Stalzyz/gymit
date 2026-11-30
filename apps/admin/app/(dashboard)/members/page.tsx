import type { Member } from '@gym-saas/types';
import { EmptyState, ErrorState } from '../../../components/state-views';
import { messageOf, serverApi } from '../../../lib/api';
import MemberCreateForm from './member-create-form';

export const dynamic = 'force-dynamic';

export default async function MembersPage() {
  const api = await serverApi();
  let members: Member[] = [];
  let error: string | null = null;
  let total = 0;

  try {
    const page = await api.members.list({ limit: 100 });
    members = page.data;
    total = page.meta?.total ?? page.data.length;
  } catch (cause) {
    error = messageOf(cause);
  }

  return (
    <section className="rounded-2xl border border-white/10 bg-panel p-6">
      <MemberCreateForm />
      <div className="flex items-baseline justify-between">
        <h2 className="text-xl font-medium">Members</h2>
        <p className="text-sm text-slate-400">{total} total</p>
      </div>
      {error ? <ErrorState message={error} /> : null}
      <table className="mt-5 w-full text-left text-sm">
        <thead className="text-slate-400">
          <tr>
            <th className="py-2">Code</th>
            <th>Name</th>
            <th>Phone</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {members.map((member) => (
            <tr key={member.id} className="border-t border-white/5">
              <td className="py-2 font-mono text-xs text-accent">{member.memberCode}</td>
              <td>{member.name}</td>
              <td>{member.phone}</td>
              <td>{member.status}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!error && members.length === 0 ? (
        <div className="mt-4">
          <EmptyState message="No members yet in this organization. Invite staff or members through the API to get started." />
        </div>
      ) : null}
    </section>
  );
}
