import type { ExerciseView, Member, WorkoutPlanView } from '@gym-saas/types';
import { messageOf, serverApi } from '../../../../lib/api';
import WorkoutPlanManager from './workout-plan-manager';

export const dynamic = 'force-dynamic';

export default async function WorkoutPlansPage() {
  const api = await serverApi();
  let plans: WorkoutPlanView[] = [];
  let exercises: ExerciseView[] = [];
  let members: Member[] = [];
  const errors: string[] = [];

  try {
    plans = await api.fitness.workoutPlans.list();
  } catch (cause) {
    errors.push(messageOf(cause));
  }
  try {
    exercises = await api.fitness.exercises.list();
  } catch (cause) {
    errors.push(messageOf(cause));
  }
  try {
    members = (await api.members.list({ limit: 100 })).data;
  } catch (cause) {
    errors.push(messageOf(cause));
  }

  return (
    <WorkoutPlanManager
      initialPlans={plans}
      exercises={exercises.map(({ id, name, muscleGroup }) => ({ id, name, muscleGroup }))}
      members={members.map(({ id, name, memberCode }) => ({ id, name, memberCode }))}
      initialError={errors.length ? errors.join(' ') : null}
    />
  );
}
