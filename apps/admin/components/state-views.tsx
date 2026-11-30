import Link from 'next/link';
import type { ReactNode } from 'react';

/**
 * Shared, accessible state views. They explain API results only; every
 * authorization decision still happens in the backend.
 */
export function AuthRequired({ returnTo }: { returnTo: string }) {
  const query = new URLSearchParams({ next: returnTo }).toString();
  return (
    <section className="rounded-2xl border border-white/10 bg-panel p-6">
      <h2 className="text-xl font-medium">Sign in required</h2>
      <p className="mt-2 text-sm text-slate-400">
        This screen reads organization-scoped data. Sign in with your staff account to continue.
      </p>
      <Link
        href={`/login?${query}`}
        className="mt-5 inline-block rounded-full border border-accent px-5 py-2 text-sm text-accent hover:bg-accent hover:text-surface"
      >
        Go to staff sign-in
      </Link>
    </section>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: string }) {
  return (
    <div className="mt-4 rounded-xl border border-rose-900 bg-rose-950/40 p-4 text-sm text-rose-200">
      <p aria-live="polite">{message}</p>
      {onRetry ? (
        <a href={onRetry} className="mt-2 inline-block underline hover:no-underline">
          Try again
        </a>
      ) : null}
    </div>
  );
}

export function EmptyState({ message }: { message: string }) {
  return (
    <div className="rounded-xl border border-dashed border-white/10 p-6 text-center text-sm text-slate-400">
      {message}
    </div>
  );
}

export function LoadingState({ label = 'Loading…' }: { label?: string }) {
  return <div className="animate-pulse text-sm text-slate-400">{label}</div>;
}

export function PageHeading({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="mb-5 flex flex-wrap items-baseline justify-between gap-3">
      <h2 className="text-xl font-medium">{title}</h2>
      {children}
    </div>
  );
}
