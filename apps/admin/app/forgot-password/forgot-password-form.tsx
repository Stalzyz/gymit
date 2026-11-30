'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { AuthHelpCard, AuthShell } from '../../components/auth-shell';

const fieldClass =
  'mt-1.5 w-full rounded-xl border border-white/10 bg-surface px-3.5 py-3 text-sm text-slate-100 outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20';

const primaryButton =
  'w-full rounded-full bg-accent px-5 py-3 text-sm font-semibold text-surface transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60';

type Envelope = { error?: { message?: string } };

export function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => null)) as Envelope | null;
        setError(payload?.error?.message ?? `Request failed (${response.status})`);
        return;
      }
      setSent(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to reach the recovery API');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      eyebrow="Gym SaaS · Account recovery"
      title="Reset your password"
      description="Enter your work email. If an account exists, a single-use reset link will be sent."
      help={
        <AuthHelpCard
          title="Recovery safety"
          items={[
            'Reset links expire after 30 minutes and can be used once.',
            'A successful reset signs you out of other sessions.',
            'We do not reveal whether an email address is registered.',
          ]}
          footer={
            <p className="text-slate-400">
              Remembered it?{' '}
              <Link href="/login" className="font-medium text-accent hover:underline">
                Back to sign-in
              </Link>
            </p>
          }
        />
      }
    >
      {sent ? (
        <section
          role="status"
          className="mt-7 rounded-2xl border border-emerald-400/40 bg-emerald-400/10 p-5"
        >
          <h2 className="text-xl font-medium">Check your inbox</h2>
          <p className="mt-2 text-sm leading-6 text-emerald-100/80">
            If an account exists for that address, a reset link is on its way. The link expires
            shortly and works only once.
          </p>
        </section>
      ) : (
        <form onSubmit={submit} className="mt-7 space-y-4 rounded-2xl border border-white/10 bg-surface/40 p-5 sm:p-6">
          <label className="block text-sm font-medium text-slate-300">
            Work email
            <input className={fieldClass} type="email" required autoComplete="username" inputMode="email" value={email} onChange={(event) => setEmail(event.target.value)} />
          </label>
          <p aria-live="polite" className="min-h-5 text-sm text-rose-300">{error}</p>
          <button type="submit" className={primaryButton} disabled={busy}>
            {busy ? 'Sending link…' : 'Send reset link'}
          </button>
        </form>
      )}
    </AuthShell>
  );
}
