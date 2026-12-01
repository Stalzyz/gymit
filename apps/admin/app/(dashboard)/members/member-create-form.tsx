'use client';

import { createApiClient } from '@gym-saas/api-client';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

const api = createApiClient({ baseUrl: '/api/tenant' });
const input = 'mt-1 w-full rounded-xl border border-white/10 bg-surface px-3 py-2.5 text-sm text-slate-100';

type OutletOption = { id: string; name: string; code: string };

export default function MemberCreateForm({
  suggestedCode = 'GM-0001',
  outlets = [],
}: {
  suggestedCode?: string;
  outlets?: OutletOption[];
}) {
  const router = useRouter();
  const [form, setForm] = useState({
    memberCode: suggestedCode,
    name: '',
    phone: '',
    email: '',
    gender: '',
    dob: '',
    outletId: outlets[0]?.id ?? '',
  });
  const [profile, setProfile] = useState({
    emergencyContactName: '',
    emergencyContactPhone: '',
    goals: '',
    medicalNotes: '',
    address: '',
  });
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    setError('');
    try {
      const created = await api.members.create({
        memberCode: form.memberCode.trim(),
        name: form.name.trim(),
        phone: form.phone.trim(),
        ...(form.email.trim() ? { email: form.email.trim() } : {}),
        ...(form.gender ? { gender: form.gender } : {}),
        ...(form.dob ? { dob: form.dob } : {}),
        ...(form.outletId ? { outletId: form.outletId } : {}),
      });

      const profilePayload = Object.fromEntries(
        Object.entries(profile)
          .map(([key, value]) => [key, value.trim()] as const)
          .filter(([, value]) => value.length > 0),
      );
      if (Object.keys(profilePayload).length > 0) {
        await api.members.profile.save(created.id, profilePayload);
      }

      setForm({
        memberCode: suggestedCode,
        name: '',
        phone: '',
        email: '',
        gender: '',
        dob: '',
        outletId: outlets[0]?.id ?? '',
      });
      setProfile({
        emergencyContactName: '',
        emergencyContactPhone: '',
        goals: '',
        medicalNotes: '',
        address: '',
      });
      setMessage(`Member ${created.name} (${created.memberCode}) created.`);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to create member.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mb-6 rounded-2xl border border-accent/30 bg-accent/5 p-5">
      <h3 className="text-lg font-medium">Add member</h3>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm text-slate-300">
          Member code
          <input
            className={input}
            required
            placeholder="GM-0001"
            value={form.memberCode}
            onChange={(e) => setForm({ ...form, memberCode: e.target.value })}
          />
        </label>
        <label className="text-sm text-slate-300">
          Full name
          <input
            className={input}
            required
            placeholder="Member name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </label>
        <label className="text-sm text-slate-300">
          Phone
          <input
            className={input}
            required
            placeholder="+91 98765 43210"
            value={form.phone}
            onChange={(e) => setForm({ ...form, phone: e.target.value })}
          />
        </label>
        <label className="text-sm text-slate-300">
          Email (optional)
          <input
            type="email"
            className={input}
            placeholder="member@example.com"
            value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })}
          />
        </label>
        <label className="text-sm text-slate-300">
          Gender
          <select
            className={input}
            value={form.gender}
            onChange={(e) => setForm({ ...form, gender: e.target.value })}
          >
            <option value="">Select…</option>
            <option value="MALE">Male</option>
            <option value="FEMALE">Female</option>
            <option value="OTHER">Other</option>
          </select>
        </label>
        <label className="text-sm text-slate-300">
          Date of birth
          <input
            type="date"
            className={input}
            value={form.dob}
            onChange={(e) => setForm({ ...form, dob: e.target.value })}
          />
        </label>
        {outlets.length > 0 ? (
          <label className="text-sm text-slate-300 sm:col-span-2">
            Gym / Outlet
            <select
              className={input}
              value={form.outletId}
              onChange={(e) => setForm({ ...form, outletId: e.target.value })}
            >
              {outlets.map((outlet) => (
                <option key={outlet.id} value={outlet.id}>
                  {outlet.name} ({outlet.code})
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </div>

      <details className="mt-4 rounded-xl border border-white/10 bg-surface/40 p-3">
        <summary className="cursor-pointer text-xs font-medium text-accent">
          + Emergency contact, medical notes &amp; fitness goals (optional)
        </summary>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-slate-300">
            Emergency contact name
            <input
              className={input}
              placeholder="Contact person"
              value={profile.emergencyContactName}
              onChange={(e) =>
                setProfile({ ...profile, emergencyContactName: e.target.value })
              }
            />
          </label>
          <label className="text-sm text-slate-300">
            Emergency contact phone
            <input
              className={input}
              placeholder="+91 98765 00000"
              value={profile.emergencyContactPhone}
              onChange={(e) =>
                setProfile({ ...profile, emergencyContactPhone: e.target.value })
              }
            />
          </label>
          <label className="text-sm text-slate-300">
            Fitness goals
            <input
              className={input}
              placeholder="Fat loss, strength, mobility"
              value={profile.goals}
              onChange={(e) => setProfile({ ...profile, goals: e.target.value })}
            />
          </label>
          <label className="text-sm text-slate-300">
            Medical / injury notes
            <input
              className={input}
              placeholder="Knee injury, asthma, etc."
              value={profile.medicalNotes}
              onChange={(e) => setProfile({ ...profile, medicalNotes: e.target.value })}
            />
          </label>
          <label className="text-sm text-slate-300 sm:col-span-2">
            Address
            <input
              className={input}
              placeholder="Street, city"
              value={profile.address}
              onChange={(e) => setProfile({ ...profile, address: e.target.value })}
            />
          </label>
        </div>
      </details>

      {error ? <p className="mt-3 text-sm text-rose-300">{error}</p> : null}
      {message ? <p className="mt-3 text-sm text-emerald-300">{message}</p> : null}
      <button
        className="mt-4 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-surface disabled:opacity-60"
        disabled={busy}
      >
        {busy ? 'Creating…' : 'Create member'}
      </button>
    </form>
  );
}
