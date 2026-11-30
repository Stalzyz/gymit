'use client';

import { createApiClient } from '@gym-saas/api-client';
import { useState, type FormEvent } from 'react';

const api = createApiClient({ baseUrl: '/api/tenant' });
const input = 'mt-1 w-full rounded-xl border border-white/10 bg-surface px-3 py-2.5 text-sm text-slate-100';

export default function MemberCreateForm() {
  const [form, setForm] = useState({ memberCode: '', name: '', phone: '', email: '' });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      await api.members.create({ ...form, ...(form.email ? { email: form.email } : {}) });
      setForm({ memberCode: '', name: '', phone: '', email: '' });
      setMessage('Member created. Refresh the list to see the new record.');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Unable to create member.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mb-6 rounded-2xl border border-accent/30 bg-accent/5 p-5">
      <h3 className="text-lg font-medium">Add member</h3>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {([['memberCode', 'Member code', 'GM-0001'], ['name', 'Full name', 'Member name'], ['phone', 'Phone', '+91 98765 43210'], ['email', 'Email (optional)', 'member@example.com']] as const).map(([key, label, placeholder]) => (
          <label key={key} className="text-sm text-slate-300">{label}
            <input className={input} required={key !== 'email'} placeholder={placeholder} value={form[key]} onChange={(event) => setForm({ ...form, [key]: event.target.value })} />
          </label>
        ))}
      </div>
      {message ? <p className="mt-3 text-sm text-emerald-300">{message}</p> : null}
      <button className="mt-4 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-surface disabled:opacity-60" disabled={busy}>
        {busy ? 'Creating…' : 'Create member'}
      </button>
    </form>
  );
}
