'use client';

import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { MemberAuthSession } from '@gym-saas/types';
import { api, messageOf } from '@/lib/api';

export default function InvitePage() {
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [session, setSession] = useState<MemberAuthSession | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const value = new URLSearchParams(window.location.search).get('token');
    if (!value) setError('This invitation link is missing its token.');
    else setToken(value);
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      setSession(
        await api.memberAuth.accept({
          token,
          password,
          ...(name.trim() ? { name: name.trim() } : {}),
        }),
      );
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto max-w-md px-5 py-12">
      <p className="text-xs uppercase tracking-[0.2em] text-accent">Member portal</p>
      <h1 className="mt-3 text-3xl font-semibold">Set up your account</h1>
      {session ? (
        <div className="mt-8 space-y-4">
          <p className="text-sm text-slate-300">
            You are signed in to {session.organization.name} as {session.member.name}.
          </p>
          <a className="button-primary inline-block" href="/">
            Open your portal
          </a>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-8 space-y-4">
          <label className="block space-y-1">
            <span className="text-xs uppercase tracking-wider text-slate-500">Your name</span>
            <input className="input" value={name} onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="block space-y-1">
            <span className="text-xs uppercase tracking-wider text-slate-500">Choose a password</span>
            <input
              className="input"
              type="password"
              minLength={12}
              required
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          {error ? (
            <p className="rounded-xl border border-rose-900 bg-rose-950/60 p-3 text-sm text-rose-200">
              {error}
            </p>
          ) : null}
          <button className="button-primary w-full" type="submit" disabled={busy || !token}>
            {busy ? 'Setting up…' : 'Create member account'}
          </button>
          <p className="text-xs text-slate-500">Use at least 12 characters. The invitation link works once.</p>
        </form>
      )}
    </main>
  );
}
