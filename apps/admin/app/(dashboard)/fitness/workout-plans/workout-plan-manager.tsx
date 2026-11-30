'use client';

import { createApiClient, type ApiClient } from '@gym-saas/api-client';
import type { WorkoutPlanItemInput, WorkoutPlanView } from '@gym-saas/types';
import { useMemo, useState, type ReactNode } from 'react';

type WorkoutPlanManagerProps = {
  initialPlans: WorkoutPlanView[];
  exercises: Array<{ id: string; name: string; muscleGroup: string | null }>;
  members: Array<{ id: string; name: string; memberCode: string }>;
  initialError: string | null;
};

const fieldClass = 'mt-1 w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm text-slate-100';
const buttonClass = 'rounded-lg border border-accent px-3 py-2 text-sm text-accent hover:bg-accent/10';

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm text-slate-300">
      <span className="mb-1 block text-xs uppercase tracking-widest text-slate-400">{label}</span>
      {children}
    </label>
  );
}

export default function WorkoutPlanManager({
  initialPlans, exercises, members, initialError,
}: WorkoutPlanManagerProps) {
  const api = useMemo<ApiClient>(() => createApiClient({ baseUrl: '' }), []);
  const [plans, setPlans] = useState(initialPlans);
  const [selectedId, setSelectedId] = useState<string | null>(initialPlans[0]?.id ?? null);
  const [error, setError] = useState<string | null>(initialError);
  const [notice, setNotice] = useState<string | null>(null);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [exerciseId, setExerciseId] = useState(exercises[0]?.id ?? '');
  const [dayIndex, setDayIndex] = useState('0');
  const [sets, setSets] = useState('3');
  const [reps, setReps] = useState('10');
  const [restSeconds, setRestSeconds] = useState('60');
  const [notes, setNotes] = useState('');
  const [assignMemberId, setAssignMemberId] = useState(members[0]?.id ?? '');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');

  const selected = plans.find((plan) => plan.id === selectedId) ?? null;

  const run = async (fn: () => Promise<void>, success: string): Promise<void> => {
    setError(null);
    setNotice(null);
    try {
      await fn();
      setNotice(success);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Workout plan request failed');
    }
  };

  const choose = (planId: string): void => {
    setSelectedId(planId);
    void run(async () => {
      const detail = await api.fitness.workoutPlans.get(planId);
      setPlans((current) => current.map((plan) => plan.id === detail.id ? detail : plan));
    }, 'Plan loaded.');
  };

  const createPlan = (): void => {
    void run(async () => {
      if (!name.trim()) throw new Error('Enter a plan name.');
      const created = await api.fitness.workoutPlans.create({
        name: name.trim(),
        description: description.trim() || null,
      });
      setPlans((current) => [created, ...current]);
      setSelectedId(created.id);
    }, 'Workout plan created.');
  };

  const addItem = (): void => {
    if (!selected) return;
    void run(async () => {
      if (!exerciseId) throw new Error('Create an exercise first.');
      const existing: WorkoutPlanItemInput[] = selected.items.map((item) => ({
        exerciseId: item.exerciseId,
        dayIndex: item.dayIndex,
        sets: item.sets,
        reps: item.reps,
        restSeconds: item.restSeconds,
        notes: item.notes,
      }));
      const updated = await api.fitness.workoutPlans.setItems(selected.id, [
        ...existing,
        {
          exerciseId,
          dayIndex: Number(dayIndex),
          sets: sets ? Number(sets) : null,
          reps: reps ? Number(reps) : null,
          restSeconds: restSeconds ? Number(restSeconds) : null,
          notes: notes.trim() || null,
        },
      ]);
      setPlans((current) => current.map((plan) => plan.id === updated.id ? updated : plan));
    }, 'Exercise added to plan.');
  };

  const assignPlan = (): void => {
    if (!selected) return;
    void run(async () => {
      if (!assignMemberId) throw new Error('Choose a member.');
      await api.fitness.workoutPlans.assign(selected.id, {
        memberId: assignMemberId,
        startDate: startDate || new Date().toISOString().slice(0, 10),
        endDate: endDate || null,
      });
    }, 'Plan assigned.');
  };

  const exerciseName = (id: string): string =>
    exercises.find((exercise) => exercise.id === id)?.name ?? id;

  return (
    <section className="space-y-6 rounded-2xl border border-white/10 bg-panel p-6">
      <div>
        <h2 className="text-xl font-medium">Workout plans</h2>
        <p className="mt-1 text-sm text-slate-400">
          Build day-based exercise plans and assign them to members.
        </p>
      </div>
      {error ? <p className="rounded-lg bg-rose-500/10 p-3 text-sm text-rose-300">{error}</p> : null}
      {notice ? <p className="rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-300">{notice}</p> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-xl border border-white/10 p-4">
          <h3 className="text-sm font-medium text-accent">New plan</h3>
          <Field label="Name"><input className={fieldClass} value={name} onChange={(event) => setName(event.target.value)} /></Field>
          <Field label="Description">
            <textarea className={fieldClass} rows={2} value={description} onChange={(event) => setDescription(event.target.value)} />
          </Field>
          <button type="button" className={buttonClass} onClick={createPlan}>Create plan</button>
        </div>

        <div className="space-y-3 rounded-xl border border-white/10 p-4">
          <h3 className="text-sm font-medium text-accent">Plans</h3>
          {plans.length === 0 ? <p className="text-sm text-slate-400">No workout plans yet.</p> : null}
          <div className="space-y-2">
            {plans.map((plan) => (
              <button
                key={plan.id}
                type="button"
                onClick={() => choose(plan.id)}
                className={`block w-full rounded-lg border px-3 py-2 text-left text-sm ${
                  plan.id === selectedId ? 'border-accent text-accent' : 'border-white/10 text-slate-300 hover:border-white/30'
                }`}
              >
                {plan.name} <span className="text-xs text-slate-400">({plan.items.length} exercises)</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {selected ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-white/10 p-4">
            <h3 className="text-sm font-medium text-accent">Plan items</h3>
            <Field label="Exercise">
              <select className={fieldClass} value={exerciseId} onChange={(event) => setExerciseId(event.target.value)}>
                {exercises.map((exercise) => (
                  <option key={exercise.id} value={exercise.id}>{exercise.name}</option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-3 gap-2">
              <Field label="Day"><input className={fieldClass} type="number" min={0} value={dayIndex} onChange={(event) => setDayIndex(event.target.value)} /></Field>
              <Field label="Sets"><input className={fieldClass} type="number" min={1} value={sets} onChange={(event) => setSets(event.target.value)} /></Field>
              <Field label="Reps"><input className={fieldClass} type="number" min={1} value={reps} onChange={(event) => setReps(event.target.value)} /></Field>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Rest (seconds)">
                <input className={fieldClass} type="number" min={0} value={restSeconds} onChange={(event) => setRestSeconds(event.target.value)} />
              </Field>
              <Field label="Notes"><input className={fieldClass} value={notes} onChange={(event) => setNotes(event.target.value)} /></Field>
            </div>
            <button type="button" className={buttonClass} onClick={addItem}>Add exercise</button>
            <ul className="space-y-1 text-sm text-slate-300">
              {selected.items.map((item) => (
                <li key={item.id} className="border-t border-white/5 py-1">
                  Day {item.dayIndex} · {exerciseName(item.exerciseId)} · {item.sets ?? '–'}×{item.reps ?? '–'}
                </li>
              ))}
            </ul>
          </div>

          <div className="space-y-3 rounded-xl border border-white/10 p-4">
            <h3 className="text-sm font-medium text-accent">Assign plan</h3>
            <Field label="Member">
              <select className={fieldClass} value={assignMemberId} onChange={(event) => setAssignMemberId(event.target.value)}>
                {members.map((member) => (
                  <option key={member.id} value={member.id}>{member.memberCode} · {member.name}</option>
                ))}
              </select>
            </Field>
            <div className="grid grid-cols-2 gap-2">
              <Field label="Start date"><input className={fieldClass} type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} /></Field>
              <Field label="End date (optional)"><input className={fieldClass} type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} /></Field>
            </div>
            <button type="button" className={buttonClass} onClick={assignPlan}>Assign plan</button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
