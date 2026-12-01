'use client';

import { createApiClient } from '@gym-saas/api-client';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import {
  apiErrorMessage,
  AuthHelpCard,
  AuthShell,
  GoogleSignInButton,
  LINKED_WHATSAPP_COPY,
  otpPath,
  PasswordLoginPaused,
} from '../../components/auth-shell';

/** Same-origin BFF: the client never calls the upstream API directly. */
const staffApi = createApiClient({ baseUrl: '/api/auth' });

type Envelope = { data?: unknown; error?: { code?: string; message?: string } };

const fieldClass =
  'mt-1.5 w-full rounded-xl border border-white/10 bg-surface px-3.5 py-3 text-sm text-slate-100 outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20';

const primaryButton =
  'w-full rounded-full bg-accent px-5 py-3 text-sm font-semibold text-surface transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60';

const secondaryLink =
  'inline-flex items-center justify-center rounded-full border border-white/20 px-5 py-2.5 text-sm transition hover:border-accent hover:text-accent';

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

function friendlyError(code: string, message: string): string {
  if (code === 'PASSWORD_LOGIN_DISABLED') {
    return 'Password sign-in is paused until production is ready. No password was accepted.';
  }
  if (/invalid email or password/i.test(message)) {
    return 'Email or password was not recognised. Check both and try again.';
  }
  return `${code}: ${message}`;
}

export function StaffLoginForm({
  next,
  passwordLoginEnabled,
  signedOut,
}: {
  next: string;
  passwordLoginEnabled: boolean;
  signedOut?: '1' | 'all';
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [verified, setVerified] = useState(false);
  const [linkedWhatsapp, setLinkedWhatsapp] = useState('');
  const [googleBusy, setGoogleBusy] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setVerified(params.get('verified') === '1');
    const number = params.get('whatsappNumber');
    if (number) setLinkedWhatsapp(number);
  }, []);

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
        }),
      });
      const payload: unknown = await response.json().catch(() => null);
      if (!response.ok) {
        const failure = (payload as Envelope | null)?.error;
        const failureCode = failure?.code ?? 'REQUEST_FAILED';
        const failureMessage = failure?.message ?? `Sign-in failed (${response.status})`;
        setError(friendlyError(failureCode, failureMessage));
        return;
      }
      if (!identityOf(payload)) {
        setError('RESPONSE_INVALID: Staff sign-in returned no usable identity');
        return;
      }
      window.location.assign(next);
    } catch (cause) {
      setError(apiErrorMessage(cause, 'Unable to reach the staff API'));
    } finally {
      setBusy(false);
    }
  };

  const startGoogle = async () => {
    setGoogleBusy(true);
    setError('');
    try {
      const result = await staffApi.auth.googleStart({ audience: 'STAFF', purpose: 'LOGIN' });
      const url = new URL(result.authorizationUrl);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        throw new Error('Google sign-in returned an unusable URL');
      }
      window.location.assign(url.toString());
    } catch (cause) {
      setError(apiErrorMessage(cause, 'Google sign-in is unavailable right now'));
    } finally {
      setGoogleBusy(false);
    }
  };

  const help = (
    <AuthHelpCard
      title="Quick guide"
      items={
        passwordLoginEnabled
          ? [
              'Use your work email and password, or request an email code.',
              'Google sign-in uses the account linked to your organization.',
              LINKED_WHATSAPP_COPY,
            ]
          : [
              'No password or code is requested while sign-in is paused.',
              'Existing sessions keep working; refresh, logout and account details stay available.',
              'Email codes, Google sign-in and linked WhatsApp numbers are paused here too.',
              'Platform operators should use the separate Super Admin sign-in.',
            ]
      }
      footer={
        <p className="text-slate-400">
          Need the platform console?{' '}
          <Link href="/super-admin/login" className="font-medium text-accent hover:underline">
            Go to Super Admin
          </Link>
        </p>
      }
    />
  );

  return (
    <AuthShell
      eyebrow="Gym SaaS · Staff"
      title="Staff sign-in"
      description={
        passwordLoginEnabled
          ? 'Sign in with your work email and password. An email code, Google and linked WhatsApp numbers are also available.'
          : 'Your workspace is ready. Password sign-in is paused by the server; use an existing session or review platform sign-in.'
      }
      help={help}
      compact
    >
      {signedOut ? (
        <p
          role="status"
          className="mt-6 rounded-xl border border-emerald-400/40 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-100"
        >
          {signedOut === 'all'
            ? 'You have been signed out everywhere. All active sessions were revoked.'
            : 'You have been signed out. Sign in again when you are ready.'}
        </p>
      ) : null}
      {passwordLoginEnabled && verified ? (
        <p
          role="status"
          aria-live="polite"
          className="mt-6 rounded-xl border border-emerald-400/40 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-100"
        >
          Email verified. You can sign in now.
        </p>
      ) : null}
      {passwordLoginEnabled ? (
        <>
          <form onSubmit={submit} className="mt-7 rounded-2xl border border-white/10 bg-surface/40 p-5 sm:p-6">
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium text-slate-300">
                Work email
                <input
                  className={fieldClass}
                  type="email"
                  required
                  autoFocus
                  autoComplete="username"
                  inputMode="email"
                  placeholder="you@yourgym.com"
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
            <button type="submit" disabled={busy} className={primaryButton}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
            <Link href="/forgot-password" className="font-medium text-accent hover:underline">
              Forgot password?
            </Link>
            <Link href="/register" className="font-medium text-accent hover:underline">
              New gym owner? Start your free trial
            </Link>
          </div>

          <details className="mt-5">
            <summary className="cursor-pointer text-sm font-medium text-accent">
              More sign-in options
            </summary>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <Link
                href={otpPath({
                  channel: 'EMAIL',
                  purpose: 'PASSWORDLESS_LOGIN',
                  email: email.trim(),
                  next,
                })}
                className={secondaryLink}
              >
                Email me a sign-in code
              </Link>
              <GoogleSignInButton onClick={() => void startGoogle()} busy={googleBusy} />
            </div>
            {linkedWhatsapp ? (
              <Link
                href={otpPath({
                  channel: 'WHATSAPP',
                  purpose: 'WHATSAPP_LOGIN',
                  whatsappNumber: linkedWhatsapp,
                  next,
                })}
                className={`${secondaryLink} mt-3`}
              >
                Use a WhatsApp code
              </Link>
            ) : (
              <p className="mt-4 text-xs leading-5 text-slate-500">{LINKED_WHATSAPP_COPY}</p>
            )}
          </details>
          <p className="mt-4 text-[11px] text-slate-500">
            By continuing you agree to the Terms and Privacy Policy. Sign-in codes and provider
            redirects are handled by the server.
          </p>
        </>
      ) : (
        <PasswordLoginPaused
          audience="Staff"
          alternateHref="/super-admin/login"
          alternateLabel="Platform sign-in"
        />
      )}
    </AuthShell>
  );
}
