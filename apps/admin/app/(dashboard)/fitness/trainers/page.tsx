import type { Member, Outlet, TrainerCandidateView, TrainerView } from '@gym-saas/types';
import { messageOf, serverApi } from '../../../../lib/api';
import TrainerBuilder from './trainer-builder';
import InviteTeamForm from './invite-team-form';

export const dynamic = 'force-dynamic';

export default async function TrainersPage() {
  const api = await serverApi();
  let trainers: TrainerView[] = [];
  let candidates: TrainerCandidateView[] = [];
  let outlets: Outlet[] = [];
  let members: Member[] = [];
  const errors: string[] = [];

  try {
    trainers = await api.fitness.trainers.list();
  } catch (cause) {
    errors.push(messageOf(cause));
  }
  try {
    candidates = await api.fitness.trainers.candidates();
  } catch (cause) {
    errors.push(messageOf(cause));
  }
  try {
    outlets = await api.outlets.list();
  } catch (cause) {
    errors.push(messageOf(cause));
  }
  try {
    members = (await api.members.list({ limit: 100 })).data;
  } catch (cause) {
    errors.push(messageOf(cause));
  }

  return (
    <>
      <InviteTeamForm />
      <TrainerBuilder
        initialTrainers={trainers}
        initialCandidates={candidates}
        outlets={outlets}
        members={members.map(({ id, name, memberCode }) => ({ id, name, memberCode }))}
        initialError={errors.length ? errors.join(' ') : null}
      />
    </>
  );
}
