'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { AuthHelpCard, AuthShell } from '../../components/auth-shell';

const fieldClass =
  'mt-1.5 w-full rounded-xl border border-white/10 bg-surface px-3.5 py-3 text-sm text-slate-100 outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20';

const primaryButton =
  'w-full rounded-full bg-accent px-5 py-3 text-sm font-semibold text-surface transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60';

type Envelope = { error?: { code?: string; message?: string } };

export function RegisterForm() {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [organizationName, setOrganizationName] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/auth/register', {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          ...(phone.trim() ? { phone: phone.trim() } : {}),
          organizationName: organizationName.trim(),
          password,
        }),
      });
      const payload = (await response.json().catch(() => null)) as Envelope | null;
      if (!response.ok) {
        setError(payload?.error?.message ?? `Registration failed (${response.status})`);
        return;
      }
      window.location.assign('/');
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
      description="Set up your owner identity and organization. The API provisions the owner membership and default workspace."
      help={
        <AuthHelpCard
          title="What happens next"
          items={[
            'Your organization and owner permissions are created together.',
            'The first workspace is selected automatically after sign-up.',
            'Staff and trainers are added later through invitations.',
            'Two-step verification can be enabled from your account settings.',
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
            Mobile number
            <input className={fieldClass} type="tel" autoComplete="tel" inputMode="tel" placeholder="+91 98765 43210" value={phone} onChange={(event) => setPhone(event.target.value)} />
          </label>
        </div>
        <label className="block text-sm font-medium text-slate-300">
          Gym name
          <input className={fieldClass} required autoComplete="organization" value={organizationName} onChange={(event) => setOrganizationName(event.target.value)} />
        </label>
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
        <p aria-live="polite" className="min-h-5 text-sm text-rose-300">{error}</p>
        <button type="submit" className={primaryButton} disabled={busy}>
          {busy ? 'Creating your workspace…' : 'Create gym account'}
        </button>
      </form>
    </AuthShell>
  );
}
