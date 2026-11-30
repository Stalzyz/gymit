'use client';

import type { PlatformIdentity } from '@gym-saas/types';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import {
  AuthHelpCard,
  AuthShell,
  LINKED_WHATSAPP_COPY,
  otpPath,
  PasswordLoginPaused,
} from '../../../components/auth-shell';
import { PortalSelect } from '../../../components/portal-select';

type EnvelopeRecord = Record<string, unknown>;

const asRecord = (value: unknown): EnvelopeRecord | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as EnvelopeRecord)
    : null;

const readIdentity = (value: unknown): PlatformIdentity | null => {
  const identity = asRecord(value);
  if (!identity) return null;
  const { platformUserId, email, role, mfaEnabled } = identity;
  if (
    typeof platformUserId !== 'string' ||
    typeof email !== 'string' ||
    (role !== 'SUPER_ADMIN' && role !== 'SUPPORT') ||
    mfaEnabled !== undefined && typeof mfaEnabled !== 'boolean'
  ) {
    return null;
  }
  return { platformUserId, email, role, mfaEnabled: mfaEnabled === true };
};

const isSecondFactorError = (code: string, message: string): boolean =>
  code === 'SECOND_FACTOR_REQUIRED' ||
  code === 'MFA_REQUIRED' ||
  /second factor|mfa|authenticator|recovery code/i.test(`${code} ${message}`);

const friendlyError = (code: string, message: string): string => {
  if (code === 'PASSWORD_LOGIN_DISABLED') {
    return 'Password sign-in is paused until production is ready. No password was accepted.';
  }
  if (isSecondFactorError(code, message)) {
    return 'This platform account uses two-step verification. Enter a current code below.';
  }
  if (code === 'VALIDATION_ERROR' && /property code|isLength/i.test(message)) {
    return 'Enter the current 6–8 digit authenticator code, or switch to a recovery code.';
  }
  if (code === 'VALIDATION_ERROR' && /property email|isEmail/i.test(message)) {
    return 'Enter a valid platform email address, for example admin@gymit.com.';
  }
  if (/invalid platform credentials/i.test(message)) {
    return 'Platform email or password was not recognised. Check both and try again.';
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
  memberBaseUrl,
}: {
  passwordLoginEnabled: boolean;
  signedOut?: boolean;
  memberBaseUrl: string;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [useRecovery, setUseRecovery] = useState(false);
  const [identity, setIdentity] = useState<PlatformIdentity | null>(null);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [secondFactorNeeded, setSecondFactorNeeded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    setIdentity(null);
    setMfaRequired(false);

    try {
      const response = await fetch('/api/platform/super-admin/login', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: email.trim(),
          password,
          ...(code.trim() ? { code: code.trim() } : {}),
          ...(recoveryCode.trim() ? { recoveryCode: recoveryCode.trim() } : {}),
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
        if (isSecondFactorError(failureCode, failureMessage)) setSecondFactorNeeded(true);
        return;
      }

      const data = asRecord(envelope?.data);
      const nextIdentity = readIdentity(data?.identity);
      if (!nextIdentity) {
        setError('RESPONSE_INVALID: Platform sign-in returned no usable identity');
        return;
      }
      setIdentity(nextIdentity);
      setMfaRequired(data?.mfaRequired === true);
      setSecondFactorNeeded(false);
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
              'Sign in with a platform password or a one-time email code.',
              'Two-step verification is required before other platform routes can be used.',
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
          ? 'One clear entry point for platform operations. Sign in with your password or request a one-time email code; the server sets a secure session cookie.'
          : 'Platform access is paused by the server. Use an existing session or return to the staff workspace.'
      }
      help={help}
      compact
    >
      <PortalSelect current="SUPER_ADMIN" memberBaseUrl={memberBaseUrl} />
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
                  placeholder="operator@example.invalid"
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

            <details className="mt-5" open={secondFactorNeeded}>
              <summary className="cursor-pointer text-sm font-medium text-slate-300">
                Two-step verification (required for platform)
              </summary>
              <fieldset
                className={`mt-3 rounded-xl border p-4 ${
                  secondFactorNeeded ? 'border-amber-400/60 bg-amber-400/5' : 'border-white/10'
                }`}
              >
                <legend className="sr-only">Two-step verification</legend>
                <p className="text-xs leading-5 text-slate-400">
                  Only required for accounts that have it enabled.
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
                  Enter a current code or recovery code, then select Sign in again.
                </p>
              ) : null}
              </fieldset>
            </details>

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

          {identity ? (
            <section className="mt-6 rounded-2xl border border-accent/40 bg-panel p-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 className="text-lg font-medium">Signed in</h2>
                <span className="rounded-full border border-accent/40 px-3 py-1 text-xs text-accent">
                  {identity.role}
                </span>
              </div>
              <dl className="mt-4 grid gap-3 text-sm sm:grid-cols-2">
                <div>
                  <dt className="text-slate-500">Email</dt>
                  <dd className="text-slate-200">{identity.email}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Platform user</dt>
                  <dd className="break-all text-slate-200">{identity.platformUserId}</dd>
                </div>
                <div>
                  <dt className="text-slate-500">Two-step verification</dt>
                  <dd className="text-slate-200">{identity.mfaEnabled ? 'Enabled' : 'Not enabled'}</dd>
                </div>
              </dl>
              <div className="mt-5 flex flex-wrap gap-3">
                <Link href="/super-admin" className={primaryButton}>
                  Open platform dashboard
                </Link>
                <Link
                  href="/super-admin/mfa"
                  className="rounded-full border border-white/20 px-6 py-3 text-sm hover:border-accent hover:text-accent"
                >
                  {identity.mfaEnabled ? 'MFA settings' : 'Set up MFA'}
                </Link>
              </div>
              {mfaRequired ? (
                <p className="mt-4 rounded-lg bg-amber-400/10 px-3 py-2 text-sm text-amber-200">
                  MFA is required for the other platform routes. Complete setup before continuing.
                </p>
              ) : null}
            </section>
          ) : null}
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
