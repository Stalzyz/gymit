import type { MembershipPlan } from '@gym-saas/types';
import { EmptyState, ErrorState } from '../../../components/state-views';
import { messageOf, serverApi } from '../../../lib/api';
import PlanCreateForm from './plan-create-form';

export const dynamic = 'force-dynamic';

export default async function MembershipPlansPage() {
  const api = await serverApi();
  let plans: MembershipPlan[] = [];
  let error: string | null = null;

  try {
    plans = await api.membershipPlans.list();
  } catch (cause) {
    error = messageOf(cause);
  }

  return (
    <section className="rounded-2xl border border-white/10 bg-panel p-6">
      <PlanCreateForm />
      <h2 className="text-xl font-medium">Membership plans</h2>
      {error ? <ErrorState message={error} /> : null}
      <div className="mt-5 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {plans.map((plan) => (
          <article key={plan.id} className="rounded-xl border border-white/10 p-4">
            <p className="text-sm text-slate-400">{plan.category}</p>
            <h3 className="mt-1 text-lg font-medium">{plan.name}</h3>
            <p className="mt-3 text-2xl font-semibold text-accent">₹{plan.currentVersion.price}</p>
            <p className="mt-1 text-sm text-slate-400">
              {plan.durationMonths} month{plan.durationMonths === 1 ? '' : 's'} · v{plan.currentVersion.version} · {plan.status}
            </p>
          </article>
        ))}
      </div>
      {!error && plans.length === 0 ? (
        <div className="mt-4">
          <EmptyState message="No plans configured yet. Create a plan to enable memberships." />
        </div>
      ) : null}
    </section>
  );
}
