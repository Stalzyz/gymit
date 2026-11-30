'use client';

import { createApiClient } from '@gym-saas/api-client';
import { useState, type FormEvent } from 'react';

const api = createApiClient({ baseUrl: '/api/tenant' });
const input = 'mt-1 w-full rounded-xl border border-white/10 bg-surface px-3 py-2.5 text-sm text-slate-100';

export default function PlanCreateForm() {
  const [form, setForm] = useState({ name: '', durationMonths: '1', initialPrice: '', taxRate: '0' });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      await api.membershipPlans.create({
        name: form.name,
        durationMonths: Number(form.durationMonths),
        initialPrice: form.initialPrice,
        taxRate: form.taxRate,
      });
      setForm({ name: '', durationMonths: '1', initialPrice: '', taxRate: '0' });
      setMessage('Plan created. Refresh the list to see it.');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Unable to create plan.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mb-6 rounded-2xl border border-accent/30 bg-accent/5 p-5">
      <h3 className="text-lg font-medium">Create plan</h3>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-sm text-slate-300">Plan name<input className={input} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
        <label className="text-sm text-slate-300">Duration (months)<input className={input} required type="number" min="1" value={form.durationMonths} onChange={(e) => setForm({ ...form, durationMonths: e.target.value })} /></label>
        <label className="text-sm text-slate-300">Price<input className={input} required inputMode="decimal" value={form.initialPrice} onChange={(e) => setForm({ ...form, initialPrice: e.target.value })} /></label>
        <label className="text-sm text-slate-300">Tax rate<input className={input} type="number" min="0" step="0.01" value={form.taxRate} onChange={(e) => setForm({ ...form, taxRate: e.target.value })} /></label>
      </div>
      {message ? <p className="mt-3 text-sm text-emerald-300">{message}</p> : null}
      <button className="mt-4 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-surface disabled:opacity-60" disabled={busy}>
        {busy ? 'Creating…' : 'Create plan'}
      </button>
    </form>
  );
}
