'use client';

import type { PlatformIdentity } from '@gym-saas/types';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';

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
    typeof mfaEnabled !== 'boolean'
  ) {
    return null;
  }
  return { platformUserId, email, role, mfaEnabled };
};

const isSecondFactorError = (code: string, message: string): boolean =>
  code === 'MFA_REQUIRED' || /second factor|mfa|authenticator|recovery code/i.test(`${code} ${message}`);

const fieldClass =
  'mt-1 w-full rounded-lg border border-white/10 bg-surface px-3 py-2 text-sm text-slate-100 outline-none focus:border-accent';

export default function SuperAdminLoginForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [identity, setIdentity] = useState<PlatformIdentity | null>(null);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [showSecondFactor, setShowSecondFactor] = useState(false);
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
          email,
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
        setError(`${failureCode}: ${failureMessage}`);
        setShowSecondFactor(isSecondFactorError(failureCode, failureMessage));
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
      setShowSecondFactor(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to reach the platform API');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm uppercase tracking-[0.2em] text-accent">Gym SaaS · Platform</p>
        <Link href="/" className="text-sm text-slate-300 hover:text-accent">
          ← Operations dashboard
        </Link>
      </div>
      <h1 className="mt-3 text-4xl font-semibold">Super Admin sign-in</h1>
      <p className="mt-4 text-slate-400">
        Platform credentials are checked by the API. A session cookie is set server-to-server; the
        browser never reads it.
      </p>

      <form onSubmit={submit} className="mt-8 rounded-2xl border border-white/10 bg-panel p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm text-slate-300">
            Platform email
            <input
              className={fieldClass}
              type="email"
              required
              autoComplete="username"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
            />
          </label>
          <label className="block text-sm text-slate-300">
            Password
            <input
              className={fieldClass}
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
        </div>

        <fieldset
          className={`mt-5 rounded-xl border p-4 ${
            showSecondFactor ? 'border-amber-400/60 bg-amber-400/5' : 'border-white/10'
          }`}
        >
          <legend className="px-1 text-sm text-slate-300">Second factor (optional unless required)</legend>
          <div className="grid gap-4 sm:grid-cols-2">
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
          </div>
          {showSecondFactor ? (
            <p className="mt-3 text-sm text-amber-300">
              This account requires a second factor. Enter a current authenticator code or an unused
              recovery code and sign in again.
            </p>
          ) : null}
        </fieldset>

        {error ? <p className="mt-5 text-sm text-rose-400">{error}</p> : null}

        <button
          type="submit"
          disabled={submitting}
          className="mt-6 rounded-full border border-accent px-5 py-2 text-sm text-accent hover:bg-accent hover:text-surface disabled:opacity-60"
        >
          {submitting ? 'Signing in…' : 'Sign in'}
        </button>
      </form>

      {identity ? (
        <section className="mt-6 rounded-2xl border border-accent/40 bg-panel p-6">
          <h2 className="text-lg font-medium">Signed in</h2>
          <div className="mt-3 space-y-1 text-sm text-slate-300">
            <p>Email: {identity.email}</p>
            <p>Role: {identity.role}</p>
            <p>Platform user: {identity.platformUserId}</p>
            <p>MFA enabled: {identity.mfaEnabled ? 'yes' : 'no'}</p>
          </div>
          <div className="mt-5 flex flex-wrap gap-3 text-sm">
            <Link
              href="/super-admin"
              className="rounded-full border border-white/10 px-4 py-2 hover:border-accent hover:text-accent"
            >
              Open platform dashboard
            </Link>
            <Link
              href="/super-admin/mfa"
              className="rounded-full border border-white/10 px-4 py-2 hover:border-accent hover:text-accent"
            >
              {identity.mfaEnabled ? 'MFA settings' : 'Set up MFA'}
            </Link>
          </div>
          {mfaRequired ? (
            <p className="mt-4 text-sm text-amber-300">
              MFA is required for the other platform routes. Complete setup before continuing.
            </p>
          ) : null}
        </section>
      ) : null}
    </main>
  );
}
