'use client';

import { createApiClient } from '@gym-saas/api-client';
import type { Role } from '@gym-saas/types';
import { useEffect, useState, type FormEvent } from 'react';

const api = createApiClient({ baseUrl: '/api/tenant' });
const input = 'mt-1 w-full rounded-xl border border-white/10 bg-surface px-3 py-2.5 text-sm text-slate-100';

export default function InviteTeamForm() {
  const [roles, setRoles] = useState<Role[]>([]);
  const [email, setEmail] = useState('');
  const [roleId, setRoleId] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void api.roles.list().then((items) => {
      setRoles(items);
      const preferred = items.find((role) => role.name.toLowerCase() === 'trainer') ?? items[0];
      setRoleId(preferred?.id ?? '');
    }).catch(() => setMessage('Unable to load available roles.'));
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setMessage('');
    try {
      await api.invitations.create(email.trim(), roleId);
      setEmail('');
      setMessage('Invitation sent. The recipient can create their account from the email link.');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Unable to send invitation.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mb-6 rounded-2xl border border-accent/30 bg-accent/5 p-5">
      <h3 className="text-lg font-medium">Invite team member</h3>
      <p className="mt-1 text-sm text-slate-400">Invite a trainer, admin or staff member. Permissions come from the selected server role.</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <label className="text-sm text-slate-300">Email<input className={input} type="email" required value={email} onChange={(e) => setEmail(e.target.value)} /></label>
        <label className="text-sm text-slate-300">Role<select className={input} required value={roleId} onChange={(e) => setRoleId(e.target.value)}><option value="" disabled>Select a role</option>{roles.map((role) => <option key={role.id} value={role.id}>{role.name}</option>)}</select></label>
      </div>
      {message ? <p className="mt-3 text-sm text-emerald-300">{message}</p> : null}
      <button className="mt-4 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-surface disabled:opacity-60" disabled={busy || !roleId}>
        {busy ? 'Sending…' : 'Send invitation'}
      </button>
    </form>
  );
}
