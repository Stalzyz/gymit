'use client';

import { createApiClient } from '@gym-saas/api-client';
import type {
  AuthOtpAudienceValue,
  AuthOtpChannelValue,
  AuthOtpPurposeValue,
  AuthOtpRequestInput,
} from '@gym-saas/types';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import {
  apiErrorMessage,
  AuthDivider,
  AuthError,
  AuthHelpCard,
  AuthNotice,
  AuthOutlineButton,
  AuthShell,
  LINKED_WHATSAPP_COPY,
  OtpCodeField,
  OtpResendControl,
  safeLocalPath,
} from '../../components/auth-shell';

/** The BFF normalizes `/api/v1/...` before forwarding, so these roots map to
 * `auth/otp/*`, `super-admin/otp/*` and `member/auth/otp/*` on the API. */
const staffOtp = createApiClient({ baseUrl: '/api/auth' }).auth;
const platformOtp = createApiClient({ baseUrl: '/api/platform' }).platform;
const memberOtp = createApiClient({ baseUrl: '/api/member' }).memberAuth;

type OtpClient = {
  requestOtp: (input: AuthOtpRequestInput) => Promise<{ challengeId: string; maskedDestination: string; resendAt: string }>;
  resendOtp: (challengeId: string) => Promise<{ challengeId: string; maskedDestination: string; resendAt: string }>;
  verifyOtp: (input: { challengeId: string; code: string }) => Promise<unknown>;
};

const first = (value?: string | string[]): string =>
  Array.isArray(value) ? (value[0] ?? '') : (value ?? '');

const AUDIENCES: AuthOtpAudienceValue[] = ['STAFF', 'MEMBER', 'PLATFORM'];
const PURPOSES: AuthOtpPurposeValue[] = [
  'EMAIL_VERIFICATION',
  'PASSWORDLESS_LOGIN',
  'PASSWORD_RECOVERY',
  'WHATSAPP_VERIFICATION',
  'WHATSAPP_LOGIN',
];

function clientFor(audience: AuthOtpAudienceValue): OtpClient {
  if (audience === 'PLATFORM') return platformOtp as OtpClient;
  if (audience === 'MEMBER') return memberOtp as OtpClient;
  return staffOtp as OtpClient;
}

function titleFor(purpose: AuthOtpPurposeValue): string {
  if (purpose === 'EMAIL_VERIFICATION') return 'Verify your email';
  if (purpose === 'PASSWORD_RECOVERY') return 'Confirm it is you';
  if (purpose === 'WHATSAPP_VERIFICATION') return 'Verify your WhatsApp number';
  if (purpose === 'WHATSAPP_LOGIN') return 'Sign in with WhatsApp';
  return 'Sign in with an email code';
}

