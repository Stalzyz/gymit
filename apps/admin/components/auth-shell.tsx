import type {
  AuthOtpAudienceValue,
  AuthOtpChannelValue,
  AuthOtpPurposeValue,
} from '@gym-saas/types';
import Link from 'next/link';
import type { ReactNode } from 'react';

/** Shared sign-in layout: one primary task, with help always within reach. */
export function AuthShell({
  eyebrow,
  title,
  description,
  children,
  help,
  compact = false,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: ReactNode;
  help: ReactNode;
  compact?: boolean;
}) {
  if (compact) {
    return (
      <main className="flex min-h-screen items-center justify-center px-4 py-10">
        <section className="w-full max-w-md rounded-3xl border border-white/10 bg-panel/80 p-6 shadow-2xl shadow-black/20 sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">{eyebrow}</p>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight sm:text-3xl">{title}</h1>
          <p className="mt-3 text-sm leading-6 text-slate-400">{description}</p>
          {children}
          <details className="mt-8 border-t border-white/10 pt-4">
            <summary className="cursor-pointer text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">
              Sign-in help
            </summary>
            <div className="mt-4">{help}</div>
          </details>
        </section>
      </main>
    );
  }

  return (
    <main className="min-h-screen px-4 py-6 sm:px-6 sm:py-10">
      <div className="mx-auto grid max-w-6xl gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <section className="rounded-3xl border border-white/10 bg-panel/80 p-5 shadow-2xl shadow-black/20 sm:p-8">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">{eyebrow}</p>
          <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-4xl">{title}</h1>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-slate-400 sm:text-base">{description}</p>
          {children}
        </section>
        <aside
          aria-label="Sign-in help"
          className="rounded-3xl border border-white/10 bg-panel/50 p-5 lg:sticky lg:top-8 lg:self-start"
        >
          {help}
        </aside>
      </div>
    </main>
  );
}

export function AuthHelpCard({
  title,
  items,
  footer,
}: {
  title: string;
  items: string[];
  footer?: ReactNode;
}) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-slate-500">{title}</p>
      <ul className="mt-4 space-y-3">
        {items.map((item) => (
          <li key={item} className="flex gap-3 text-sm leading-6 text-slate-300">
            <span aria-hidden="true" className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-accent" />
            <span>{item}</span>
          </li>
        ))}
      </ul>
      {footer ? <div className="mt-5 border-t border-white/10 pt-5 text-sm">{footer}</div> : null}
    </div>
  );
}

export function AuthFlowPaused({
  eyebrow,
  title,
  description,
  heading,
  message,
  alternateHref = '/login',
  alternateLabel = 'Back to sign-in',
  note,
}: {
  eyebrow: string;
  title: string;
  description: string;
  heading: string;
  message: string;
  alternateHref?: string;
  alternateLabel?: string;
  note?: string;
}) {
  return (
    <AuthShell
      eyebrow={eyebrow}
      title={title}
      description={description}
      help={
        <AuthHelpCard
          title="What to know"
          items={[
            'No password is accepted while sign-in is paused.',
            'Existing sessions keep working for cleanup and account access.',
            'Platform access uses its own dedicated sign-in page.',
          ]}
          footer={
            <p className="text-slate-400">
              <Link href={alternateHref} className="font-medium text-accent hover:underline">
                {alternateLabel}
              </Link>
            </p>
          }
        />
      }
    >
      <section
        role="status"
        aria-live="polite"
        className="mt-7 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-5"
      >
        <p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-300">
          Not available yet
        </p>
        <h2 className="mt-2 text-xl font-medium">{heading}</h2>
        <p className="mt-2 text-sm leading-6 text-amber-100/80">{message}</p>
        {note ? <p className="mt-4 text-xs text-amber-100/60">{note}</p> : null}
        <div className="mt-5 flex flex-wrap gap-3">
          <Link
            href="/preview"
            className="rounded-full bg-accent px-5 py-2.5 text-sm font-medium text-surface hover:opacity-90"
          >
            Preview dashboard
          </Link>
          {alternateHref !== '/login' ? (
            <Link
              href={alternateHref}
              className="rounded-full border border-white/20 px-5 py-2.5 text-sm hover:border-accent hover:text-accent"
            >
              {alternateLabel}
            </Link>
          ) : null}
          <Link
            href="/"
            className="rounded-full border border-white/20 px-5 py-2.5 text-sm hover:border-accent hover:text-accent"
          >
            Operations overview
          </Link>
        </div>
      </section>
    </AuthShell>
  );
}

export function PasswordLoginPaused({
  audience,
  alternateHref,
  alternateLabel,
}: {
  audience: string;
  alternateHref: string;
  alternateLabel: string;
}) {
  return (
    <section
      role="status"
      aria-live="polite"
      className="mt-7 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-5"
    >
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-amber-300">
        Sign-in paused
      </p>
      <h2 className="mt-2 text-xl font-medium">Password sign-in is off until production is ready</h2>
      <p className="mt-2 text-sm leading-6 text-amber-100/80">
        {audience} sign-in is intentionally paused. No password has been requested. Existing sessions
        keep working, and session cleanup (refresh, logout and account details) stays available.
      </p>
      <div className="mt-5 flex flex-wrap gap-3">
        <Link
          href="/preview"
          className="rounded-full bg-accent px-5 py-2.5 text-sm font-medium text-surface hover:opacity-90"
        >
          Preview dashboard
        </Link>
        <Link
          href={alternateHref}
          className="rounded-full border border-white/20 px-5 py-2.5 text-sm hover:border-accent hover:text-accent"
        >
          {alternateLabel}
        </Link>
        <Link
          href="/"
          className="rounded-full border border-white/20 px-5 py-2.5 text-sm hover:border-accent hover:text-accent"
        >
          Operations overview
        </Link>
      </div>
      <p className="mt-3 text-xs text-amber-100/60">
        The preview is read-only and shows no tenant data. Without an active session, protected
        dashboard routes return you here without asking for credentials.
      </p>
    </section>
  );
}

