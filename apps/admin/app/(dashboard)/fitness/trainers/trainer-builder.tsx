'use client';

import { createApiClient, type ApiClient, type CreateTrainerSessionRequest } from '@gym-saas/api-client';
import type {
  CreateTrainerInput,
  TrainerAvailabilityView,
  TrainerAssignmentView,
  TrainerCandidateView,
  TrainerSessionView,
  TrainerView,
} from '@gym-saas/types';
import { useMemo, useState, type ReactNode } from 'react';

type TrainerBuilderProps = {
  initialTrainers: TrainerView[];
  initialCandidates: TrainerCandidateView[];
  outlets: Array<{ id: string; name: string }>;
  members: Array<{ id: string; name: string; memberCode: string }>;
  initialError: string | null;
};

const fieldClass = 'mt-1 w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm text-slate-100';
const buttonClass = 'rounded-lg border border-accent px-3 py-2 text-sm text-accent hover:bg-accent/10';
const key = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

const firstAvailableCandidate = (
  candidates: TrainerCandidateView[],
  outletId: string,
): string =>
  candidates.find((candidate) => !candidate.trainerOutletIds.includes(outletId))
    ?.organizationUserId ?? '';

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm text-slate-300">
      <span className="mb-1 block text-xs uppercase tracking-widest text-slate-400">{label}</span>
      {children}
    </label>
  );
}

