import type { FitnessClassView, Member, Outlet, TrainerView } from '@gym-saas/types';
import { messageOf, serverApi } from '../../../../lib/api';
import ClassManager from './class-manager';

export const dynamic = 'force-dynamic';

export default async function ClassesPage() {
  const api = await serverApi();
  let classes: FitnessClassView[] = [];
  let outlets: Outlet[] = [];
  let trainers: TrainerView[] = [];
  let members: Member[] = [];
  const errors: string[] = [];

  try {
    classes = await api.fitness.classes.list();
  } catch (cause) {
    errors.push(messageOf(cause));
  }
  try {
    outlets = await api.outlets.list();
  } catch (cause) {
    errors.push(messageOf(cause));
  }
  try {
    trainers = await api.fitness.trainers.list();
  } catch (cause) {
    errors.push(messageOf(cause));
  }
  try {
    members = (await api.members.list({ limit: 100 })).data;
  } catch (cause) {
    errors.push(messageOf(cause));
  }

  return (
    <ClassManager
      initialClasses={classes}
      outlets={outlets.map(({ id, name }) => ({ id, name }))}
      trainers={trainers.map(({ id, name }) => ({ id, name }))}
      members={members.map(({ id, name, memberCode }) => ({ id, name, memberCode }))}
      initialError={errors.length ? errors.join(' ') : null}
    />
  );
}
