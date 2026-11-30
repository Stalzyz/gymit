'use client';

import { createApiClient } from '@gym-saas/api-client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import {
  apiErrorMessage,
  AuthError,
  AuthHelpCard,
  AuthShell,
} from '../../components/auth-shell';

const staffApi = createApiClient({ baseUrl: '/api/auth' });

const fieldClass =
  'mt-1.5 w-full rounded-xl border border-white/10 bg-surface px-3.5 py-3 text-sm text-slate-100 outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20';

const primaryButton =
  'w-full rounded-full bg-accent px-5 py-3 text-sm font-semibold text-surface transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60';

export function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const challenge = await staffApi.auth.requestOtp({
        audience: 'STAFF',
        channel: 'EMAIL',
        purpose: 'PASSWORD_RECOVERY',
        email: email.trim(),
      });
      window.location.assign(
        `/reset-password?challengeId=${encodeURIComponent(challenge.challengeId)}`,
      );
    } catch (cause) {
      setError(apiErrorMessage(cause, 'Unable to request a recovery code'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      eyebrow="Gym SaaS · Account recovery"
      title="Reset your password"
      description="Enter your work email. If an account exists, we send a one-time code by email and take you to the reset page."
      help={
        <AuthHelpCard
          title="Recovery safety"
          items={[
            'Codes expire shortly and can be used once.',
            'A successful reset signs you out of other sessions.',
            'We do not reveal whether an email address is registered.',
            'Only your work email is used for recovery codes.',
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
      <form onSubmit={submit} className="mt-7 space-y-4 rounded-2xl border border-white/10 bg-surface/40 p-5 sm:p-6">
        <label className="block text-sm font-medium text-slate-300">
          Work email
          <input className={fieldClass} type="email" required autoComplete="username" inputMode="email" value={email} onChange={(event) => setEmail(event.target.value)} />
        </label>
        <AuthError message={error} />
        <button type="submit" className={primaryButton} disabled={busy}>
          {busy ? 'Sending code…' : 'Send recovery code'}
        </button>
      </form>
    </AuthShell>
  );
}