export default function TrainerBuilder({
  initialTrainers, initialCandidates, outlets, members, initialError,
}: TrainerBuilderProps) {
  const api = useMemo<ApiClient>(() => createApiClient({ baseUrl: '' }), []);
  const [trainers, setTrainers] = useState(initialTrainers);
  const [selectedId, setSelectedId] = useState<string | null>(initialTrainers[0]?.id ?? null);
  const [availability, setAvailability] = useState<TrainerAvailabilityView[]>([]);
  const [assignments, setAssignments] = useState<TrainerAssignmentView[]>([]);
  const [sessions, setSessions] = useState<TrainerSessionView[]>([]);
  const [error, setError] = useState<string | null>(initialError);
  const [notice, setNotice] = useState<string | null>(null);

  const [candidates, setCandidates] = useState(initialCandidates);
  const [orgUserId, setOrgUserId] = useState(() =>
    firstAvailableCandidate(initialCandidates, outlets[0]?.id ?? ''),
  );
  const [newOutletId, setNewOutletId] = useState(outlets[0]?.id ?? '');
  const [specialization, setSpecialization] = useState('');
  const [bio, setBio] = useState('');
  const [certifications, setCertifications] = useState('');
  const [dayOfWeek, setDayOfWeek] = useState('1');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('17:00');
  const [assignmentMemberId, setAssignmentMemberId] = useState(members[0]?.id ?? '');
  const [assignmentEndsAt, setAssignmentEndsAt] = useState('');
  const [sessionMemberId, setSessionMemberId] = useState('');
  const [sessionTitle, setSessionTitle] = useState('Personal training');
  const [sessionWhen, setSessionWhen] = useState('');
  const [sessionMinutes, setSessionMinutes] = useState('60');

  const selected = trainers.find((trainer) => trainer.id === selectedId) ?? null;
  const selectedCandidate = candidates.find(
    (candidate) => candidate.organizationUserId === orgUserId,
  );
  const selectedCandidateIsTrainer = selectedCandidate?.trainerOutletIds.includes(newOutletId) ?? false;

  const run = async (fn: () => Promise<void>, success: string): Promise<void> => {
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(success);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Fitness request failed');
    }
  };

  const loadDetails = async (trainerId: string): Promise<void> => {
    const [slots, assigned, scheduled] = await Promise.all([
      api.fitness.trainers.availability.list(trainerId),
      api.fitness.trainers.assignments.list(trainerId),
      api.fitness.sessions.list({ trainerId }),
    ]);
    setAvailability(slots);
    setAssignments(assigned);
    setSessions(scheduled);
  };

  const choose = (trainerId: string): void => {
    setSelectedId(trainerId);
    void run(() => loadDetails(trainerId), 'Trainer detail loaded.');
  };

  const createTrainer = (): void => {
    void run(async () => {
      if (!orgUserId || !newOutletId) {
        throw new Error('Choose a staff member and an outlet.');
      }
      if (selectedCandidateIsTrainer) {
        throw new Error('That staff member is already a trainer at the selected outlet.');
      }
      const input: CreateTrainerInput = {
        organizationUserId: orgUserId,
        outletId: newOutletId,
        specialization: specialization.trim() || null,
        bio: bio.trim() || null,
        certifications: certifications.split(',').map((item) => item.trim()).filter(Boolean),
      };
      const created = await api.fitness.trainers.create(input);
      setTrainers((current) => [created, ...current]);
      setSelectedId(created.id);
      const refreshed = await api.fitness.trainers.candidates();
      setCandidates(refreshed);
      setOrgUserId(firstAvailableCandidate(refreshed, newOutletId));
      await loadDetails(created.id);
    }, 'Trainer created.');
  };

  const saveAvailability = (): void => {
    if (!selected) return;
    void run(async () => {
      const slot = await api.fitness.trainers.availability.create(selected.id, {
        dayOfWeek: Number(dayOfWeek),
        startTime,
        endTime,
      });
      setAvailability((current) => [slot, ...current]);
    }, 'Availability added.');
  };

  const removeAvailability = (id: string): void => {
    if (!selected) return;
    void run(async () => {
      await api.fitness.trainers.availability.delete(id);
      setAvailability((current) => current.filter((slot) => slot.id !== id));
    }, 'Availability removed.');
  };

  const assignMember = (): void => {
    if (!selected) return;
    void run(async () => {
      if (!assignmentMemberId) throw new Error('Choose a member to assign.');
      const assignment = await api.fitness.trainers.assignments.create(selected.id, {
        memberId: assignmentMemberId,
        endsAt: assignmentEndsAt ? new Date(assignmentEndsAt).toISOString() : null,
      });
      setAssignments((current) => [assignment, ...current]);
    }, 'Member assigned.');
  };

  const removeAssignment = (id: string): void => {
    if (!selected) return;
    void run(async () => {
      await api.fitness.trainers.assignments.delete(id);
      setAssignments((current) => current.filter((assignment) => assignment.id !== id));
    }, 'Assignment removed.');
  };

  const scheduleSession = (): void => {
    if (!selected) return;
    void run(async () => {
      if (!sessionWhen) throw new Error('Choose a session date and time.');
      const input: CreateTrainerSessionRequest = {
        trainerId: selected.id,
        memberId: sessionMemberId || null,
        outletId: selected.outletId,
        title: sessionTitle.trim() || 'Personal training',
        scheduledAt: new Date(sessionWhen).toISOString(),
        durationMinutes: Number(sessionMinutes),
      };
      const created = await api.fitness.sessions.create(input, key());
      setSessions((current) => [created, ...current]);
    }, 'Session scheduled.');
  };

  const changeSessionStatus = async (id: string, action: 'cancel' | 'complete'): Promise<void> => {
    await run(async () => {
      const updated = action === 'cancel'
        ? await api.fitness.sessions.cancel(id)
        : await api.fitness.sessions.complete(id);
      setSessions((current) => current.map((session) => session.id === id ? updated : session));
    }, action === 'cancel' ? 'Session cancelled.' : 'Session completed.');
  };

  return (
    <section className="space-y-6 rounded-2xl border border-white/10 bg-panel p-6">
      <div>
        <h2 className="text-xl font-medium">Trainers</h2>
        <p className="mt-1 text-sm text-slate-400">
          Staff profiles, weekly availability, member assignments and trainer sessions.
        </p>
      </div>
      {error ? <p className="rounded-lg bg-rose-500/10 p-3 text-sm text-rose-300">{error}</p> : null}
      {notice ? <p className="rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-300">{notice}</p> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-xl border border-white/10 p-4">
          <h3 className="text-sm font-medium text-accent">New trainer</h3>
          <Field label="Staff member">
            <select
              className={fieldClass}
              value={orgUserId}
              onChange={(event) => setOrgUserId(event.target.value)}
            >
              <option value="" disabled>
                {candidates.length === 0 ? 'Invite a staff member first' : 'Select a staff member'}
              </option>
              {candidates.map((candidate) => {
                const alreadyTrainer = candidate.trainerOutletIds.includes(newOutletId);
                const roles = candidate.roleNames.length > 0
                  ? ` · ${candidate.roleNames.join(', ')}`
                  : '';
                return (
                  <option
                    key={candidate.organizationUserId}
                    value={candidate.organizationUserId}
                    disabled={alreadyTrainer}
                  >
                    {candidate.name} · {candidate.email}{roles}
                    {alreadyTrainer ? ' · already a trainer at this outlet' : ''}
                  </option>
                );
              })}
            </select>
          </Field>
          {candidates.length === 0 ? (
            <p className="text-xs text-slate-400">
              No active staff users yet. Send an invitation above, have the trainer accept it,
              then reload this page.
            </p>
          ) : null}
          <Field label="Outlet">
            <select
              className={fieldClass}
              value={newOutletId}
              onChange={(event) => {
                const outletId = event.target.value;
                setNewOutletId(outletId);
                if (candidates.find((candidate) => candidate.organizationUserId === orgUserId)
                  ?.trainerOutletIds.includes(outletId)) {
                  setOrgUserId(firstAvailableCandidate(candidates, outletId));
                }
              }}
            >
              {outlets.map((outlet) => <option key={outlet.id} value={outlet.id}>{outlet.name}</option>)}
            </select>
          </Field>
          <Field label="Specialization">
            <input className={fieldClass} value={specialization} onChange={(event) => setSpecialization(event.target.value)} />
          </Field>
          <Field label="Bio">
            <textarea className={fieldClass} rows={2} value={bio} onChange={(event) => setBio(event.target.value)} />
          </Field>
          <Field label="Certifications (comma separated)">
            <input className={fieldClass} value={certifications} onChange={(event) => setCertifications(event.target.value)} />
          </Field>
          <button type="button" className={buttonClass} onClick={createTrainer}>Create trainer</button>
        </div>

        <div className="space-y-3 rounded-xl border border-white/10 p-4">
          <h3 className="text-sm font-medium text-accent">Trainer directory</h3>
          {trainers.length === 0 ? <p className="text-sm text-slate-400">No trainers yet.</p> : null}
          <div className="space-y-2">
            {trainers.map((trainer) => (
              <button
                key={trainer.id}
                type="button"
                onClick={() => choose(trainer.id)}
                className={`block w-full rounded-lg border px-3 py-2 text-left text-sm ${
                  trainer.id === selectedId ? 'border-accent text-accent' : 'border-white/10 text-slate-300 hover:border-white/30'
                }`}
              >
                <span className="font-medium">{trainer.name}</span>
                <span className="ml-2 text-xs text-slate-400">{trainer.status} · {trainer.specialization ?? 'General'}</span>
              </button>
            ))}
          </div>
          {selected ? (
            <p className="font-mono text-xs text-slate-500">Selected: {selected.id}</p>
          ) : null}
        </div>
      </div>

      {selected ? (
        <div className="grid gap-4 lg:grid-cols-3">
          <div className="space-y-3 rounded-xl border border-white/10 p-4">
            <h3 className="text-sm font-medium text-accent">Weekly availability</h3>
            <Field label="Day of week (0 = Sunday)">
              <input className={fieldClass} type="number" min={0} max={6} value={dayOfWeek} onChange={(event) => setDayOfWeek(event.target.value)} />
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Start"><input className={fieldClass} type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} /></Field>
              <Field label="End"><input className={fieldClass} type="time" value={endTime} onChange={(event) => setEndTime(event.target.value)} /></Field>
            </div>
            <button type="button" className={buttonClass} onClick={saveAvailability}>Add slot</button>
            <ul className="space-y-1 text-sm text-slate-300">
              {availability.map((slot) => (
                <li key={slot.id} className="flex items-center justify-between border-t border-white/5 py-1">
                  <span>Day {slot.dayOfWeek} · {slot.startTime}–{slot.endTime}</span>
                  <button type="button" className="text-xs text-rose-300" onClick={() => removeAvailability(slot.id)}>Remove</button>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-3 rounded-xl border border-white/10 p-4">
            <h3 className="text-sm font-medium text-accent">Assigned members</h3>
            <Field label="Member">
              <select className={fieldClass} value={assignmentMemberId} onChange={(event) => setAssignmentMemberId(event.target.value)}>
                {members.map((member) => (
                  <option key={member.id} value={member.id}>{member.memberCode} · {member.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Ends at (optional)">
              <input className={fieldClass} type="datetime-local" value={assignmentEndsAt} onChange={(event) => setAssignmentEndsAt(event.target.value)} />
            </Field>
            <button type="button" className={buttonClass} onClick={assignMember}>Assign member</button>
            <ul className="space-y-1 text-sm text-slate-300">
              {assignments.map((assignment) => (
                <li key={assignment.id} className="flex items-center justify-between border-t border-white/5 py-1">
                  <span>{members.find((member) => member.id === assignment.memberId)?.memberCode ?? assignment.memberId} · {assignment.status}</span>
                  <button type="button" className="text-xs text-rose-300" onClick={() => removeAssignment(assignment.id)}>Remove</button>
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-3 rounded-xl border border-white/10 p-4">
            <h3 className="text-sm font-medium text-accent">Sessions</h3>
            <Field label="Member (optional)">
              <select className={fieldClass} value={sessionMemberId} onChange={(event) => setSessionMemberId(event.target.value)}>
                <option value="">No member</option>
                {members.map((member) => (
                  <option key={member.id} value={member.id}>{member.memberCode} · {member.name}</option>
                ))}
              </select>
            </Field>
            <Field label="Title"><input className={fieldClass} value={sessionTitle} onChange={(event) => setSessionTitle(event.target.value)} /></Field>
            <Field label="Scheduled at">
              <input className={fieldClass} type="datetime-local" value={sessionWhen} onChange={(event) => setSessionWhen(event.target.value)} />
            </Field>
            <Field label="Duration (minutes)">
              <input className={fieldClass} type="number" min={15} max={480} value={sessionMinutes} onChange={(event) => setSessionMinutes(event.target.value)} />
            </Field>
            <button type="button" className={buttonClass} onClick={scheduleSession}>Schedule session</button>
            <ul className="space-y-1 text-sm text-slate-300">
              {sessions.map((session) => (
                <li key={session.id} className="border-t border-white/5 py-1">
                  <span>{session.title} · {new Date(session.scheduledAt).toLocaleString()} · {session.status}</span>
                  {session.status === 'SCHEDULED' ? (
                    <span className="ml-2 space-x-2">
                      <button type="button" className="text-xs text-emerald-300" onClick={() => void changeSessionStatus(session.id, 'complete')}>Complete</button>
                      <button type="button" className="text-xs text-rose-300" onClick={() => void changeSessionStatus(session.id, 'cancel')}>Cancel</button>
                    </span>
                  ) : null}
                </li>
              ))}
            </ul>
          </div>
        </div>
      ) : null}
    </section>
  );
}
