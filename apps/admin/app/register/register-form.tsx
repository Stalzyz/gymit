'use client';

import type { RegisterInput } from '@gym-saas/types';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { AuthHelpCard, AuthShell, AuthError, otpPath } from '../../components/auth-shell';

const fieldClass =
  'mt-1.5 w-full rounded-xl border border-white/10 bg-surface px-3.5 py-3 text-sm text-slate-100 outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20';

const primaryButton =
  'w-full rounded-full bg-accent px-5 py-3 text-sm font-semibold text-surface transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60';

type Envelope = { error?: { code?: string; message?: string } };

export function RegisterForm() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [whatsappNumber, setWhatsappNumber] = useState('');
  const [skipWhatsapp, setSkipWhatsapp] = useState(false);
  const [organizationName, setOrganizationName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    const trimmedEmail = email.trim();
    const trimmedWhatsapp = whatsappNumber.trim();
    const skipped = skipWhatsapp || trimmedWhatsapp.length === 0;
    try {
      const body: RegisterInput = {
        name: name.trim(),
        email: trimmedEmail,
        organizationName: organizationName.trim(),
        password,
        ...(!skipped ? { whatsappNumber: trimmedWhatsapp } : {}),
        ...(skipped ? { skipWhatsappVerification: true } : {}),
      };
      const response = await fetch('/api/auth/register', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = (await response.json().catch(() => null)) as Envelope | null;
      if (!response.ok) {
        setError(payload?.error?.message ?? `Registration failed (${response.status})`);
        return;
      }
      // Email verification is mandatory before the first staff sign-in.
      window.location.assign(
        otpPath({ channel: 'EMAIL', purpose: 'EMAIL_VERIFICATION', email: trimmedEmail }),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to reach the registration API');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      eyebrow="Gym SaaS · Get started"
      title="Create your gym account"
      description="Set up your owner identity and organization. Verify your email next; WhatsApp is optional and can be skipped."
      help={
        <AuthHelpCard
          title="What happens next"
          items={[
            'Your organization and owner permissions are created together.',
            'An email code is required before your first sign-in.',
            'WhatsApp is optional; skipping it never blocks registration.',
            'Only previously verified WhatsApp numbers can be used for sign-in.',
          ]}
          footer={
            <p className="text-slate-400">
              Already have an account?{' '}
              <Link href="/login" className="font-medium text-accent hover:underline">
                Staff sign-in
              </Link>
            </p>
          }
        />
      }
    >
      <form onSubmit={submit} className="mt-7 space-y-4 rounded-2xl border border-white/10 bg-surface/40 p-5 sm:p-6">
        <label className="block text-sm font-medium text-slate-300">
          Full name
          <input className={fieldClass} required autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-sm font-medium text-slate-300">
            Work email
            <input className={fieldClass} type="email" required autoComplete="username" inputMode="email" value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <label className="block text-sm font-medium text-slate-300">
            Gym name
            <input className={fieldClass} required autoComplete="organization" value={organizationName} onChange={(event) => setOrganizationName(event.target.value)} />
          </label>
        </div>
        <fieldset className="rounded-xl border border-white/10 p-4">
          <legend className="px-1 text-sm font-medium text-slate-300">
            WhatsApp number <span className="font-normal text-slate-500">(optional)</span>
          </legend>
          <p className="text-xs leading-5 text-slate-400">
            Used only for optional WhatsApp verification and sign-in.
          </p>
          <input
            className={`${fieldClass} ${skipWhatsapp ? 'opacity-50' : ''}`}
            type="tel"
            autoComplete="tel"
            inputMode="tel"
            placeholder="+91 98765 43210"
            disabled={skipWhatsapp}
            value={whatsappNumber}
            onChange={(event) => setWhatsappNumber(event.target.value)}
          />
          <label className="mt-3 flex w-fit items-center gap-2 text-sm text-slate-300">
            <input
              type="checkbox"
              className="h-4 w-4 accent-emerald-400"
              checked={skipWhatsapp}
              onChange={(event) => {
                setSkipWhatsapp(event.target.checked);
                if (event.target.checked) setWhatsappNumber('');
              }}
            />
            Skip for now
          </label>
          {skipWhatsapp ? (
            <p role="status" aria-live="polite" className="mt-2 text-xs text-emerald-300">
              WhatsApp verification skipped. You can add and verify a number later.
            </p>
          ) : null}
        </fieldset>
        <label className="block text-sm font-medium text-slate-300">
          Password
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
        <AuthError message={error} />
        <button type="submit" className={primaryButton} disabled={busy}>
          {busy ? 'Creating your workspace…' : 'Create gym account'}
        </button>
      </form>
    </AuthShell>
  );
}
