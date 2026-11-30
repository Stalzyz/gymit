'use client';

import { createApiClient } from '@gym-saas/api-client';
import type { Outlet } from '@gym-saas/types';
import { useState, type FormEvent } from 'react';

const api = createApiClient({ baseUrl: '/api/tenant' });
const input = 'mt-1 w-full rounded-xl border border-white/10 bg-surface px-3 py-2.5 text-sm text-slate-100';

export default function OutletManager({ initialOutlets, initialError }: { initialOutlets: Outlet[]; initialError: string | null }) {
  const [outlets, setOutlets] = useState(initialOutlets);
  const [form, setForm] = useState({ name: '', code: '', address: '', phone: '' });
  const [message, setMessage] = useState(initialError ?? '');
  const [busy, setBusy] = useState(false);

  async function createOutlet(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      const outlet = await api.outlets.create({
        name: form.name,
        code: form.code,
        ...(form.address ? { address: form.address } : {}),
        ...(form.phone ? { phone: form.phone } : {}),
      });
      setOutlets((current) => [outlet, ...current]);
      setForm({ name: '', code: '', address: '', phone: '' });
      setMessage('Outlet created.');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Unable to create outlet.');
    } finally {
      setBusy(false);
    }
  }

  async function deactivate(outlet: Outlet) {
    setMessage('');
    try {
      const updated = await api.outlets.update(outlet.id, { status: 'INACTIVE' });
      setOutlets((current) => current.map((item) => item.id === updated.id ? updated : item));
      setMessage(`${outlet.name} was deactivated.`);
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Unable to update outlet.');
    }
  }

  return (
    <div className="mt-7">
      <form onSubmit={createOutlet} className="rounded-2xl border border-accent/30 bg-accent/5 p-5">
        <h3 className="text-lg font-medium">Add outlet</h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className="text-sm text-slate-300">Outlet name<input className={input} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label className="text-sm text-slate-300">Code<input className={input} required value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} /></label>
          <label className="text-sm text-slate-300">Address<input className={input} value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} /></label>
          <label className="text-sm text-slate-300">Phone<input className={input} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} /></label>
        </div>
        <button className="mt-4 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-surface disabled:opacity-60" disabled={busy}>{busy ? 'Creating…' : 'Create outlet'}</button>
      </form>

      {message ? <p role="status" className="mt-4 text-sm text-emerald-300">{message}</p> : null}
      <div className="mt-6 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-slate-400"><tr><th className="py-2">Name</th><th>Code</th><th>Address</th><th>Status</th><th /></tr></thead>
          <tbody>
            {outlets.map((outlet) => (
              <tr key={outlet.id} className="border-t border-white/5">
                <td className="py-3">{outlet.name}</td><td>{outlet.code}</td><td>{outlet.address ?? '—'}</td><td>{outlet.status}</td>
                <td className="text-right">{outlet.status === 'ACTIVE' ? <button type="button" className="text-xs text-rose-300 hover:underline" onClick={() => void deactivate(outlet)}>Deactivate</button> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!outlets.length ? <p className="mt-4 text-sm text-slate-400">No outlets configured.</p> : null}
      </div>
    </div>
  );
}
