import Link from 'next/link';
import type { ReactNode } from 'react';

/** Shared sign-in layout: one primary task, with help always within reach. */
export function AuthShell({
  eyebrow,
  title,
  description,
  children,
  help,
}: {
  eyebrow: string;
  title: string;
  description: string;
  children: ReactNode;
  help: ReactNode;
}) {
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
