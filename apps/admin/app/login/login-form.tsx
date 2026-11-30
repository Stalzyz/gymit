'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';

type Envelope = { data?: unknown; error?: { code?: string; message?: string } };

const fieldClass =
  'mt-1 w-full rounded-lg border border-white/10 bg-surface px-3 py-2 text-sm text-slate-100 outline-none focus:border-accent';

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

export function StaffLoginForm({ next }: { next: string }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showSecondFactor, setShowSecondFactor] = useState(false);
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
        setError(`${failureCode}: ${failureMessage}`);
        if (/mfa|second factor|authenticator|recovery code/i.test(`${failureCode} ${failureMessage}`)) {
          setShowSecondFactor(true);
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

  return (
    <main className="mx-auto max-w-md px-6 py-16">
      <p className="text-sm uppercase tracking-[0.2em] text-accent">Gym SaaS · Staff</p>
      <h1 className="mt-3 text-4xl font-semibold">Staff sign-in</h1>
      <p className="mt-4 text-sm text-slate-400">
        Credentials are checked by the API. Session cookies are httpOnly and never read by
        JavaScript.
      </p>

      <form onSubmit={submit} className="mt-8 rounded-2xl border border-white/10 bg-panel p-6">
        <label className="block text-sm text-slate-300">
          Work email
          <input
            className={fieldClass}
            type="email"
            required
            autoComplete="username"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
          />
        </label>
        <label className="mt-4 block text-sm text-slate-300">
          Password
          <div className="mt-1 flex gap-2">
            <input
              className={`${fieldClass} mt-0 flex-1`}
              type={showPassword ? 'text' : 'password'}
              required
              autoComplete="current-password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
            <button
              type="button"
              className="rounded-lg border border-white/10 px-3 text-xs text-slate-300 hover:text-accent"
              onClick={() => setShowPassword((value) => !value)}
            >
              {showPassword ? 'Hide' : 'Show'}
            </button>
          </div>
        </label>

        <fieldset
          className={`mt-5 rounded-xl border p-4 ${
            showSecondFactor ? 'border-amber-400/60 bg-amber-400/5' : 'border-white/10'
          }`}
        >
          <legend className="px-1 text-xs text-slate-400">Second factor (if enabled)</legend>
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
          <label className="mt-3 block text-sm text-slate-300">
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
          {showSecondFactor ? (
            <p className="mt-3 text-xs text-amber-300">
              This account requires a second factor. Enter a current authenticator code or an unused
              recovery code and sign in again.
            </p>
          ) : null}
        </fieldset>

        <p aria-live="polite" className="mt-5 min-h-5 text-sm text-rose-400">
          {error}
        </p>
        <button
          type="submit"
          disabled={busy}
          className="mt-2 w-full rounded-full border border-accent px-5 py-2 text-sm text-accent hover:bg-accent hover:text-surface disabled:opacity-60"
        >
          {busy ? 'Signing in…' : 'Sign in'}
        </button>
      </form>

      <p className="mt-6 text-xs text-slate-500">
        Platform operators use{' '}
        <Link href="/super-admin/login" className="text-accent hover:underline">
          Super Admin sign-in
        </Link>
        . No account yet? Ask your organization owner to invite you.
      </p>
    </main>
  );
}
