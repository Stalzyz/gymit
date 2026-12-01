'use client';

import { createApiClient } from '@gym-saas/api-client';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';

const api = createApiClient({ baseUrl: '/api/tenant' });
const input = 'mt-1 w-full rounded-xl border border-white/10 bg-surface px-3 py-2.5 text-sm text-slate-100';

export default function EnquiryCreateForm() {
  const router = useRouter();
  const [form, setForm] = useState({ name: '', phone: '', email: '', interestedIn: '' });
  const [message, setMessage] = useState('');
  const [isError, setIsError] = useState(false);
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    setIsError(false);
    try {
      await api.enquiries.create({
        name: form.name.trim(),
        phone: form.phone.trim(),
        ...(form.email.trim() ? { email: form.email.trim() } : {}),
        ...(form.interestedIn.trim() ? { interestedIn: form.interestedIn.trim() } : {}),
      });
      setForm({ name: '', phone: '', email: '', interestedIn: '' });
      setMessage('Enquiry created.');
      router.refresh();
    } catch (cause) {
      setIsError(true);
      setMessage(cause instanceof Error ? cause.message : 'Unable to create enquiry.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mb-6 rounded-2xl border border-accent/30 bg-accent/5 p-5">
      <h3 className="text-lg font-medium">Add enquiry</h3>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm text-slate-300">
          Full name
          <input
            className={input}
            required
            placeholder="Lead name"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
        </label>
        <label className="text-sm text-slate-300">
          Phone
          <input
            className={input}
            required
            placeholder="+91 98765 43210"
            value={form.phone}
            onChange={(event) => setForm({ ...form, phone: event.target.value })}
          />
        </label>
        <label className="text-sm text-slate-300">
          Email (optional)
          <input
            className={input}
            type="email"
            placeholder="lead@example.com"
            value={form.email}
            onChange={(event) => setForm({ ...form, email: event.target.value })}
          />
        </label>
        <label className="text-sm text-slate-300">
          Interested in (optional)
          <input
            className={input}
            placeholder="Annual membership / PT"
            value={form.interestedIn}
            onChange={(event) => setForm({ ...form, interestedIn: event.target.value })}
          />
        </label>
      </div>
      {message ? (
        <p className={`mt-3 text-sm ${isError ? 'text-rose-300' : 'text-emerald-300'}`}>{message}</p>
      ) : null}
      <button
        className="mt-4 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-surface disabled:opacity-60"
        disabled={busy}
      >
        {busy ? 'Creating…' : 'Create enquiry'}
      </button>
    </form>
  );
}