// --- Reusable verification and provider UI -------------------------------

/** WhatsApp is opt-in and limited to numbers already linked and verified. */
export const LINKED_WHATSAPP_COPY =
  'Only previously verified numbers can use WhatsApp sign-in.';

export function apiErrorMessage(cause: unknown, fallback = 'Request failed'): string {
  const message = cause instanceof Error ? cause.message : '';
  return message || fallback;
}

/** Never redirect to an absolute URL or a protocol-relative path. */
export function safeLocalPath(value?: string | null, fallback = '/'): string {
  if (!value || !value.startsWith('/') || value.startsWith('//') || value.startsWith('/\\')) {
    return fallback;
  }
  return value;
}

export function otpPath({
  channel = 'EMAIL',
  purpose = 'PASSWORDLESS_LOGIN',
  email,
  whatsappNumber,
  challengeId,
  next,
  audience,
}: {
  channel?: AuthOtpChannelValue;
  purpose?: AuthOtpPurposeValue;
  email?: string;
  whatsappNumber?: string;
  challengeId?: string;
  next?: string;
  audience?: AuthOtpAudienceValue;
}): string {
  const params = new URLSearchParams({ channel, purpose });
  if (email) params.set('email', email);
  if (whatsappNumber) params.set('whatsappNumber', whatsappNumber);
  if (challengeId) params.set('challengeId', challengeId);
  if (next) params.set('next', next);
  if (audience) params.set('audience', audience);
  return `/verify-otp?${params.toString()}`;
}

export function AuthNotice({
  tone = 'info',
  heading,
  children,
}: {
  tone?: 'info' | 'success' | 'warning';
  heading: string;
  children: ReactNode;
}) {
  const tones = {
    info: 'border-sky-400/40 bg-sky-400/10 text-sky-100',
    success: 'border-emerald-400/40 bg-emerald-400/10 text-emerald-100',
    warning: 'border-amber-400/40 bg-amber-400/10 text-amber-100',
  } as const;
  return (
    <section role="status" aria-live="polite" className={`mt-6 rounded-2xl border p-5 ${tones[tone]}`}>
      <h2 className="text-lg font-medium">{heading}</h2>
      <div className="mt-2 text-sm leading-6 opacity-90">{children}</div>
    </section>
  );
}

export function AuthError({ message }: { message: string }) {
  return (
    <p role="alert" aria-live="assertive" className="min-h-5 text-sm text-rose-300">
      {message}
    </p>
  );
}

export function AuthDivider({ label = 'or' }: { label?: string }) {
  return (
    <div className="my-6 flex items-center gap-3 text-xs uppercase tracking-widest text-slate-500">
      <span className="h-px flex-1 bg-white/10" />
      <span aria-hidden="true">{label}</span>
      <span className="h-px flex-1 bg-white/10" />
    </div>
  );
}

export function AuthOutlineButton({
  label,
  onClick,
  busy = false,
  disabled = false,
  fullWidth = false,
}: {
  label: string;
  onClick: () => void;
  busy?: boolean;
  disabled?: boolean;
  fullWidth?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy || disabled}
      className={`rounded-full border border-white/20 px-5 py-2.5 text-sm transition hover:border-accent hover:text-accent disabled:cursor-not-allowed disabled:opacity-50 ${
        fullWidth ? 'w-full' : ''
      }`}
    >
      {busy ? 'Please wait…' : label}
    </button>
  );
}

export function GoogleSignInButton({
  onClick,
  busy = false,
}: {
  onClick: () => void;
  busy?: boolean;
}) {
  return (
    <AuthOutlineButton
      label="Continue with Google"
      onClick={onClick}
      busy={busy}
      fullWidth
    />
  );
}

export function OtpCodeField({
  value,
  onChange,
  disabled = false,
  autoFocus = false,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  autoFocus?: boolean;
}) {
  return (
    <label className="block text-sm font-medium text-slate-300">
      6-digit code
      <input
        className="mt-1.5 w-full rounded-xl border border-white/10 bg-surface px-3.5 py-3 text-center text-base tracking-[0.35em] text-slate-100 outline-none transition focus:border-accent focus:ring-2 focus:ring-accent/20"
        type="text"
        inputMode="numeric"
        pattern="[0-9]{6}"
        minLength={6}
        maxLength={6}
        autoComplete="one-time-code"
        placeholder="000000"
        aria-describedby="otp-code-help"
        autoFocus={autoFocus}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value.replace(/\D/g, '').slice(0, 6))}
      />
      <span id="otp-code-help" className="mt-1 block text-xs font-normal text-slate-500">
        Enter the six digits from your email or linked WhatsApp number.
      </span>
    </label>
  );
}

export function OtpResendControl({
  secondsLeft,
  busy,
  onResend,
}: {
  secondsLeft: number;
  busy: boolean;
  onResend: () => void;
}) {
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3 text-xs text-slate-400">
      <button
        type="button"
        onClick={onResend}
        disabled={busy || secondsLeft > 0}
        className="font-medium text-accent hover:underline disabled:cursor-not-allowed disabled:text-slate-500 disabled:no-underline"
      >
        Resend code
      </button>
      <span role="status" aria-live="polite">
        {secondsLeft > 0
          ? `A new code can be requested in ${secondsLeft}s.`
          : 'You can request a new code now.'}
      </span>
    </div>
  );
}
