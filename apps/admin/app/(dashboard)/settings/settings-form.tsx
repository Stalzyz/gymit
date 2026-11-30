'use client';

import { createApiClient } from '@gym-saas/api-client';
import { useState, type FormEvent } from 'react';

const api = createApiClient({ baseUrl: '/api/tenant' });
const input = 'mt-1 w-full rounded-xl border border-white/10 bg-surface px-3 py-2.5 text-sm text-slate-100';

const defaultTheme = {
  primaryColor: '#0f172a',
  secondaryColor: '#111827',
  accentColor: '#34d399',
  backgroundColor: '#080b18',
  surfaceColor: '#151b2d',
  textColor: '#f8fafc',
};

export default function OrganizationSettingsForm({ organization }: { organization: { id: string; name: string; logoUrl: string; stateCode: string; timezone: string; theme: Record<string, string> } }) {
  const [form, setForm] = useState(organization);
  const [theme, setTheme] = useState({ ...defaultTheme, ...organization.theme });
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      await api.organizations.update(form.id, {
        name: form.name,
        ...(form.logoUrl ? { logoUrl: form.logoUrl } : {}),
        ...(form.stateCode ? { stateCode: form.stateCode } : {}),
        ...(form.timezone ? { timezone: form.timezone } : {}),
        ...theme,
      });
      setMessage('Organization branding and settings saved.');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Unable to save organization settings.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mt-7 max-w-2xl space-y-4">
      <label className="block text-sm text-slate-300">Organization name
        <input className={input} required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
      </label>
      <label className="block text-sm text-slate-300">Logo URL
        <input className={input} type="url" placeholder="https://cdn.example.com/logo.png" value={form.logoUrl} onChange={(e) => setForm({ ...form, logoUrl: e.target.value })} />
      </label>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block text-sm text-slate-300">State code
          <input className={input} placeholder="IN29" value={form.stateCode} onChange={(e) => setForm({ ...form, stateCode: e.target.value.toUpperCase() })} />
        </label>
        <label className="block text-sm text-slate-300">Timezone
          <input className={input} placeholder="Asia/Kolkata" value={form.timezone} onChange={(e) => setForm({ ...form, timezone: e.target.value })} />
        </label>
      </div>
      <div className="border-t border-white/10 pt-5">
        <h3 className="text-lg font-medium">Color theme</h3>
        <p className="mt-1 text-sm text-slate-400">These colors define the workspace identity. Security and legal notices remain platform-controlled.</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {Object.entries(theme).map(([key, value]) => (
            <label key={key} className="text-sm capitalize text-slate-300">
              {key.replace('Color', ' color')}
              <span className="mt-1 flex gap-2">
                <input type="color" className="h-10 w-12 rounded border border-white/10 bg-surface" value={value} onChange={(e) => setTheme({ ...theme, [key]: e.target.value })} />
                <input className={input} pattern="^#[0-9A-Fa-f]{6}$" required value={value} onChange={(e) => setTheme({ ...theme, [key]: e.target.value })} />
              </span>
            </label>
          ))}
        </div>
        <div className="mt-4 rounded-xl p-4" style={{ backgroundColor: theme.backgroundColor, color: theme.textColor, border: `2px solid ${theme.accentColor}` }}>
          <p style={{ color: theme.accentColor }} className="font-semibold">Live preview</p>
          <p className="mt-1">Your workspace theme preview</p>
          <button type="button" className="mt-3 rounded-full px-4 py-2 text-sm" style={{ backgroundColor: theme.accentColor, color: theme.backgroundColor }}>Primary action</button>
        </div>
      </div>
      {message ? <p role="status" className="text-sm text-emerald-300">{message}</p> : null}
      <button className="rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-surface disabled:opacity-60" disabled={busy}>
        {busy ? 'Saving…' : 'Save settings'}
      </button>
    </form>
  );
}
