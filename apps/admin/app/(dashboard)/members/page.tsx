import type { Member, Outlet } from '@gym-saas/types';
import { EmptyState, ErrorState } from '../../../components/state-views';
import { messageOf, serverApi } from '../../../lib/api';
import { getStaffSession } from '../../../lib/staff-session';
import MemberCreateForm from './member-create-form';

export const dynamic = 'force-dynamic';

export default async function MembersPage() {
  const [api, session] = await Promise.all([serverApi(), getStaffSession()]);
  const permissions = session?.organizations[0]?.permissions ?? [];
  const canCreateMember = permissions.length === 0 || permissions.includes('members.create');
  let members: Member[] = [];
  let outlets: Outlet[] = [];
  let error: string | null = null;
  let total = 0;

  try {
    const [page, outletList] = await Promise.all([
      api.members.list({ limit: 100 }),
      canCreateMember ? api.outlets.list().catch(() => []) : Promise.resolve([]),
    ]);
    members = page.data;
    total = page.meta?.total ?? page.data.length;
    outlets = outletList;
  } catch (cause) {
    error = messageOf(cause);
  }

  const suggestedCode = `GM-${String(total + 1).padStart(4, '0')}`;

  return (
    <section className="rounded-2xl border border-white/10 bg-panel p-6">
      {canCreateMember ? (
        <MemberCreateForm
          suggestedCode={suggestedCode}
          outlets={outlets.map(({ id, name, code }) => ({ id, name, code }))}
        />
      ) : null}
      <div className="flex items-baseline justify-between">
        <h2 className="text-xl font-medium">Members</h2>
        <p className="text-sm text-slate-400">{total} total</p>
      </div>
      {error ? <ErrorState message={error} /> : null}
      <div className="overflow-x-auto md:overflow-visible">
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
      </div>
      {!error && members.length === 0 ? (
        <div className="mt-4">
          <EmptyState message="No members yet in this organization. Invite staff or members through the API to get started." />
        </div>
      ) : null}
    </section>
  );
}