export function VerifyOtpForm({
  channel: channelParam,
  purpose: purposeParam,
  email,
  whatsappNumber,
  challengeId: challengeIdParam,
  next,
  audience: audienceParam,
}: {
  channel?: string | string[];
  purpose?: string | string[];
  email?: string | string[];
  whatsappNumber?: string | string[];
  challengeId?: string | string[];
  next?: string | string[];
  audience?: string | string[];
}) {
  const rawAudience = first(audienceParam);
  const audience: AuthOtpAudienceValue = AUDIENCES.includes(rawAudience as AuthOtpAudienceValue)
    ? (rawAudience as AuthOtpAudienceValue)
    : 'STAFF';
  const channel: AuthOtpChannelValue = first(channelParam) === 'WHATSAPP' ? 'WHATSAPP' : 'EMAIL';
  const rawPurpose = first(purposeParam);
  const purpose: AuthOtpPurposeValue = PURPOSES.includes(rawPurpose as AuthOtpPurposeValue)
    ? (rawPurpose as AuthOtpPurposeValue)
    : 'PASSWORDLESS_LOGIN';
  const initialDestination = channel === 'EMAIL' ? first(email) : first(whatsappNumber);
  const initialChallengeId = first(challengeIdParam);

  const [destination, setDestination] = useState(initialDestination);
  const [challengeId, setChallengeId] = useState(initialChallengeId);
  const [maskedDestination, setMaskedDestination] = useState(initialDestination);
  const [resendAt, setResendAt] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [done, setDone] = useState(false);
  const [busy, setBusy] = useState(false);
  const [resending, setResending] = useState(false);

  const client = clientFor(audience);

  useEffect(() => {
    if (!resendAt) return;
    const update = () => {
      const target = new Date(resendAt).getTime();
      setSecondsLeft(
        Number.isFinite(target) ? Math.max(0, Math.ceil((target - Date.now()) / 1000)) : 0,
      );
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [resendAt]);

  const requestCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const value = destination.trim();
    if (!value) {
      setError(channel === 'EMAIL' ? 'Enter your email address.' : 'Enter your linked WhatsApp number.');
      return;
    }
    setBusy(true);
    setError('');
    setStatus('');
    try {
      const input: AuthOtpRequestInput = {
        audience,
        channel,
        purpose,
        ...(channel === 'EMAIL' ? { email: value } : { whatsappNumber: value }),
      };
      const result = await client.requestOtp(input);
      setChallengeId(result.challengeId);
      setMaskedDestination(result.maskedDestination);
      setResendAt(result.resendAt);
      setCode('');
      setStatus(`Code sent to ${result.maskedDestination}.`);
    } catch (cause) {
      setError(apiErrorMessage(cause, 'Unable to request a code'));
    } finally {
      setBusy(false);
    }
  };

  const resendCode = async () => {
    if (!challengeId) return;
    setResending(true);
    setError('');
    try {
      const result = await client.resendOtp(challengeId);
      setChallengeId(result.challengeId);
      setMaskedDestination(result.maskedDestination);
      setResendAt(result.resendAt);
      setCode('');
      setStatus(`A fresh code was sent to ${result.maskedDestination}.`);
    } catch (cause) {
      setError(apiErrorMessage(cause, 'Unable to resend the code'));
    } finally {
      setResending(false);
    }
  };

  const verifyCode = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setError('Enter all six digits of the code.');
      return;
    }
    setBusy(true);
    setError('');
    try {
      await client.verifyOtp({ challengeId, code });
      setStatus('Verification complete.');
      if (purpose === 'EMAIL_VERIFICATION') {
        window.location.assign('/login?verified=1');
      } else if (purpose === 'PASSWORD_RECOVERY') {
        window.location.assign(`/reset-password?challengeId=${encodeURIComponent(challengeId)}`);
      } else if (purpose === 'PASSWORDLESS_LOGIN' || purpose === 'WHATSAPP_LOGIN') {
        window.location.assign(safeLocalPath(first(next)));
      } else {
        setDone(true);
      }
    } catch (cause) {
      setError(apiErrorMessage(cause, 'Unable to verify the code'));
    } finally {
      setBusy(false);
    }
  };

  const help = (
    <AuthHelpCard
      title="Verification help"
      items={[
        'Codes are six digits and expire shortly after they are sent.',
        'Use the address or linked number shown on this page.',
        'You can request a fresh code once the cooldown has passed.',
        'Ask your administrator if the destination is no longer available.',
      ]}
      footer={
        <p className="text-slate-400">
          <Link
            href={audience === 'PLATFORM' ? '/super-admin/login' : '/login'}
            className="font-medium text-accent hover:underline"
          >
            Back to sign-in
          </Link>
        </p>
      }
    />
  );

  return (
    <AuthShell
      eyebrow="Gym SaaS · Verification"
      title={titleFor(purpose)}
      description={
        channel === 'EMAIL'
          ? 'Enter the one-time code from your email. Your session is created by the server after verification.'
          : 'Enter the one-time code sent to your linked WhatsApp number.'
      }
      help={help}
    >
      {done ? (
        <AuthNotice tone="success" heading="WhatsApp number verified">
          <p>Your linked number is verified and can be used for future sign-ins.</p>
          <Link href="/login" className="mt-3 inline-block font-medium text-accent hover:underline">
            Continue to sign-in
          </Link>
        </AuthNotice>
      ) : null}

      {!done && status ? (
        <p role="status" aria-live="polite" className="mt-6 rounded-xl border border-sky-400/40 bg-sky-400/10 px-4 py-3 text-sm text-sky-100">
          {status}
        </p>
      ) : null}

      {!done && channel === 'WHATSAPP' && !initialDestination && !challengeId ? (
        <AuthNotice tone="warning" heading="No linked WhatsApp number">
          <p>{LINKED_WHATSAPP_COPY} Ask your gym to link and verify a number first.</p>
        </AuthNotice>
      ) : null}

      {!done && (channel === 'EMAIL' || initialDestination || challengeId) ? (
        challengeId ? (
          <form onSubmit={verifyCode} className="mt-7 space-y-4 rounded-2xl border border-white/10 bg-surface/40 p-5 sm:p-6">
            <p className="text-sm text-slate-300">
              Code sent to <span className="font-medium text-slate-100">{maskedDestination || 'your destination'}</span>.
            </p>
            <OtpCodeField value={code} onChange={setCode} autoFocus />
            <AuthError message={error} />
            <button type="submit" className="w-full rounded-full bg-accent px-5 py-3 text-sm font-semibold text-surface transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60" disabled={busy}>
              {busy ? 'Verifying…' : 'Verify and continue'}
            </button>
            <OtpResendControl
              secondsLeft={secondsLeft}
              busy={resending}
              onResend={() => void resendCode()}
            />
            <AuthOutlineButton
              label="Use a different destination"
              onClick={() => {
                setChallengeId('');
                setMaskedDestination('');
                setResendAt('');
                setSecondsLeft(0);
                setCode('');
                setStatus('');
                setError('');
              }}
              disabled={busy || resending}
              fullWidth
            />
          </form>
        ) : (
          <form onSubmit={requestCode} className="mt-7 space-y-4 rounded-2xl border border-white/10 bg-surface/40 p-5 sm:p-6">
            <label className="block text-sm font-medium text-slate-300">
              {channel === 'EMAIL' ? 'Email address' : 'Linked WhatsApp number'}
              <input
                className="mt-1.5 w-full rounded-xl border border-white/10 bg-surface px-3.5 py-3 text-sm text-slate-100 outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20"
                type={channel === 'EMAIL' ? 'email' : 'tel'}
                required
                autoComplete={channel === 'EMAIL' ? 'username' : 'tel'}
                inputMode={channel === 'EMAIL' ? 'email' : 'tel'}
                placeholder={channel === 'EMAIL' ? 'you@yourgym.com' : '+91 98765 43210'}
                value={destination}
                onChange={(event) => setDestination(event.target.value)}
              />
            </label>
            {channel === 'WHATSAPP' ? (
              <p className="text-xs leading-5 text-slate-400">{LINKED_WHATSAPP_COPY}</p>
            ) : null}
            <AuthError message={error} />
            <button type="submit" className="w-full rounded-full bg-accent px-5 py-3 text-sm font-semibold text-surface transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60" disabled={busy}>
              {busy ? 'Sending code…' : 'Send code'}
            </button>
          </form>
        )
      ) : null}

      {!done ? <AuthDivider /> : null}
      {!done ? (
        <div className="flex flex-wrap gap-3 text-xs text-slate-400">
          <Link
            href={audience === 'PLATFORM' ? '/super-admin/login' : '/login'}
            className="font-medium text-accent hover:underline"
          >
            Use your password instead
          </Link>
          <Link href="/register" className="font-medium text-accent hover:underline">
            Create an account
          </Link>
        </div>
      ) : null}
    </AuthShell>
  );
}
