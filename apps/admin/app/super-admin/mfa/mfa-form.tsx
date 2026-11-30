'use client';

import type { MfaSetupResult } from '@gym-saas/api-client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const readString = (value: unknown): string => (typeof value === 'string' ? value : '');

const failureOf = (payload: unknown, status: number): string => {
  const failure = asRecord(asRecord(payload)?.error);
  const code = readString(failure?.code) || 'REQUEST_FAILED';
  const message = readString(failure?.message) || `Request failed (${status})`;
  return `${code}: ${message}`;
};

const fieldClass =
  'mt-1 w-full rounded-lg border border-white/10 bg-surface px-3 py-2 text-sm text-slate-100 outline-none focus:border-accent';

export default function SuperAdminMfaForm() {
  const [setup, setSetup] = useState<MfaSetupResult | null>(null);
  const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'setup' | 'enable' | null>(null);

  const startSetup = async (): Promise<void> => {
    setBusy('setup');
    setError(null);
    setRecoveryCodes(null);
    try {
      const response = await fetch('/api/platform/super-admin/mfa/setup', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setError(failureOf(payload, response.status));
        return;
      }
      const data = asRecord(asRecord(payload)?.data);
      const secret = readString(data?.secret);
      const uri = readString(data?.uri);
      if (!secret || !uri) {
        setError('RESPONSE_INVALID: MFA setup returned no secret or provisioning URI');
        return;
      }
      setSetup({ secret, uri });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to reach the platform API');
    } finally {
      setBusy(null);
    }
  };

  const enable = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    setBusy('enable');
    setError(null);
    try {
      const response = await fetch('/api/platform/super-admin/mfa/enable', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        setError(failureOf(payload, response.status));
        return;
      }
      const data = asRecord(asRecord(payload)?.data);
      const rawCodes = data?.recoveryCodes;
      const nextCodes = Array.isArray(rawCodes)
        ? rawCodes.filter((item): item is string => typeof item === 'string')
        : [];
      if (nextCodes.length === 0) {
        setError('RESPONSE_INVALID: MFA enable returned no recovery codes');
        return;
      }
      setRecoveryCodes(nextCodes);
      setCode('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to reach the platform API');
    } finally {
      setBusy(null);
    }
  };

  return (
    <main className="mx-auto max-w-2xl px-6 py-16">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm uppercase tracking-[0.2em] text-accent">Gym SaaS · Platform</p>
        <Link href="/super-admin/login" className="text-sm text-slate-300 hover:text-accent">
          ← Super Admin sign-in
        </Link>
      </div>
      <h1 className="mt-3 text-4xl font-semibold">Platform MFA</h1>
      <p className="mt-4 text-slate-400">
        Super Admin MFA is mandatory before the other platform routes can be used. Generate a secret,
        add it to your authenticator app, then enable it with a current code.
      </p>

      <section className="mt-8 rounded-2xl border border-white/10 bg-panel p-6">
        <h2 className="text-lg font-medium">1. Generate setup secret</h2>
        <p className="mt-2 text-sm text-slate-400">
          Generating a new secret replaces any pending (not-yet-enabled) secret.
        </p>
        <button
          type="button"
          onClick={startSetup}
          disabled={busy !== null}
          className="mt-4 rounded-full border border-accent px-5 py-2 text-sm text-accent hover:bg-accent hover:text-surface disabled:opacity-60"
        >
          {busy === 'setup' ? 'Generating…' : 'Generate secret'}
        </button>

        {setup ? (
          <div className="mt-5 space-y-3 rounded-xl border border-white/10 p-4 text-sm">
            <p>
              <span className="text-slate-400">Secret: </span>
              <code className="break-all text-accent">{setup.secret}</code>
            </p>
            <p>
              <span className="text-slate-400">Provisioning URI: </span>
              <code className="break-all text-slate-300">{setup.uri}</code>
            </p>
          </div>
        ) : null}
      </section>

      <form onSubmit={enable} className="mt-6 rounded-2xl border border-white/10 bg-panel p-6">
        <h2 className="text-lg font-medium">2. Enable MFA</h2>
        <label className="mt-4 block text-sm text-slate-300">
          Authenticator code
          <input
            className={fieldClass}
            type="text"
            required
            inputMode="numeric"
            autoComplete="one-time-code"
            placeholder="6–8 digits"
            value={code}
            onChange={(event) => setCode(event.target.value)}
          />
        </label>
        {error ? <p className="mt-4 text-sm text-rose-400">{error}</p> : null}
        <button
          type="submit"
          disabled={busy !== null || !setup}
          className="mt-5 rounded-full border border-accent px-5 py-2 text-sm text-accent hover:bg-accent hover:text-surface disabled:opacity-60"
        >
          {busy === 'enable' ? 'Enabling…' : 'Enable MFA'}
        </button>
      </form>

      {recoveryCodes ? (
        <section className="mt-6 rounded-2xl border border-accent/40 bg-panel p-6">
          <h2 className="text-lg font-medium">One-time recovery codes</h2>
          <p className="mt-2 text-sm text-slate-400">
            Store these now — each code works once and will not be shown again.
          </p>
          <ul className="mt-4 grid gap-2 sm:grid-cols-2">
            {recoveryCodes.map((recoveryCode) => (
              <li key={recoveryCode} className="rounded-lg border border-white/10 px-3 py-2">
                <code className="text-sm text-accent">{recoveryCode}</code>
              </li>
            ))}
          </ul>
          <Link
            href="/super-admin"
            className="mt-5 inline-block rounded-full border border-white/10 px-4 py-2 text-sm hover:border-accent hover:text-accent"
          >
            Open platform dashboard
          </Link>
        </section>
      ) : null}
    </main>
  );
}
