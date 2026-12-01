'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import {
  AuthHelpCard,
  AuthShell,
  LINKED_WHATSAPP_COPY,
  otpPath,
  PasswordLoginPaused,
} from '../../../components/auth-shell';

interface PlatformIdentity {
  platformUserId: string;
  email: string;
  role: string;
}

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const readIdentity = (value: unknown): PlatformIdentity | null => {
  const identity = asRecord(value);
  if (!identity) return null;
  const { platformUserId, email, role } = identity;
  if (
    typeof platformUserId !== 'string' ||
    typeof email !== 'string' ||
    typeof role !== 'string'
  ) {
    return null;
  }
  return { platformUserId, email, role };
};

const friendlyError = (code: string, message: string): string => {
  if (code === 'PASSWORD_LOGIN_DISABLED') {
    return 'Platform password sign-in is paused in this environment.';
  }
  if (/invalid platform credentials/i.test(message)) {
    return 'Email or password was not recognised. Check both and try again.';
  }
  return `${code}: ${message}`;
};

const fieldClass =
  'mt-1.5 w-full rounded-xl border border-white/10 bg-surface px-3.5 py-3 text-sm text-slate-100 outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20';

const primaryButton =
  'rounded-full bg-accent px-6 py-3 text-sm font-semibold text-surface transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60';

export default function SuperAdminLoginForm({
  passwordLoginEnabled,
  signedOut = false,
}: {
  passwordLoginEnabled: boolean;
  signedOut?: boolean;
  memberBaseUrl?: string;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);

    try {
      const response = await fetch('/api/platform/super-admin/login', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password,
        }),
      });
      const payload: unknown = await response.json().catch(() => null);
      const envelope = asRecord(payload);

      if (!response.ok) {
        const failure = asRecord(envelope?.error);
        const failureCode = typeof failure?.code === 'string' ? failure.code : 'REQUEST_FAILED';
        const failureMessage =
          typeof failure?.message === 'string'
            ? failure.message
            : `Platform sign-in failed (${response.status})`;
        setError(friendlyError(failureCode, failureMessage));
        return;
      }

      const data = asRecord(envelope?.data);
      const nextIdentity = readIdentity(data?.identity);
      if (!nextIdentity) {
        setError('RESPONSE_INVALID: Platform sign-in returned no usable identity');
        return;
      }
      window.location.assign('/super-admin');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to reach the platform API');
    } finally {
      setSubmitting(false);
    }
  };

  const help = (
    <AuthHelpCard
      title="Platform access"
      items={
        passwordLoginEnabled
          ? [
              'Use this only for platform operations: organizations, billing and audit.',
              'Sign in with your platform email and password or a one-time email code.',
              LINKED_WHATSAPP_COPY,
            ]
          : [
              'No platform password or email code is requested while sign-in is paused.',
              'Existing platform sessions keep working for audit and billing.',
              'Staff members sign in from the regular staff page instead.',
              'Refresh, logout and account details stay available for session cleanup.',
            ]
      }
      footer={
        <p className="text-slate-400">
          Looking for daily operations?{' '}
          <Link href="/login" className="font-medium text-accent hover:underline">
            Staff sign-in
          </Link>
        </p>
      }
    />
  );

  return (
    <AuthShell
      eyebrow="Gym SaaS · Platform"
      title="Super Admin sign-in"
      description={
        passwordLoginEnabled
          ? 'Sign in with your platform email and password; the server sets a secure session cookie.'
          : 'Platform access is paused by the server. Use an existing session or return to the staff workspace.'
      }
      help={help}
      compact
    >
      {signedOut ? (
        <p
          role="status"
          className="mt-6 rounded-xl border border-emerald-400/40 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-100"
        >
          Platform session ended. Sign in again when you are ready.
        </p>
      ) : null}
      {passwordLoginEnabled ? (
        <>
          <form onSubmit={submit} className="mt-7 rounded-2xl border border-white/10 bg-surface/40 p-5 sm:p-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium text-slate-300">
                Platform email
                <input
                  className={fieldClass}
                  type="email"
                  required
                  autoFocus
                  autoComplete="username"
                  inputMode="email"
                  placeholder="Admin@grekam.in"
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

            <p aria-live="polite" className="mt-5 min-h-5 text-sm text-rose-300">
              {error}
            </p>
            <button type="submit" disabled={submitting} className={primaryButton}>
              {submitting ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <details className="mt-5">
            <summary className="cursor-pointer text-sm font-medium text-accent">
              More sign-in options
            </summary>
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Link
                href={otpPath({
                  channel: 'EMAIL',
                  purpose: 'PASSWORDLESS_LOGIN',
                  audience: 'PLATFORM',
                  email: email.trim(),
                  next: '/super-admin',
                })}
                className="rounded-full border border-white/20 px-6 py-3 text-sm transition hover:border-accent hover:text-accent"
              >
                Email me a platform sign-in code
              </Link>
            </div>
            <p className="mt-4 text-xs leading-5 text-slate-500">{LINKED_WHATSAPP_COPY}</p>
          </details>
        </>
      ) : (
        <PasswordLoginPaused
          audience="Platform"
          alternateHref="/login"
          alternateLabel="Staff sign-in"
        />
      )}
    </AuthShell>
  );
}
