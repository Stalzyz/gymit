'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import {
  AuthHelpCard,
  AuthShell,
  PasswordLoginPaused,
} from '../../components/auth-shell';

type Envelope = { data?: unknown; error?: { code?: string; message?: string } };

const fieldClass =
  'mt-1.5 w-full rounded-xl border border-white/10 bg-surface px-3.5 py-3 text-sm text-slate-100 outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20';

const primaryButton =
  'w-full rounded-full bg-accent px-5 py-3 text-sm font-semibold text-surface transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60';

/** Mirror the API contract without trusting the response shape. */
function identityOf(payload: unknown): { email: string; name: string } | null {
  if (typeof payload !== 'object' || payload === null) return null;
  const data = (payload as Envelope).data;
  if (typeof data !== 'object' || data === null) return null;
  const user = (data as { user?: unknown }).user;
  if (typeof user !== 'object' || user === null) return null;
  const { email, name } = user as { email?: unknown; name?: unknown };
  if (typeof email !== 'string' || typeof name !== 'string') return null;
  return { email, name };
}

function friendlyError(code: string, message: string): string {
  if (code === 'PASSWORD_LOGIN_DISABLED') {
    return 'Password sign-in is paused until production is ready. No password was accepted.';
  }
  if (code === 'SECOND_FACTOR_REQUIRED' || /second factor|authenticator|mfa/i.test(message)) {
    return 'That account uses two-step verification. Enter a current authenticator code below.';
  }
  if (/invalid email or password/i.test(message)) {
    return 'Email or password was not recognised. Check both and try again.';
  }
  return `${code}: ${message}`;
}

export function StaffLoginForm({
  next,
  passwordLoginEnabled,
  signedOut,
}: {
  next: string;
  passwordLoginEnabled: boolean;
  signedOut?: '1' | 'all';
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [useRecovery, setUseRecovery] = useState(false);
  const [secondFactorNeeded, setSecondFactorNeeded] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password,
          ...(code.trim() ? { code: code.trim() } : {}),
          ...(recoveryCode.trim() ? { recoveryCode: recoveryCode.trim() } : {}),
        }),
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const failure = (payload as Envelope | null)?.error;
        const failureCode = failure?.code ?? 'REQUEST_FAILED';
        const failureMessage = failure?.message ?? `Sign-in failed (${response.status})`;
        setError(friendlyError(failureCode, failureMessage));
        if (/second factor|authenticator|recovery code|mfa/i.test(`${failureCode} ${failureMessage}`)) {
          setSecondFactorNeeded(true);
        }
        return;
      }
      if (!identityOf(payload)) {
        setError('RESPONSE_INVALID: Staff sign-in returned no usable identity');
        return;
      }
      window.location.assign(next);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to reach the staff API');
    } finally {
      setBusy(false);
    }
  };

  const help = (
    <AuthHelpCard
      title="Quick guide"
      items={
        passwordLoginEnabled
          ? [
              'Use your work email from your organization owner.',
              'Your password is checked by the API; the browser never stores it.',
              'If two-step verification is on, sign in once and then enter the current code.',
              'Platform operators should use the separate Super Admin sign-in.',
            ]
          : [
              'No password is requested while sign-in is paused.',
              'Existing sessions keep working; refresh, logout and account details stay available.',
              'Platform operators should use the separate Super Admin sign-in.',
              'Phone/OTP sign-in is reserved and not enabled.',
            ]
      }
      footer={
        <p className="text-slate-400">
          Need the platform console?{' '}
          <Link href="/super-admin/login" className="font-medium text-accent hover:underline">
            Go to Super Admin
          </Link>
        </p>
      }
    />
  );

  return (
    <AuthShell
      eyebrow="Gym SaaS · Staff"
      title="Staff sign-in"
      description={
        passwordLoginEnabled
          ? 'One step to your workspace. Enter your work email and password; everything else is handled by the server.'
          : 'Your workspace is ready. Password sign-in is paused by the server; use an existing session or review platform sign-in.'
      }
      help={help}
    >
      {signedOut ? (
        <p
          role="status"
          className="mt-6 rounded-xl border border-emerald-400/40 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-100"
        >
          {signedOut === 'all'
            ? 'You have been signed out everywhere. All active sessions were revoked.'
            : 'You have been signed out. Sign in again when you are ready.'}
        </p>
      ) : null}
      {passwordLoginEnabled ? (
        <>
          <form onSubmit={submit} className="mt-7 rounded-2xl border border-white/10 bg-surface/40 p-5 sm:p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-medium text-slate-300">
              Work email
              <input
                className={fieldClass}
                type="email"
                required
                autoFocus
                autoComplete="username"
                inputMode="email"
                placeholder="you@yourgym.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </label>
            <label className="block text-sm font-medium text-slate-300">
              Password
              <span className="mt-1.5 flex gap-2">
                <input
                  className={`${fieldClass} mt-0 flex-1`}
                  type={showPassword ? 'text' : 'password'}
                  required
                  autoComplete="current-password"
                  placeholder="Your password"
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
          </div>

          <fieldset
            className={`mt-5 rounded-xl border p-4 ${
              secondFactorNeeded ? 'border-amber-400/60 bg-amber-400/5' : 'border-white/10'
            }`}
          >
            <legend className="px-1 text-sm font-medium text-slate-300">
              Two-step verification
            </legend>
            <p className="text-xs leading-5 text-slate-400">
              Only needed if your account has it enabled. We will ask automatically.
            </p>
            <div className="mt-3">
              {useRecovery ? (
                <label className="block text-sm text-slate-300">
                  Recovery code
                  <input
                    className={fieldClass}
                    type="text"
                    autoComplete="off"
                    placeholder="One-time recovery code"
                    value={recoveryCode}
                    onChange={(event) => setRecoveryCode(event.target.value)}
                  />
                </label>
              ) : (
                <label className="block text-sm text-slate-300">
                  Authenticator code
                  <input
                    className={fieldClass}
                    type="text"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    placeholder="6–8 digits"
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                  />
                </label>
              )}
            </div>
            <button
              type="button"
              className="mt-3 text-xs font-medium text-accent hover:underline"
              onClick={() => setUseRecovery((value) => !value)}
            >
              {useRecovery ? 'Use authenticator code instead' : 'Use a recovery code instead'}
            </button>
            {secondFactorNeeded ? (
              <p className="mt-3 rounded-lg bg-amber-400/10 px-3 py-2 text-xs leading-5 text-amber-200">
                Enter a current authenticator code or an unused recovery code, then select Sign in
                again.
              </p>
            ) : null}
          </fieldset>

          <p aria-live="polite" className="mt-5 min-h-5 text-sm text-rose-300">
            {error}
          </p>
          <button type="submit" disabled={busy} className={primaryButton}>
            {busy ? 'Signing in…' : 'Sign in'}
          </button>
          </form>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
            <Link href="/forgot-password" className="font-medium text-accent hover:underline">
              Forgot password?
            </Link>
            <Link href="/register" className="font-medium text-accent hover:underline">
              New gym owner? Start your free trial
            </Link>
          </div>
          <p className="mt-3 text-[11px] text-slate-500">
            By continuing you agree to the Terms and Privacy Policy. Phone/OTP and Google sign-in
            are reserved and not enabled.
          </p>
        </>
      ) : (
        <PasswordLoginPaused
          audience="Staff"
          alternateHref="/super-admin/login"
          alternateLabel="Platform sign-in"
        />
      )}
    </AuthShell>
  );
}
