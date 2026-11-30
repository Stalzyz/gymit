'use client';

import Link from 'next/link';
import { ErrorState, PageHeading } from '../../components/state-views';

export default function DashboardError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <section className="rounded-2xl border border-white/10 bg-panel p-6">
      <PageHeading title="Operations">
        <Link href="/" className="text-sm text-accent hover:underline">
          Overview
        </Link>
      </PageHeading>
      <ErrorState message="We couldn't load this section. Your session is unchanged; try again or return to the overview." />
      <button
        type="button"
        onClick={reset}
        className="mt-3 rounded-full border border-accent px-5 py-2 text-sm text-accent hover:bg-accent hover:text-surface"
      >
        Try again
      </button>
    </section>
  );
}
