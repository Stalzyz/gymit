'use client';

import Image from 'next/image';
import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import type { CSSProperties, FormEvent, ReactNode } from 'react';
import type {
  ClassBookingView,
  FitnessClassView,
  HealthQuestionnaireView,
  Invoice,
  MemberAttendanceEntry,
  MemberAuthSession,
  MemberDeviceView,
  MemberMeasurementView,
  MemberNotificationView,
  MemberPortalProfile,
  MemberQrToken,
  MemberReferralView,
  MemberRenewalCheckout,
  MemberSupportView,
  Membership,
  Payment,
  PlanAssignmentView,
} from '@gym-saas/types';
import { api, messageOf } from '@/lib/api';
import { safeBrandTheme } from '@/lib/branding';

type Tab = 'overview' | 'attendance' | 'payments' | 'fitness' | 'health' | 'alerts' | 'support' | 'referrals' | 'devices';
type Envelope<T> = { data: T[]; meta?: { total?: number } };

const TABS: Array<{ id: Tab; label: string }> = [
  { id: 'overview', label: 'Card' },
  { id: 'attendance', label: 'Attendance' },
  { id: 'payments', label: 'Payments' },
  { id: 'fitness', label: 'Fitness' },
  { id: 'health', label: 'Health screening' },
  { id: 'alerts', label: 'Alerts' },
  { id: 'support', label: 'Support' },
  { id: 'referrals', label: 'Referrals' },
  { id: 'devices', label: 'Devices' },
];

const show = (value: unknown): string => {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  return JSON.stringify(value);
};

const shortDate = (value: unknown): string => {
  if (typeof value !== 'string') return '—';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleString();
};

