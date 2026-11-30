'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import {
  AuthError,
  AuthHelpCard,
  AuthShell,
  OtpCodeField,
} from '../../components/auth-shell';

const fieldClass =
  'mt-1.5 w-full rounded-xl border border-white/10 bg-surface px-3.5 py-3 text-sm text-slate-100 outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20';

const primaryButton =
  'w-full rounded-full bg-accent px-5 py-3 text-sm font-semibold text-surface transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60';

type Envelope = { error?: { message?: string } };

export function ResetPasswordForm({
  token,
  challengeId,
}: {
  token: string;
  challengeId: string;
}) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [code, setCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    if (challengeId && !/^\d{6}$/.test(code)) {
      setError('Enter all six digits of the recovery code.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      // The API accepts the new challenge/code contract and the legacy token.
      const body = challengeId
        ? { challengeId, code, password }
        : { token, password };
      const response = await fetch('/api/auth/reset-password', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as Envelope | null;
        setError(payload?.error?.message ?? `Reset failed (${response.status})`);
        return;
      }
      setDone(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to reach the recovery API');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      eyebrow="Gym SaaS · Account recovery"
      title="Choose a new password"
      description={
        challengeId
          ? 'Enter the six-digit code from your email and choose a new password.'
          : 'Your new password checks the reset link already sent to your inbox.'
      }
      help={
        <AuthHelpCard
          title="After you reset"
          items={[
            'Other active sessions are revoked automatically.',
            'Use the new password on every device.',
            'Recovery codes and reset links are single-use and expire shortly.',
          ]}
          footer={
            <p className="text-slate-400">
              Need a new code?{' '}
              <Link href="/forgot-password" className="font-medium text-accent hover:underline">
                Request another
              </Link>
            </p>
          }
        />
      }
    >
      {done ? (
        <section role="status" className="mt-7 rounded-2xl border border-emerald-400/40 bg-emerald-400/10 p-5">
          <h2 className="text-xl font-medium">Password changed</h2>
          <p className="mt-2 text-sm leading-6 text-emerald-100/80">
            Other sessions have been revoked. Sign in again with your new password.
          </p>
          <Link href="/login" className="mt-4 inline-flex rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-surface hover:opacity-90">
            Go to sign-in
          </Link>
        </section>
      ) : (
        <form onSubmit={submit} className="mt-7 space-y-4 rounded-2xl border border-white/10 bg-surface/40 p-5 sm:p-6">
          {challengeId ? <OtpCodeField value={code} onChange={setCode} autoFocus /> : null}
          <label className="block text-sm font-medium text-slate-300">
            New password
            <span className="mt-1.5 flex gap-2">
              <input
                className={`${fieldClass} mt-0 flex-1`}
                type={showPassword ? 'text' : 'password'}
                required
                autoComplete="new-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
              <button
                type="button"
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                aria-pressed={showPassword}
                className="rounded-xl border border-white/10 px-3 text-xs font-medium text-slate-300 hover:border-accent hover:text-accent"
                onClick={() => setShowPassword((value) => !value)}
              >
                {showPassword ? 'Hide' : 'Show'}
              </button>
            </span>
          </label>
          <label className="block text-sm font-medium text-slate-300">
            Confirm password
            <input className={fieldClass} type="password" required autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} />
          </label>
          <AuthError message={error} />
          <button type="submit" className={primaryButton} disabled={busy || (!token && !challengeId)}>
            {busy ? 'Saving…' : 'Change password'}
          </button>
          {!token && !challengeId ? (
            <p role="alert" className="text-xs text-rose-300">
              This reset link is missing its code or token.
            </p>
          ) : null}
        </form>
      )}
    </AuthShell>
  );
}
