import type { ReactNode } from 'react';

/**
 * Shared, accessible state views. They explain API results only; every
 * authorization decision still happens in the backend.
 */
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