export function MemberApp({
  passwordLoginEnabled,
  signedOut = false,
  adminBaseUrl,
}: {
  passwordLoginEnabled: boolean;
  signedOut?: boolean;
  adminBaseUrl: string;
}) {
  const [session, setSession] = useState<MemberAuthSession | null>(null);
  const [loading, setLoading] = useState(true);

  const loadSession = useCallback(async () => {
    setLoading(true);
    try {
      setSession(await api.memberAuth.me());
    } catch {
      setSession(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadSession();
  }, [loadSession]);

  if (loading) {
    return (
      <main className="mx-auto max-w-md px-5 py-16 text-slate-400">
        Checking your existing session…
      </main>
    );
  }

  if (!session) {
    return (
      <LoginCard
        onAuthenticated={setSession}
        passwordLoginEnabled={passwordLoginEnabled}
        signedOut={signedOut}
        adminBaseUrl={adminBaseUrl}
      />
    );
  }

  const theme = safeBrandTheme(session.organization.theme);
  const themeStyle = {
    '--brand-primary': theme.primaryColor,
    '--brand-secondary': theme.secondaryColor,
    '--brand-accent': theme.accentColor,
    '--brand-background': theme.backgroundColor,
    '--brand-surface': theme.surfaceColor,
    '--brand-text': theme.textColor,
  } as CSSProperties;

  return (
    <div style={themeStyle}>
      <Dashboard
        session={session}
        onLogout={async () => {
          await api.memberAuth.logout();
          window.location.assign('/?signedOut=1');
        }}
        onSessionChanged={loadSession}
      />
    </div>
  );
}

/** Portal chooser: routes to a sign-in surface, never asserts a role claim. */
function PortalSelect({ adminBaseUrl }: { adminBaseUrl: string }) {
  const destinations = (value: string): string => {
    const staff = adminBaseUrl.replace(/\/$/, '');
    if (value === 'SUPER_ADMIN') return `${staff}/super-admin/login`;
    if (value === 'CLIENT') return window.location.origin;
    return `${staff}/login`;
  };
  return (
    <label className="mt-6 block text-sm font-medium text-slate-300">
      Sign in as
      <select
        className="input mt-2"
        defaultValue="CLIENT"
        onChange={(event) => {
          const href = destinations(event.target.value);
          if (href !== window.location.href) window.location.assign(href);
        }}
      >
        <option value="SUPER_ADMIN">Super Admin</option>
        <option value="ADMIN">Admin</option>
        <option value="STAFF">Staff</option>
        <option value="TRAINER">Trainer</option>
        <option value="CLIENT">Client</option>
      </select>
      <span className="mt-2 block text-xs leading-5 text-slate-500">
        Admins, staff and trainers sign in together. Your permissions are resolved by your gym.
      </span>
    </label>
  );
}

function LoginCard({
  onAuthenticated,
  passwordLoginEnabled,
  signedOut = false,
  adminBaseUrl,
}: {
  onAuthenticated: (session: MemberAuthSession) => void;
  passwordLoginEnabled: boolean;
  signedOut?: boolean;
  adminBaseUrl: string;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [otpChannel, setOtpChannel] = useState<'EMAIL' | 'WHATSAPP' | null>(null);
  const [otpStage, setOtpStage] = useState<'request' | 'verify'>('request');
  const [otpDestination, setOtpDestination] = useState('');
  const [challengeId, setChallengeId] = useState('');
  const [maskedDestination, setMaskedDestination] = useState('');
  const [resendAt, setResendAt] = useState('');
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [code, setCode] = useState('');
  const [otpBusy, setOtpBusy] = useState(false);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [linkedWhatsapp, setLinkedWhatsapp] = useState('');

  useEffect(() => {
    const number = new URLSearchParams(window.location.search).get('whatsappNumber');
    if (number) setLinkedWhatsapp(number);
  }, []);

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

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      onAuthenticated(await api.memberAuth.login({ email, password }));
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setBusy(false);
    }
  };

  const requestOtp = async (event: FormEvent) => {
    event.preventDefault();
    const value = otpDestination.trim();
    if (!value) {
      setError(otpChannel === 'WHATSAPP' ? 'Enter your linked WhatsApp number.' : 'Enter your email address.');
      return;
    }
    setOtpBusy(true);
    setError('');
    setNotice('');
    try {
      const result = await api.memberAuth.requestOtp({
        audience: 'MEMBER',
        channel: otpChannel ?? 'EMAIL',
        purpose: otpChannel === 'WHATSAPP' ? 'WHATSAPP_LOGIN' : 'PASSWORDLESS_LOGIN',
        ...(otpChannel === 'WHATSAPP' ? { whatsappNumber: value } : { email: value }),
      });
      setChallengeId(result.challengeId);
      setMaskedDestination(result.maskedDestination);
      setResendAt(result.resendAt);
      setCode('');
      setOtpStage('verify');
      setNotice(`Code sent to ${result.maskedDestination}.`);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setOtpBusy(false);
    }
  };

  const resendOtp = async () => {
    if (!challengeId) return;
    setOtpBusy(true);
    setError('');
    try {
      const result = await api.memberAuth.resendOtp(challengeId);
      setChallengeId(result.challengeId);
      setMaskedDestination(result.maskedDestination);
      setResendAt(result.resendAt);
      setCode('');
      setNotice(`A fresh code was sent to ${result.maskedDestination}.`);
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setOtpBusy(false);
    }
  };

  const verifyOtp = async (event: FormEvent) => {
    event.preventDefault();
    if (!/^\d{6}$/.test(code)) {
      setError('Enter all six digits of the code.');
      return;
    }
    setOtpBusy(true);
    setError('');
    try {
      await api.memberAuth.verifyOtp({ challengeId, code });
      onAuthenticated(await api.memberAuth.me());
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setOtpBusy(false);
    }
  };

  const startGoogle = async () => {
    setGoogleBusy(true);
    setError('');
    try {
      const result = await api.memberAuth.googleStart({ audience: 'MEMBER', purpose: 'LOGIN' });
      const url = new URL(result.authorizationUrl);
      if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        throw new Error('Google sign-in returned an unusable URL');
      }
      window.location.assign(url.toString());
    } catch (cause) {
      setError(messageOf(cause));
    } finally {
      setGoogleBusy(false);
    }
  };

  const openOtp = (channel: 'EMAIL' | 'WHATSAPP', destination: string) => {
    setOtpChannel(channel);
    setOtpDestination(destination);
    setOtpStage('request');
    setChallengeId('');
    setCode('');
    setNotice('');
    setError('');
  };

  if (!passwordLoginEnabled) {
    return (
      <main className="mx-auto max-w-md px-5 py-12">
        <p className="text-xs uppercase tracking-[0.2em] text-accent">Member portal</p>
        <h1 className="mt-3 text-3xl font-semibold">Welcome back</h1>
        <PortalSelect adminBaseUrl={adminBaseUrl} />
        {signedOut ? (
          <p
            role="status"
            className="mt-4 rounded-xl border border-emerald-400/40 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-100"
          >
            You have been signed out. Sign in again when you are ready.
          </p>
        ) : null}
        <section
          role="status"
          aria-live="polite"
          className="mt-8 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-5"
        >
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-300">
            Sign-in paused
          </p>
          <h2 className="mt-2 text-xl font-medium">
            Password sign-in is off until production is ready
          </h2>
          <p className="mt-2 text-sm leading-6 text-amber-100/80">
            Member password sign-in is intentionally paused. No password has been requested.
            Existing sessions keep working, and session cleanup (refresh, logout and account
            details) stays available.
          </p>
          <p className="mt-4 text-xs text-amber-100/60">
            Email codes, Google sign-in and linked WhatsApp numbers are paused here too. Your gym
            cannot issue a portal invitation while sign-in is paused.
          </p>
        </section>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-md px-5 py-12">
      <p className="text-xs uppercase tracking-[0.2em] text-accent">Member portal</p>
      <h1 className="mt-3 text-3xl font-semibold">Welcome back</h1>
      <PortalSelect adminBaseUrl={adminBaseUrl} />
      {signedOut ? (
        <p
          role="status"
          className="mt-4 rounded-xl border border-emerald-400/40 bg-emerald-400/10 px-4 py-3 text-sm text-emerald-100"
        >
          You have been signed out. Sign in again when you are ready.
        </p>
      ) : null}
      <p className="mt-3 text-sm text-slate-400">
        Sign in with the password you chose from your staff-issued invitation, or use an email code.
      </p>
      {otpChannel === null ? (
        <>
          <form onSubmit={submit} className="mt-8 space-y-4">
            <Field label="Email">
              <input
                className="input"
                type="email"
                required
                autoComplete="username"
                inputMode="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
              />
            </Field>
            <Field label="Password">
              <input
                className="input"
                type="password"
                required
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </Field>
            {error ? <ErrorNote message={error} /> : null}
            <button className="button-primary w-full" type="submit" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
          <p className="mt-6 text-xs uppercase tracking-widest text-slate-500">Other ways to sign in</p>
          <div className="mt-3 grid gap-2">
            <button
              type="button"
              className="button-ghost"
              onClick={() => openOtp('EMAIL', email)}
            >
              Email me a sign-in code
            </button>
            <button
              type="button"
              className="button-ghost"
              disabled={googleBusy}
              onClick={() => void startGoogle()}
            >
              {googleBusy ? 'Please wait…' : 'Continue with Google'}
            </button>
            {linkedWhatsapp ? (
              <button
                type="button"
                className="button-ghost"
                onClick={() => openOtp('WHATSAPP', linkedWhatsapp)}
              >
                Use a WhatsApp code
              </button>
            ) : null}
          </div>
          <p className="mt-4 text-xs leading-5 text-slate-500">
            Only previously verified numbers can use WhatsApp sign-in.
          </p>
          <p className="mt-4 text-xs text-slate-500">
            No account yet? Ask your gym to send a portal invitation.
          </p>
        </>
      ) : (
        <section className="mt-8 rounded-2xl border border-white/10 bg-slate-900/60 p-4">
          <h2 className="text-sm font-semibold text-slate-200">
            {otpChannel === 'EMAIL' ? 'Sign in with an email code' : 'Sign in with WhatsApp'}
          </h2>
          {notice ? (
            <p role="status" aria-live="polite" className="mt-3 rounded-xl border border-sky-500/40 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
              {notice}
            </p>
          ) : null}
          {otpStage === 'request' ? (
            <form onSubmit={requestOtp} className="mt-4 space-y-4">
              <Field label={otpChannel === 'EMAIL' ? 'Email' : 'Linked WhatsApp number'}>
                <input
                  className="input"
                  type={otpChannel === 'EMAIL' ? 'email' : 'tel'}
                  required
                  autoComplete={otpChannel === 'EMAIL' ? 'username' : 'tel'}
                  inputMode={otpChannel === 'EMAIL' ? 'email' : 'tel'}
                  value={otpDestination}
                  onChange={(event) => setOtpDestination(event.target.value)}
                />
              </Field>
              {otpChannel === 'WHATSAPP' ? (
                <p className="text-xs leading-5 text-slate-400">
                  Only previously verified numbers can use WhatsApp sign-in.
                </p>
              ) : null}
              {error ? <ErrorNote message={error} /> : null}
              <button className="button-primary w-full" type="submit" disabled={otpBusy}>
                {otpBusy ? 'Sending code…' : 'Send code'}
              </button>
            </form>
          ) : (
            <form onSubmit={verifyOtp} className="mt-4 space-y-4">
              <p className="text-xs text-slate-400">Code sent to {maskedDestination}.</p>
              <Field label="6-digit code">
                <input
                  className="input text-center tracking-[0.35em]"
                  type="text"
                  inputMode="numeric"
                  pattern="[0-9]{6}"
                  minLength={6}
                  maxLength={6}
                  autoComplete="one-time-code"
                  placeholder="000000"
                  value={code}
                  onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                />
              </Field>
              {error ? <ErrorNote message={error} /> : null}
              <button className="button-primary w-full" type="submit" disabled={otpBusy}>
                {otpBusy ? 'Verifying…' : 'Verify and sign in'}
              </button>
              <div className="flex flex-wrap items-center gap-3 text-xs text-slate-400">
                <button
                  type="button"
                  className="font-medium text-emerald-300 underline disabled:text-slate-500 disabled:no-underline"
                  disabled={otpBusy || secondsLeft > 0}
                  onClick={() => void resendOtp()}
                >
                  Resend code
                </button>
                <span role="status" aria-live="polite">
                  {secondsLeft > 0
                    ? `A new code can be requested in ${secondsLeft}s.`
                    : 'You can request a new code now.'}
                </span>
              </div>
            </form>
          )}
          <button
            type="button"
            className="button-ghost mt-4 text-xs"
            onClick={() => {
              setOtpChannel(null);
              setOtpStage('request');
              setChallengeId('');
              setCode('');
              setNotice('');
              setError('');
            }}
          >
            Back to password sign-in
          </button>
        </section>
      )}
    </main>
  );
}

function Dashboard({
  session,
  onLogout,
  onSessionChanged,
}: {
  session: MemberAuthSession;
  onLogout: () => Promise<void>;
  onSessionChanged: () => Promise<void>;
}) {
  const [tab, setTab] = useState<Tab>('overview');
  const [error, setError] = useState('');
  const [confirmingLogout, setConfirmingLogout] = useState(false);

  return (
    <main className="mx-auto max-w-xl px-4 py-6 sm:px-6">
      <header className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.18em] text-accent">{session.organization.name}</p>
          <h1 className="mt-1 text-2xl font-semibold">Hi, {session.member.name.split(' ')[0]}</h1>
          <p className="mt-1 text-xs text-slate-500">
            {session.member.memberCode} · {session.user.email}
          </p>
        </div>
        {confirmingLogout ? (
          <div
            role="alertdialog"
            aria-label="Sign out of GYM IT?"
            className="rounded-xl border border-amber-400/40 bg-amber-400/10 p-3 text-left"
          >
            <p className="text-sm font-medium text-amber-100">Sign out of GYM IT?</p>
            <p className="mt-1 text-xs text-amber-100/70">
              You&apos;ll need to sign in again to see your membership card.
            </p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                className="button-ghost text-xs"
                onClick={() => setConfirmingLogout(false)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="rounded-full bg-accent px-3 py-1.5 text-xs font-semibold text-slate-950"
                onClick={() => {
                  void onLogout().catch((cause: unknown) => setError(messageOf(cause)));
                }}
              >
                Yes, sign me out
              </button>
            </div>
          </div>
        ) : (
          <button
            className="button-ghost text-xs"
            type="button"
            onClick={() => setConfirmingLogout(true)}
          >
            Sign out
          </button>
        )}
      </header>

      <nav className="mt-5 flex gap-2 overflow-x-auto pb-1">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            className={`rounded-full px-3 py-1.5 text-xs font-medium transition ${
              tab === item.id ? 'bg-accent text-slate-950' : 'bg-slate-800 text-slate-300'
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {error ? <div className="mt-4"><ErrorNote message={error} /></div> : null}

      <div className="mt-5 space-y-4">
        {tab === 'overview' ? (
          <Overview onError={setError} onSessionChanged={onSessionChanged} />
        ) : null}
        {tab === 'attendance' ? <AttendancePanel onError={setError} /> : null}
        {tab === 'payments' ? <PaymentsPanel onError={setError} /> : null}
        {tab === 'fitness' ? <FitnessPanel onError={setError} /> : null}
        {tab === 'health' ? <HealthQuestionnairePanel onError={setError} /> : null}
        {tab === 'alerts' ? <AlertsPanel onError={setError} /> : null}
        {tab === 'support' ? <SupportPanel onError={setError} /> : null}
        {tab === 'referrals' ? <ReferralsPanel onError={setError} /> : null}
        {tab === 'devices' ? <DevicesPanel onError={setError} /> : null}
      </div>

      <p className="mt-8 text-center text-[11px] text-slate-600">
        Member data is fetched fresh over an encrypted connection. The offline cache contains only
        the app shell.
      </p>
    </main>
  );
}

function Overview({
  onError,
  onSessionChanged,
}: {
  onError: (message: string) => void;
  onSessionChanged: () => Promise<void>;
}) {
  const [member, setMember] = useState<MemberPortalProfile | null>(null);
  const [membership, setMembership] = useState<Membership | null>(null);
  const [qr, setQr] = useState<MemberQrToken | null>(null);
  const [qrImage, setQrImage] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState(0);
  const [showQrToken, setShowQrToken] = useState(false);
  const [checkout, setCheckout] = useState<MemberRenewalCheckout | null>(null);
  const [profile, setProfile] = useState({ phone: '', emergencyContactName: '', emergencyContactPhone: '' });

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const [card, self] = await Promise.all([api.member.card(), api.member.profile()]);
        if (!active) return;
        setMembership(card.membership as Membership | null);
        setMember(self);
        setProfile({
          phone: self.phone,
          emergencyContactName: self.profile?.emergencyContactName ?? '',
          emergencyContactPhone: self.profile?.emergencyContactPhone ?? '',
        });
      } catch (cause) {
        onError(messageOf(cause));
      }
    })();
    return () => {
      active = false;
    };
  }, [onError]);

  // The QR is generated locally from the API token; no token is sent to a
  // third-party image service and no check-in secret is cached offline.
  useEffect(() => {
    if (!qr) return;
    const tick = () => {
      const remaining = Math.max(
        0,
        Math.ceil((new Date(qr.expiresAt).getTime() - Date.now()) / 1000),
      );
      setSecondsLeft(remaining);
      if (remaining === 0) {
        setQr(null);
        setQrImage(null);
        setShowQrToken(false);
        onError('Your check-in QR expired. Generate a new one.');
      }
    };
    tick();
    const timer = window.setInterval(tick, 1000);
    return () => window.clearInterval(timer);
  }, [qr, onError]);

  const issueQr = async () => {
    try {
      const token = await api.member.qr();
      setErrorIfExpired(token);
      const { toDataURL } = await import('qrcode');
      const dataUrl = await toDataURL(token.token, {
        errorCorrectionLevel: 'M',
        margin: 1,
        width: 224,
        color: { dark: '#080d18ff', light: '#ffffffff' },
      });
      setQr(token);
      setQrImage(dataUrl);
      setShowQrToken(false);
    } catch (cause) {
      setQr(null);
      setQrImage(null);
      onError(messageOf(cause));
    }
  };

  const renew = async () => {
    try {
      setCheckout(await api.member.renewalCheckout());
    } catch (cause) {
      onError(messageOf(cause));
    }
  };

  const saveProfile = async (event: FormEvent) => {
    event.preventDefault();
    try {
      const updated = await api.member.updateProfile({
        phone: profile.phone,
        emergencyContactName: profile.emergencyContactName,
        emergencyContactPhone: profile.emergencyContactPhone,
      });
      setMember(updated);
      await onSessionChanged();
    } catch (cause) {
      onError(messageOf(cause));
    }
  };

  return (
    <>
      <Panel title="Membership card">
        {member ? (
          <div className="rounded-2xl border border-slate-700 bg-gradient-to-br from-slate-900 to-slate-800 p-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs uppercase tracking-widest text-accent">{member.organization.slug}</p>
                <p className="mt-2 text-xl font-semibold">{member.name}</p>
                <p className="text-xs text-slate-400">{member.memberCode}</p>
              </div>
              <span className="rounded-full bg-emerald-500/15 px-3 py-1 text-xs text-emerald-300">
                {member.status}
              </span>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-3 text-sm">
              <Stat label="Plan" value={membership?.plan?.name ?? 'No active plan'} />
              <Stat label="Valid until" value={shortDate(membership?.expiryDate)} />
              <Stat label="Days left" value={show(membership?.daysRemaining)} />
              <Stat label="Check-in" value={membership?.isCheckinAllowed ? 'Allowed' : 'Not allowed'} />
            </div>
          </div>
        ) : (
          <p className="text-sm text-slate-400">Loading card…</p>
        )}
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="button-primary" type="button" onClick={() => void issueQr()}>
            Show check-in QR
          </button>
          <button className="button-ghost" type="button" onClick={() => void renew()}>
            Renew membership
          </button>
        </div>
      </Panel>

      {qr ? (
        <Panel title="Check-in QR">
          {qrImage ? (
            <div className="flex flex-col items-center gap-3">
              <div className="rounded-xl bg-white p-2">
                <Image
                  src={qrImage}
                  alt="Scannable check-in QR code"
                  width={224}
                  height={224}
                  unoptimized
                />
              </div>
              <p role="timer" aria-label="QR code expiry countdown" className="text-xs text-slate-300">
                Expires in {Math.floor(secondsLeft / 60)}:{String(secondsLeft % 60).padStart(2, '0')}
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                <button className="button-ghost text-xs" type="button" onClick={() => void issueQr()}>
                  Refresh QR
                </button>
                <button
                  className="text-xs text-slate-400 underline hover:text-accent"
                  type="button"
                  onClick={() => setShowQrToken((value) => !value)}
                >
                  {showQrToken ? 'Hide token text' : 'Show token text'}
                </button>
              </div>
              {showQrToken ? (
                <p className="break-all rounded-xl bg-slate-950 p-3 font-mono text-[11px] text-emerald-300">
                  {qr.token}
                </p>
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-slate-400">Preparing QR code…</p>
          )}
        </Panel>
      ) : null}

      {checkout ? (
        <Panel title="Renewal checkout">
          <div className="space-y-1 text-sm">
            <Row label="Invoice" value={checkout.invoiceId} />
            <Row label="Order" value={checkout.orderId} />
            <Row label="Amount" value={`${checkout.currency} ${checkout.amount}`} />
            <Row label="Mode" value={checkout.mode} />
          </div>
          <p className="mt-3 text-xs text-slate-500">
            {checkout.mode === 'mock'
              ? 'Local mock order. The signed Razorpay webhook can capture it in development.'
              : 'Complete payment with the gateway key shown in your checkout response.'}
          </p>
        </Panel>
      ) : null}

      {member ? (
        <Panel title="Contact details">
          <form onSubmit={saveProfile} className="space-y-3">
            <Field label="Phone">
              <input className="input" value={profile.phone} onChange={(event) => setProfile({ ...profile, phone: event.target.value })} />
            </Field>
            <Field label="Emergency contact">
              <input
                className="input"
                value={profile.emergencyContactName}
                onChange={(event) => setProfile({ ...profile, emergencyContactName: event.target.value })}
              />
            </Field>
            <Field label="Emergency phone">
              <input
                className="input"
                value={profile.emergencyContactPhone}
                onChange={(event) => setProfile({ ...profile, emergencyContactPhone: event.target.value })}
              />
            </Field>
            <button className="button-ghost" type="submit">Save details</button>
          </form>
        </Panel>
      ) : null}
    </>
  );
}

function setErrorIfExpired(qr: MemberQrToken): void {
  const expires = new Date(qr.expiresAt).getTime();
  if (Number.isFinite(expires) && expires <= Date.now()) {
    throw new Error('The QR token expired before it could be displayed');
  }
}

function AttendancePanel({ onError }: { onError: (message: string) => void }) {
  const [rows, setRows] = useState<MemberAttendanceEntry[]>([]);
  useEffect(() => {
    void api.member
      .attendance()
      .then((envelope: Envelope<MemberAttendanceEntry>) => setRows(envelope.data))
      .catch((cause: unknown) => onError(messageOf(cause)));
  }, [onError]);
  return (
    <Panel title="Recent check-ins">
      <List
        rows={rows}
        empty="No check-ins yet."
        render={(row) => (
          <div className="flex justify-between gap-3 text-sm">
            <span>{shortDate(row.checkIn)}</span>
            <span className="text-slate-400">{row.method}</span>
          </div>
        )}
      />
    </Panel>
  );
}

function PaymentsPanel({ onError }: { onError: (message: string) => void }) {
  const [payments, setPayments] = useState<Payment[]>([]);
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  useEffect(() => {
    void Promise.all([api.member.payments(), api.member.invoices()])
      .then(([paid, bills]) => {
        setPayments(paid.data);
        setInvoices(bills.data);
      })
      .catch((cause: unknown) => onError(messageOf(cause)));
  }, [onError]);
  return (
    <>
      <Panel title="Payments">
        <List
          rows={payments}
          empty="No payments recorded."
          render={(row) => (
            <Row key={row.id} label={shortDate(row.paidAt)} value={`${show(row.amount)} · ${row.status}`} />
          )}
        />
      </Panel>
      <Panel title="Invoices">
        <List
          rows={invoices}
          empty="No invoices yet."
          render={(row) => (
            <Row
              key={row.id}
              label={row.invoiceNumber ?? row.id}
              value={`${row.currency} ${show(row.amountDue)} due · ${row.status}`}
            />
          )}
        />
      </Panel>
    </>
  );
}

function FitnessPanel({ onError }: { onError: (message: string) => void }) {
  const [workouts, setWorkouts] = useState<PlanAssignmentView[]>([]);
  const [diet, setDiet] = useState<PlanAssignmentView[]>([]);
  const [progress, setProgress] = useState<MemberMeasurementView[]>([]);
  const [classes, setClasses] = useState<FitnessClassView[]>([]);
  const [booking, setBooking] = useState('');
  const [feedbackClass, setFeedbackClass] = useState<FitnessClassView | null>(null);
  const [feedbackRating, setFeedbackRating] = useState('5');
  const [feedbackComment, setFeedbackComment] = useState('');
  const [feedbackNotice, setFeedbackNotice] = useState('');

  useEffect(() => {
    void Promise.all([api.member.workouts(), api.member.diet(), api.member.progress(), api.member.classes()])
      .then(([workoutRows, dietRows, measurements, classRows]) => {
        setWorkouts(workoutRows);
        setDiet(dietRows);
        setProgress(measurements);
        setClasses(classRows);
      })
      .catch((cause: unknown) => onError(messageOf(cause)));
  }, [onError]);

  const book = async (scheduleId: string) => {
    try {
      const result: ClassBookingView = await api.member.bookClass(scheduleId, crypto.randomUUID());
      setBooking(`${result.status === 'WAITLISTED' ? 'Waitlisted' : 'Booked'} · ${result.id}`);
    } catch (cause) {
      onError(messageOf(cause));
    }
  };

  const submitFeedback = async (event: FormEvent) => {
    event.preventDefault();
    if (!feedbackClass) return;
    try {
      await api.member.submitClassFeedback(feedbackClass.id, {
        rating: Number(feedbackRating),
        comment: feedbackComment,
      });
      setFeedbackNotice('Thank you. Your class feedback was submitted.');
      setFeedbackClass(null);
      setFeedbackComment('');
    } catch (cause) {
      onError(messageOf(cause));
    }
  };

  return (
    <>
      <Panel title="Assigned plans">
        <p className="text-xs uppercase tracking-wider text-slate-500">Workout</p>
        <List rows={workouts} empty="No workout plan assigned." render={(row) => <Row label={row.kind} value={`${row.startDate} → ${row.endDate ?? 'ongoing'}`} />} />
        <p className="mt-4 text-xs uppercase tracking-wider text-slate-500">Diet</p>
        <List rows={diet} empty="No diet plan assigned." render={(row) => <Row label={row.kind} value={row.status} />} />
      </Panel>
      <Panel title="Progress">
        <List
          rows={progress}
          empty="No measurements recorded."
          render={(row) => (
            <Row label={shortDate(row.measuredAt)} value={`${show(row.weightKg)} kg · ${show(row.bodyFatPct)}% body fat`} />
          )}
        />
      </Panel>
      <Panel title="Classes">
        {booking ? <p className="mb-3 text-sm text-emerald-300">{booking}</p> : null}
        <List
          rows={classes}
          empty="No classes scheduled."
          render={(row) => (
            <div key={row.id} className="flex items-center justify-between gap-3 text-sm">
              <div>
                <p>{row.title}</p>
                <p className="text-xs text-slate-400">
                  {shortDate(row.startAt)} · {row.bookedCount}/{row.capacity} booked
                </p>
              </div>
              <button className="button-ghost text-xs" type="button" onClick={() => void book(row.id)}>
                Book
              </button>
              {new Date(row.endAt) < new Date() ? (
                <button
                  className="button-ghost text-xs"
                  type="button"
                  onClick={() => setFeedbackClass(row)}
                >
                  Review
                </button>
              ) : null}
            </div>
          )}
        />
      </Panel>
      {feedbackNotice ? <p className="text-sm text-emerald-300">{feedbackNotice}</p> : null}
      {feedbackClass ? (
        <Panel title={`Review ${feedbackClass.title}`}>
          <form className="space-y-3" onSubmit={submitFeedback}>
            <label className="block text-sm text-slate-300">
              Rating
              <select className="input mt-1" value={feedbackRating} onChange={(event) => setFeedbackRating(event.target.value)}>
                {[5, 4, 3, 2, 1].map((value) => <option key={value} value={value}>{value} / 5</option>)}
              </select>
            </label>
            <label className="block text-sm text-slate-300">
              Comment (optional)
              <textarea className="input mt-1 min-h-24" maxLength={2000} value={feedbackComment} onChange={(event) => setFeedbackComment(event.target.value)} />
            </label>
            <div className="flex gap-2">
              <button className="button-primary" type="submit">Submit review</button>
              <button className="button-ghost" type="button" onClick={() => setFeedbackClass(null)}>Cancel</button>
            </div>
          </form>
        </Panel>
      ) : null}
    </>
  );
}

function HealthQuestionnairePanel({ onError }: { onError: (message: string) => void }) {
  const [questionnaire, setQuestionnaire] = useState<HealthQuestionnaireView | null>(null);
  const [answers, setAnswers] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  useEffect(() => {
    void api.member
      .healthQuestionnaire()
      .then((result) => {
        setQuestionnaire(result);
        setAnswers(result.submission?.answers ?? {});
      })
      .catch((cause: unknown) => onError(messageOf(cause)));
  }, [onError]);

  const setAnswer = (key: string, value: unknown) =>
    setAnswers((current) => ({ ...current, [key]: value }));

  const toggleMedicalFlag = (value: string, checked: boolean) => {
    const current = Array.isArray(answers.medical_flags)
      ? answers.medical_flags.filter((item): item is string => typeof item === 'string')
      : [];
    setAnswer('medical_flags', checked
      ? Array.from(new Set([...current, value]))
      : current.filter((item) => item !== value));
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setNotice('');
    try {
      const result = await api.member.submitHealthQuestionnaire(answers);
      setQuestionnaire((current) => current ? { ...current, submission: result } : current);
      setNotice(result.riskFlag
        ? 'Submitted. Please speak with a qualified health professional before exercising.'
        : 'Health screening submitted successfully.');
    } catch (cause) {
      onError(messageOf(cause));
    } finally {
      setSaving(false);
    }
  };

  if (!questionnaire) return <Panel title="Health screening"><p className="text-sm text-slate-400">Loading questionnaire…</p></Panel>;

  return (
    <Panel title="Health screening">
      <p className="text-sm text-slate-400">
        Complete this screening before starting or changing your exercise programme. It is private
        to you and authorized gym staff.
      </p>
      {questionnaire.submission ? (
        <p className={`mt-3 rounded-lg p-3 text-sm ${
          questionnaire.submission.riskFlag
            ? 'bg-amber-400/10 text-amber-200'
            : 'bg-emerald-400/10 text-emerald-200'
        }`}>
          Last submitted {shortDate(questionnaire.submission.submittedAt)}
          {questionnaire.submission.riskFlag ? ' · health concerns were selected' : ''}
        </p>
      ) : null}
      {notice ? <p className="mt-3 text-sm text-emerald-300">{notice}</p> : null}
      <form className="mt-4 space-y-4" onSubmit={submit}>
        {questionnaire.fields.map((field) => {
          if (field.type === 'multi-select') {
            return (
              <fieldset key={field.key} className="space-y-2">
                <legend className="text-sm font-medium text-slate-200">{field.label}</legend>
                <p className="text-xs text-slate-500">Select any that apply.</p>
                {field.options?.map((option) => (
                  <label key={option.value} className="flex gap-2 text-sm text-slate-300">
                    <input
                      type="checkbox"
                      checked={Array.isArray(answers.medical_flags) && answers.medical_flags.includes(option.value)}
                      onChange={(event) => toggleMedicalFlag(option.value, event.target.checked)}
                    />
                    {option.label}
                  </label>
                ))}
              </fieldset>
            );
          }
          if (field.type === 'checkbox') {
            return (
              <label key={field.key} className="flex gap-2 text-sm text-slate-300">
                <input
                  required={field.required}
                  type="checkbox"
                  checked={answers[field.key] === true}
                  onChange={(event) => setAnswer(field.key, event.target.checked)}
                />
                {field.label}
              </label>
            );
          }
          return (
            <label key={field.key} className="block text-sm text-slate-300">
              {field.label}
              <input
                required={field.required}
                type={field.type === 'phone' ? 'tel' : 'text'}
                value={typeof answers[field.key] === 'string' ? answers[field.key] as string : ''}
                onChange={(event) => setAnswer(field.key, event.target.value)}
                className="input mt-1"
              />
            </label>
          );
        })}
        <button className="button-primary" type="submit" disabled={saving}>
          {saving ? 'Submitting…' : 'Submit health screening'}
        </button>
      </form>
    </Panel>
  );
}

function AlertsPanel({ onError }: { onError: (message: string) => void }) {
  const [rows, setRows] = useState<MemberNotificationView[]>([]);
  useEffect(() => {
    void api.member
      .notifications()
      .then((envelope: Envelope<MemberNotificationView>) => setRows(envelope.data))
      .catch((cause: unknown) => onError(messageOf(cause)));
  }, [onError]);
  return (
    <Panel title="Notifications">
      <List
        rows={rows}
        empty="No notifications."
        render={(row) => (
          <Row label={`${row.channel} · ${row.purpose}`} value={`${row.status} · ${shortDate(row.createdAt)}`} />
        )}
      />
    </Panel>
  );
}

function SupportPanel({ onError }: { onError: (message: string) => void }) {
  const [rows, setRows] = useState<MemberSupportView[]>([]);
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');

  const load = useCallback(() => {
    void api.member
      .support()
      .then((envelope: Envelope<MemberSupportView>) => setRows(envelope.data))
      .catch((cause: unknown) => onError(messageOf(cause)));
  }, [onError]);
  useEffect(load, [load]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await api.member.createSupport({ subject, message });
      setSubject('');
      setMessage('');
      load();
    } catch (cause) {
      onError(messageOf(cause));
    }
  };

  return (
    <>
      <Panel title="Contact support">
        <form onSubmit={submit} className="space-y-3">
          <Field label="Subject">
            <input className="input" required value={subject} onChange={(event) => setSubject(event.target.value)} />
          </Field>
          <Field label="Message">
            <textarea className="input min-h-24" required value={message} onChange={(event) => setMessage(event.target.value)} />
          </Field>
          <button className="button-primary" type="submit">Send request</button>
        </form>
      </Panel>
      <Panel title="Your requests">
        <List
          rows={rows}
          empty="No support requests."
          render={(row) => <Row label={`${row.subject} · ${row.status}`} value={shortDate(row.createdAt)} />}
        />
      </Panel>
    </>
  );
}

function ReferralsPanel({ onError }: { onError: (message: string) => void }) {
  const [rows, setRows] = useState<MemberReferralView[]>([]);
  const [email, setEmail] = useState('');

  const load = useCallback(() => {
    void api.member
      .referrals()
      .then((envelope: Envelope<MemberReferralView>) => setRows(envelope.data))
      .catch((cause: unknown) => onError(messageOf(cause)));
  }, [onError]);
  useEffect(load, [load]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    try {
      await api.member.createReferral(email ? { invitedEmail: email } : {});
      setEmail('');
      load();
    } catch (cause) {
      onError(messageOf(cause));
    }
  };

  return (
    <>
      <Panel title="Refer a friend">
        <form onSubmit={submit} className="space-y-3">
          <Field label="Friend's email (optional)">
            <input className="input" type="email" value={email} onChange={(event) => setEmail(event.target.value)} />
          </Field>
          <button className="button-primary" type="submit">Create referral link</button>
        </form>
      </Panel>
      <Panel title="Your referrals">
        <p className="mb-3 text-xs text-slate-500">
          Referral codes track who invited a friend. Your gym still has to issue a portal invitation.
        </p>
        <List
          rows={rows}
          empty="No referrals yet."
          render={(row) => (
            <div key={row.id} className="space-y-1 text-sm">
              <Row label={`${row.status} · ${row.invitedEmail ?? 'open link'}`} value={shortDate(row.createdAt)} />
              <Link
                href={`/join?code=${encodeURIComponent(row.code)}`}
                className="block break-all font-mono text-xs text-emerald-300 hover:underline"
              >
                {row.code}
              </Link>
            </div>
          )}
        />
      </Panel>
    </>
  );
}

function DevicesPanel({ onError }: { onError: (message: string) => void }) {
  const [rows, setRows] = useState<MemberDeviceView[]>([]);
  const [permission, setPermission] = useState('');

  const load = useCallback(() => {
    void api.member
      .devices()
      .then((devices) => setRows(devices))
      .catch((cause: unknown) => onError(messageOf(cause)));
  }, [onError]);
  useEffect(load, [load]);

  const register = async () => {
    try {
      if (typeof Notification === 'undefined') {
        setPermission('Push notifications are not supported here.');
        return;
      }
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result !== 'granted') return;
      await api.member.registerDevice({ platform: 'WEB', token: crypto.randomUUID() + crypto.randomUUID() });
      load();
    } catch (cause) {
      onError(messageOf(cause));
    }
  };

  const revoke = async (id: string) => {
    try {
      await api.member.revokeDevice(id);
      load();
    } catch (cause) {
      onError(messageOf(cause));
    }
  };

  return (
    <Panel title="Push devices">
      <p className="text-sm text-slate-400">
        Delivery is a reserved mock adapter. Registration is real and tenant-scoped; no push token
        is cached offline.
      </p>
      <button className="button-primary mt-3" type="button" onClick={() => void register()}>
        Enable this device
      </button>
      {permission ? <p className="mt-2 text-xs text-slate-400">Permission: {permission}</p> : null}
      <div className="mt-4">
        <List
          rows={rows}
          empty="No devices registered."
          render={(row) => (
            <div key={row.id} className="flex items-center justify-between gap-3 text-sm">
              <span>{row.platform} · last seen {shortDate(row.lastSeenAt)}</span>
              <button className="button-ghost text-xs" type="button" onClick={() => void revoke(row.id)}>
                Revoke
              </button>
            </div>
          )}
        />
      </div>
    </Panel>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4">
      <h2 className="mb-3 text-sm font-semibold text-slate-200">{title}</h2>
      {children}
    </section>
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block space-y-1">
      <span className="text-xs uppercase tracking-wider text-slate-500">{label}</span>
      {children}
    </label>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 text-sm">
      <span className="text-slate-400">{label}</span>
      <span className="text-right text-slate-200">{value}</span>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-xs text-slate-500">{label}</p>
      <p className="mt-1 font-medium">{value}</p>
    </div>
  );
}

function List<T>({
  rows,
  empty,
  render,
}: {
  rows: T[];
  empty: string;
  render: (row: T, index: number) => ReactNode;
}) {
  if (rows.length === 0) return <p className="text-sm text-slate-500">{empty}</p>;
  return (
    <div className="divide-y divide-slate-800">
      {rows.map((row, index) => (
        <div key={index} className="py-2">
          {render(row, index)}
        </div>
      ))}
    </div>
  );
}

function ErrorNote({ message }: { message: string }) {
  return (
    <p
      role="alert"
      aria-live="polite"
      className="rounded-xl border border-rose-900 bg-rose-950/60 p-3 text-sm text-rose-200"
    >
      {message}
    </p>
  );
}
