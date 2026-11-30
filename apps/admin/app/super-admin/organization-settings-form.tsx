'use client';

import { createApiClient } from '@gym-saas/api-client';
import { useState, type FormEvent } from 'react';

const api = createApiClient({ baseUrl: '/api/platform' });
const input = 'mt-1 w-full rounded-xl border border-white/10 bg-surface px-3 py-2.5 text-sm text-slate-100';

export default function OrganizationSettingsForm({ organization }: { organization: { id: string; name: string } }) {
  const [name, setName] = useState(organization.name);
  const [logoUrl, setLogoUrl] = useState('');
  const [theme, setTheme] = useState({ primaryColor: '#0f172a', secondaryColor: '#111827', accentColor: '#34d399', backgroundColor: '#080b18', surfaceColor: '#151b2d', textColor: '#f8fafc' });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      await api.platform.updateOrganization(organization.id, {
        name,
        ...(logoUrl ? { logoUrl } : {}),
        ...theme,
      });
      setMessage('Organization branding saved.');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Unable to save organization branding.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-5 rounded-xl border border-accent/30 bg-accent/5 p-4">
      <h3 className="font-medium">Organization branding</h3>
      <p className="mt-1 text-xs text-slate-400">Platform changes are audited and apply to the selected organization.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-sm text-slate-300">Organization name
          <input className={input} required value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="text-sm text-slate-300">Logo URL
          <input className={input} type="url" placeholder="https://cdn.example.com/logo.png" value={logoUrl} onChange={(e) => setLogoUrl(e.target.value)} />
        </label>
      </div>
      <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {Object.entries(theme).map(([key, value]) => (
          <label key={key} className="text-sm capitalize text-slate-300">{key.replace('Color', ' color')}
            <span className="mt-1 flex gap-2">
              <input type="color" className="h-10 w-12 rounded border border-white/10 bg-surface" value={value} onChange={(e) => setTheme({ ...theme, [key]: e.target.value })} />
              <input className={input} pattern="^#[0-9A-Fa-f]{6}$" required value={value} onChange={(e) => setTheme({ ...theme, [key]: e.target.value })} />
            </span>
          </label>
        ))}
      </div>
      {message ? <p role="status" className="mt-3 text-sm text-emerald-300">{message}</p> : null}
      <button className="mt-4 rounded-full bg-accent px-4 py-2 text-sm font-semibold text-surface disabled:opacity-60" disabled={busy}>
        {busy ? 'Saving…' : 'Save branding'}
      </button>
    </form>
  );
}
