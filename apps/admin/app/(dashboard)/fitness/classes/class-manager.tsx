'use client';

import { createApiClient, type ApiClient } from '@gym-saas/api-client';
import type { ClassBookingView, CreateClassInput, FitnessClassView } from '@gym-saas/types';
import { useMemo, useState, type ReactNode } from 'react';

type ClassManagerProps = {
  initialClasses: FitnessClassView[];
  outlets: Array<{ id: string; name: string }>;
  trainers: Array<{ id: string; name: string }>;
  members: Array<{ id: string; name: string; memberCode: string }>;
  initialError: string | null;
};

const fieldClass = 'mt-1 w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm text-slate-100';
const buttonClass = 'rounded-lg border border-accent px-3 py-2 text-sm text-accent hover:bg-accent/10';
const key = () => globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm text-slate-300">
      <span className="mb-1 block text-xs uppercase tracking-widest text-slate-400">{label}</span>
      {children}
    </label>
  );
}

export default function ClassManager({
  initialClasses, outlets, trainers, members, initialError,
}: ClassManagerProps) {
  const api = useMemo<ApiClient>(() => createApiClient({ baseUrl: '' }), []);
  const [classes, setClasses] = useState(initialClasses);
  const [selectedId, setSelectedId] = useState<string | null>(initialClasses[0]?.id ?? null);
  const [bookings, setBookings] = useState<ClassBookingView[]>([]);
  const [waitlist, setWaitlist] = useState<ClassBookingView[]>([]);
  const [error, setError] = useState<string | null>(initialError);
  const [notice, setNotice] = useState<string | null>(null);

  const [outletId, setOutletId] = useState(outlets[0]?.id ?? '');
  const [trainerId, setTrainerId] = useState('');
  const [title, setTitle] = useState('');
  const [capacity, setCapacity] = useState('10');
  const [startAt, setStartAt] = useState('');
  const [endAt, setEndAt] = useState('');
  const [recurrenceRule, setRecurrenceRule] = useState('');
  const [bookingMemberId, setBookingMemberId] = useState(members[0]?.id ?? '');

  const selected = classes.find((item) => item.id === selectedId) ?? null;

  const run = async (fn: () => Promise<void>, success: string | null): Promise<void> => {
    setError(null);
    setNotice(null);
    try {
      await fn();
      if (success) setNotice(success);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Class request failed');
    }
  };

  const loadDetail = async (classId: string): Promise<void> => {
    const [nextBookings, nextWaitlist, detail] = await Promise.all([
      api.fitness.classes.bookings(classId),
      api.fitness.classes.waitlist(classId),
      api.fitness.classes.get(classId),
    ]);
    setBookings(nextBookings);
    setWaitlist(nextWaitlist);
    setClasses((current) => current.map((item) => item.id === detail.id ? detail : item));
  };

  const choose = (classId: string): void => {
    setSelectedId(classId);
    void run(() => loadDetail(classId), 'Class detail loaded.');
  };

  const createClass = (): void => {
    void run(async () => {
      if (!outletId || !startAt || !endAt) throw new Error('Choose an outlet and a start/end time.');
      const input: CreateClassInput = {
        outletId,
        trainerId: trainerId || null,
        title: title.trim() || 'Group class',
        capacity: Number(capacity),
        startAt: new Date(startAt).toISOString(),
        endAt: new Date(endAt).toISOString(),
        recurrenceRule: recurrenceRule.trim() || null,
      };
      const created = await api.fitness.classes.create(input);
      setClasses((current) => [created, ...current]);
      setSelectedId(created.id);
      await loadDetail(created.id);
    }, 'Class created.');
  };

  const book = (): void => {
    if (!selected) return;
    void run(async () => {
      if (!bookingMemberId) throw new Error('Choose a member to book.');
      const booking = await api.fitness.classes.book(selected.id, bookingMemberId, key());
      setNotice(booking.duplicate ? 'Member was already booked.' : `Booking ${booking.status}.`);
      await loadDetail(selected.id);
    }, null);
  };

  const cancelBooking = (bookingId: string): void => {
    if (!selected) return;
    void run(async () => {
      const result = await api.fitness.classes.cancelBooking(bookingId);
      setNotice(result.promoted ? 'Booking cancelled; a waitlisted member was promoted.' : 'Booking cancelled.');
      await loadDetail(selected.id);
    }, null);
  };

  const memberLabel = (memberId: string): string =>
    members.find((member) => member.id === memberId)?.memberCode ?? memberId;

  return (
    <section className="space-y-6 rounded-2xl border border-white/10 bg-panel p-6">
      <div>
        <h2 className="text-xl font-medium">Fitness classes</h2>
        <p className="mt-1 text-sm text-slate-400">
          Capacity is enforced atomically; overflow bookings join the waitlist.
        </p>
      </div>
      {error ? <p className="rounded-lg bg-rose-500/10 p-3 text-sm text-rose-300">{error}</p> : null}
      {notice ? <p className="rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-300">{notice}</p> : null}

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3 rounded-xl border border-white/10 p-4">
          <h3 className="text-sm font-medium text-accent">New class</h3>
          <Field label="Outlet">
            <select className={fieldClass} value={outletId} onChange={(event) => setOutletId(event.target.value)}>
              {outlets.map((outlet) => <option key={outlet.id} value={outlet.id}>{outlet.name}</option>)}
            </select>
          </Field>
          <Field label="Trainer (optional)">
            <select className={fieldClass} value={trainerId} onChange={(event) => setTrainerId(event.target.value)}>
              <option value="">No trainer</option>
              {trainers.map((trainer) => <option key={trainer.id} value={trainer.id}>{trainer.name}</option>)}
            </select>
          </Field>
          <Field label="Title"><input className={fieldClass} value={title} onChange={(event) => setTitle(event.target.value)} /></Field>
          <Field label="Capacity">
            <input className={fieldClass} type="number" min={1} value={capacity} onChange={(event) => setCapacity(event.target.value)} />
          </Field>
          <div className="grid grid-cols-2 gap-2">
            <Field label="Starts at">
              <input className={fieldClass} type="datetime-local" value={startAt} onChange={(event) => setStartAt(event.target.value)} />
            </Field>
            <Field label="Ends at">
              <input className={fieldClass} type="datetime-local" value={endAt} onChange={(event) => setEndAt(event.target.value)} />
            </Field>
          </div>
          <Field label="Recurrence rule (optional)">
            <input className={fieldClass} placeholder="FREQ=WEEKLY" value={recurrenceRule} onChange={(event) => setRecurrenceRule(event.target.value)} />
          </Field>
          <button type="button" className={buttonClass} onClick={createClass}>Create class</button>
        </div>

        <div className="space-y-3 rounded-xl border border-white/10 p-4">
          <h3 className="text-sm font-medium text-accent">Schedule</h3>
          {classes.length === 0 ? <p className="text-sm text-slate-400">No classes scheduled.</p> : null}
          <table className="w-full text-left text-sm">
            <thead className="text-slate-400">
              <tr><th className="py-2">Class</th><th>Starts</th><th>Booked</th><th>Waitlist</th></tr>
            </thead>
            <tbody>
              {classes.map((item) => (
                <tr
                  key={item.id}
                  onClick={() => choose(item.id)}
                  className={`cursor-pointer border-t border-white/5 ${item.id === selectedId ? 'text-accent' : ''}`}
                >
                  <td className="py-2">{item.title}</td>
                  <td>{new Date(item.startAt).toLocaleString()}</td>
                  <td>{item.bookedCount}/{item.capacity}</td>
                  <td>{item.waitlistedCount}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {selected ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-3 rounded-xl border border-white/10 p-4">
            <h3 className="text-sm font-medium text-accent">Bookings for {selected.title}</h3>
            <Field label="Member">
              <select className={fieldClass} value={bookingMemberId} onChange={(event) => setBookingMemberId(event.target.value)}>
                {members.map((member) => (
                  <option key={member.id} value={member.id}>{member.memberCode} · {member.name}</option>
                ))}
              </select>
            </Field>
            <button type="button" className={buttonClass} onClick={book}>Book member</button>
            <ul className="space-y-1 text-sm text-slate-300">
              {bookings.map((booking) => (
                <li key={booking.id} className="flex items-center justify-between border-t border-white/5 py-1">
                  <span>{memberLabel(booking.memberId)} · {booking.status}</span>
                  <button type="button" className="text-xs text-rose-300" onClick={() => cancelBooking(booking.id)}>Cancel</button>
                </li>
              ))}
            </ul>
            {bookings.length === 0 ? <p className="text-sm text-slate-400">No bookings yet.</p> : null}
          </div>
          <div className="space-y-3 rounded-xl border border-white/10 p-4">
            <h3 className="text-sm font-medium text-accent">Waitlist</h3>
            <ol className="space-y-1 text-sm text-slate-300">
              {waitlist.map((entry) => (
                <li key={entry.id} className="border-t border-white/5 py-1">
                  #{entry.waitlistPosition ?? '?'} · {memberLabel(entry.memberId)} · {entry.status}
                </li>
              ))}
            </ol>
            {waitlist.length === 0 ? <p className="text-sm text-slate-400">Waitlist is empty.</p> : null}
          </div>
        </div>
      ) : null}
    </section>
  );
}
