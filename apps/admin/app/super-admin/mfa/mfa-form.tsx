'use client';

import type { MfaSetupResult } from '@gym-saas/api-client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import {
  AuthHelpCard,
  AuthShell,
} from '../../../components/auth-shell';

const asRecord = (value: unknown): Record<string, unknown> | null =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

const readString = (value: unknown): string => (typeof value === 'string' ? value : '');

const failureOf = (payload: unknown, status: number): string => {
  const failure = asRecord(asRecord(payload)?.error);
  const code = readString(failure?.code) || 'REQUEST_FAILED';
  const message = readString(failure?.message) || `Request failed (${status})`;
  if (code === 'PASSWORD_LOGIN_DISABLED') {
    return 'Platform sign-in is paused. Sign in with an active session before setting up MFA.';
  }
  return `${code}: ${message}`;
};

const fieldClass =
  'mt-1.5 w-full rounded-xl border border-white/10 bg-surface px-3.5 py-3 text-sm text-slate-100 outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20';

const stepCard =
  'rounded-2xl border border-white/10 bg-surface/40 p-5 sm:p-6';

const stepLabel = (n: number, title: string, done: boolean): string =>
  `${done ? '✓' : n}. ${title}`;

export default function SuperAdminMfaForm() {
  const [setup, setSetup] = useState<MfaSetupResult | null>(null);
  const [revealSecret, setRevealSecret] = useState(false);
  const [code, setCode] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState('');
  const [busy, setBusy] = useState<'setup' | 'enable' | null>(null);

  const copy = async (label: string, value: string): Promise<void> => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(label);
    } catch {
      setCopied('Select the text and copy it manually');
    }
  };

  const startSetup = async (): Promise<void> => {
    setBusy('setup');
    setError(null);
    setRecoveryCodes(null);
    setCopied('');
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
      setRevealSecret(false);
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

  const help = (
    <AuthHelpCard
      title="Before you start"
      items={[
        'Sign in to the platform console first; MFA setup uses that secure session.',
        'Have your authenticator app open. It accepts a 6–8 digit code.',
        'Generating a new secret replaces any pending secret that was not enabled yet.',
        'Store recovery codes somewhere safe — each one works once.',
      ]}
      footer={
        <p className="text-slate-400">
          <Link href="/super-admin" className="font-medium text-accent hover:underline">
            Back to platform dashboard
          </Link>
        </p>
      }
    />
  );

  return (
    <AuthShell
      eyebrow="Gym SaaS · Platform"
      title="Set up two-step verification"
      description="Mandatory for platform operators. Four short steps: generate a secret, add it to your authenticator, confirm a code, then save your recovery codes."
      help={help}
    >
      <p aria-live="polite" className="mt-6 min-h-5 text-sm text-rose-300">
        {error}
      </p>
      {copied ? (
        <p role="status" className="text-sm text-emerald-300">
          {copied}
        </p>
      ) : null}

      <div className="mt-3 space-y-5">
        <section className={stepCard}>
          <h2 className="text-lg font-medium">
            {stepLabel(1, 'Generate your secret', setup !== null)}
          </h2>
          <p className="mt-2 text-sm leading-6 text-slate-400">
            Generating replaces only a pending secret. An already-enabled MFA setup stays active
            until you confirm a new code.
          </p>
          <button
            type="button"
            onClick={() => void startSetup()}
            disabled={busy !== null}
            className="mt-4 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-surface transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy === 'setup' ? 'Generating…' : setup ? 'Generate a new secret' : 'Generate secret'}
          </button>

          {setup ? (
            <div className="mt-5 space-y-3 rounded-xl border border-white/10 bg-surface/60 p-4 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-slate-400">Secret key</span>
                <div className="flex gap-3 text-xs">
                  <button
                    type="button"
                    className="text-accent hover:underline"
                    onClick={() => setRevealSecret((value) => !value)}
                  >
                    {revealSecret ? 'Hide' : 'Show'}
                  </button>
                  <button
                    type="button"
                    className="text-accent hover:underline"
                    onClick={() => void copy('Secret copied', setup.secret)}
                  >
                    Copy
                  </button>
                </div>
              </div>
              <code className="block break-all text-accent">
                {revealSecret ? setup.secret : '•'.repeat(Math.min(setup.secret.length, 32))}
              </code>
              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-3">
                <span className="text-slate-400">App setup link</span>
                <button
                  type="button"
                  className="text-xs text-accent hover:underline"
                  onClick={() => void copy('Setup link copied', setup.uri)}
                >
                  Copy link
                </button>
              </div>
              <code className="block break-all text-xs text-slate-400">{setup.uri}</code>
            </div>
          ) : null}
        </section>

        <form onSubmit={enable} className={stepCard}>
          <h2 className="text-lg font-medium">
            {stepLabel(2, 'Add to your app', Boolean(recoveryCodes))}
          </h2>
          <p className="mt-2 text-sm leading-6 text-slate-400">
            Add the secret or setup link to your authenticator app, then enter the current code to
            enable two-step verification.
          </p>
          <label className="mt-4 block text-sm font-medium text-slate-300">
            Current authenticator code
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
          <button
            type="submit"
            disabled={busy !== null || !setup}
            className="mt-5 w-full rounded-full bg-accent px-5 py-3 text-sm font-semibold text-surface transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {busy === 'enable' ? 'Enabling…' : 'Enable two-step verification'}
          </button>
          {!setup ? (
            <p className="mt-3 text-xs text-amber-300">
              Generate a secret in step 1 before enabling.
            </p>
          ) : null}
        </form>

        {recoveryCodes ? (
          <section className="rounded-2xl border border-accent/40 bg-panel p-5 sm:p-6">
            <h2 className="text-lg font-medium">
              {stepLabel(3, 'Save your recovery codes', true)}
            </h2>
            <p className="mt-2 text-sm leading-6 text-slate-400">
              Store these now — each code works once and will not be shown again.
            </p>
            <ul className="mt-4 grid gap-2 sm:grid-cols-2">
              {recoveryCodes.map((recoveryCode) => (
                <li key={recoveryCode} className="rounded-lg border border-white/10 px-3 py-2">
                  <code className="text-sm text-accent">{recoveryCode}</code>
                </li>
              ))}
            </ul>
            <div className="mt-5 flex flex-wrap gap-3">
              <button
                type="button"
                className="rounded-full border border-white/20 px-5 py-2.5 text-sm hover:border-accent hover:text-accent"
                onClick={() => void copy('Recovery codes copied', recoveryCodes.join('\n'))}
              >
                Copy all codes
              </button>
              <Link
                href="/super-admin"
                className="rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-surface hover:opacity-90"
              >
                Open platform dashboard
              </Link>
            </div>
          </section>
        ) : null}
      </div>
    </AuthShell>
  );
}
