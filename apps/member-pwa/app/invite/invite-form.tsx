'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { MemberAuthSession } from '@gym-saas/types';
import { api, messageOf } from '@/lib/api';

type InviteState = 'form' | 'missing' | 'invalid' | 'registered';

type Failure = { code?: string; message?: string };

function failureOf(cause: unknown): Failure {
  // The shared API client throws ApiError (code/message on the error itself);
  // tolerate raw HTTP envelopes too so state handling survives client changes.
  const direct = cause as Failure & { response?: { data?: { error?: Failure } } };
  if (typeof direct?.code === 'string') return { code: direct.code, message: direct.message };
  return direct?.response?.data?.error ?? {};
}

export default function InviteForm({
  passwordLoginEnabled,
}: {
  passwordLoginEnabled: boolean;
}) {
  const [token, setToken] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [name, setName] = useState('');
  const [session, setSession] = useState<MemberAuthSession | null>(null);
  const [state, setState] = useState<InviteState>('form');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const value = new URLSearchParams(window.location.search).get('token');
    if (!value) {
      setState('missing');
      return;
    }
    setToken(value);
  }, []);

  const passwordValid = password.length >= 12 && password.length <= 128;
  const passwordsMatch = password === confirm && confirm.length > 0;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!passwordValid || !passwordsMatch) {
      setError('Choose a password of at least 12 characters and enter it identically twice.');
      return;
    }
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
      const failure = failureOf(cause);
      if (failure.code === 'PASSWORD_LOGIN_DISABLED') {
        setError('Password sign-in is paused until production is ready. No password was accepted.');
      } else if (failure.code === 'MEMBER_INVITATION_INVALID') {
        setState('invalid');
      } else if (failure.code === 'MEMBER_EMAIL_REGISTERED') {
        setState('registered');
      } else {
        setError(messageOf(cause));
      }
    } finally {
      setBusy(false);
    }
  };

  if (session) {
    return (
      <main className="mx-auto max-w-md px-5 py-12">
        <p className="text-xs uppercase tracking-[0.2em] text-accent">Member portal</p>
        <h1 className="mt-3 text-3xl font-semibold">You&apos;re all set</h1>
        <div className="mt-8 space-y-4">
          <p className="text-sm text-slate-300">
            Signed in to {session.organization.name} as {session.member.name}.
          </p>
          <Link href="/" className="button-primary inline-block">
            Open your portal
          </Link>
        </div>
      </main>
    );
  }

  if (!passwordLoginEnabled) {
    return (
      <main className="mx-auto max-w-md px-5 py-12">
        <p className="text-xs uppercase tracking-[0.2em] text-accent">Member portal</p>
        <h1 className="mt-3 text-3xl font-semibold">Invitation paused</h1>
        <section
          role="status"
          aria-live="polite"
          className="mt-8 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-5"
        >
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-300">
            Sign-in paused
          </p>
          <h2 className="mt-2 text-xl font-medium">
            Password setup is off until production is ready
          </h2>
          <p className="mt-2 text-sm leading-6 text-amber-100/80">
            Portal invitations are intentionally paused. No password has been requested and your gym
            cannot issue a new invitation while sign-in is paused.
          </p>
        </section>
        <div className="mt-8 flex flex-wrap gap-3 text-sm">
          <Link href="/" className="button-primary inline-block">
            Go to sign-in
          </Link>
        </div>
      </main>
    );
  }

  if (state !== 'form') {
    const copy: Record<Exclude<InviteState, 'form'>, { title: string; body: string }> = {
      missing: {
        title: 'Invitation link incomplete',
        body: 'This link is missing its token. Open the exact link your gym sent you, or ask your gym to issue a fresh portal invitation.',
      },
      invalid: {
        title: 'Invitation unavailable',
        body: 'This invitation is invalid, has expired, or was already used. Invitations are single-use. Ask your gym to send a new one.',
      },
      registered: {
        title: 'Account already exists',
        body: 'This email already belongs to a GYMIT account. Sign in with your existing password instead.',
      },
    };
    const view = copy[state];
    return (
      <main className="mx-auto max-w-md px-5 py-12">
        <p className="text-xs uppercase tracking-[0.2em] text-accent">Member portal</p>
        <h1 className="mt-3 text-3xl font-semibold">{view.title}</h1>
        <p className="mt-4 text-sm text-slate-300">{view.body}</p>
        <div className="mt-8 flex flex-wrap gap-3 text-sm">
          <Link href="/" className="button-primary inline-block">
            Go to sign-in
          </Link>
        </div>
        <p className="mt-4 text-sm text-slate-400">
          Ask your gym&apos;s front desk to send a fresh invitation to your email.
        </p>
        <p className="mt-6 text-xs text-slate-500">
          Your gym must issue an invitation. Sign-in codes are sent by email, and Google sign-in is
          available from the member sign-in page.
        </p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-md px-5 py-12">
      <p className="text-xs uppercase tracking-[0.2em] text-accent">Member portal</p>
      <h1 className="mt-3 text-3xl font-semibold">Set up your account</h1>
      <p className="mt-3 text-sm text-slate-400">
        Your invitation link works once. Choose a password to activate your member portal.
      </p>

      <form onSubmit={submit} className="mt-8 space-y-4">
        <label className="block space-y-1">
          <span className="text-xs uppercase tracking-wider text-slate-500">Your name (optional)</span>
          <input className="input" value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <label className="block space-y-1">
          <span className="text-xs uppercase tracking-wider text-slate-500">Choose a password</span>
          <div className="flex gap-2">
            <input
              className="input flex-1"
              type={showPassword ? 'text' : 'password'}
              minLength={12}
              maxLength={128}
              required
              autoComplete="new-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <button
              className="rounded-lg border border-white/10 px-3 text-xs text-slate-300 hover:text-accent"
              type="button"
              onClick={() => setShowPassword((value) => !value)}
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
        </label>
        <label className="block space-y-1">
          <span className="text-xs uppercase tracking-wider text-slate-500">Confirm password</span>
          <input
            className="input"
            type={showPassword ? 'text' : 'password'}
            minLength={12}
            maxLength={128}
            required
            autoComplete="new-password"
            value={confirm}
            onChange={(event) => setConfirm(event.target.value)}
          />
        </label>
        <ul className="space-y-1 text-xs">
          <li className={passwordValid ? 'text-emerald-300' : 'text-slate-500'}>
            {passwordValid ? '✓' : '○'} 12–128 characters
          </li>
          <li className={passwordsMatch ? 'text-emerald-300' : 'text-slate-500'}>
            {passwordsMatch ? '✓' : '○'} Passwords match
          </li>
        </ul>
        <p role="alert" aria-live="polite" className="min-h-5 text-sm text-rose-300">
          {error}
        </p>
        <button className="button-primary w-full" type="submit" disabled={busy || !token}>
          {busy ? 'Setting up…' : 'Create member account'}
        </button>
      </form>
    </main>
  );
}
