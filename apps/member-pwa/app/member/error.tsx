'use client';

import Link from 'next/link';

export default function MemberError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="mx-auto max-w-md px-5 py-12">
      <p className="text-xs uppercase tracking-[0.2em] text-accent">Member portal</p>
      <h1 className="mt-3 text-3xl font-semibold">Something went wrong</h1>
      <section
        role="status"
        aria-live="polite"
        className="mt-8 rounded-xl border border-rose-900 bg-rose-950/40 p-4 text-sm text-rose-200"
      >
        <p>We couldn&apos;t load this page. No account details were changed.</p>
      </section>
      <div className="mt-5 flex flex-wrap gap-3">
        <button type="button" onClick={reset} className="button-primary">
          Try again
        </button>
        <Link href="/" className="button-ghost">
          Back to member portal
        </Link>
      </div>
    </main>
  );
}
