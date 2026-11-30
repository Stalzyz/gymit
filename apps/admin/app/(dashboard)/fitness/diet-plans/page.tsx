import type { DietPlanView, Member } from '@gym-saas/types';
import { messageOf, serverApi } from '../../../../lib/api';
import DietPlanManager from './diet-plan-manager';

export const dynamic = 'force-dynamic';

export default async function DietPlansPage() {
  const api = await serverApi();
  let plans: DietPlanView[] = [];
  let members: Member[] = [];
  const errors: string[] = [];

  try {
    plans = await api.fitness.dietPlans.list();
  } catch (cause) {
    errors.push(messageOf(cause));
  }
  try {
    members = (await api.members.list({ limit: 100 })).data;
  } catch (cause) {
    errors.push(messageOf(cause));
  }

  return (
    <DietPlanManager
      initialPlans={plans}
      members={members.map(({ id, name, memberCode }) => ({ id, name, memberCode }))}
      initialError={errors.length ? errors.join(' ') : null}
    />
  );
}
