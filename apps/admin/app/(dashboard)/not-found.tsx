import Link from 'next/link';
import { EmptyState, PageHeading } from '../../components/state-views';

export default function DashboardNotFound() {
  return (
    <section className="rounded-2xl border border-white/10 bg-panel p-6">
      <PageHeading title="Page not found">
        <Link href="/" className="text-sm text-accent hover:underline">
          Back to overview
        </Link>
      </PageHeading>
      <EmptyState message="That operations page isn't available. Choose a section from the navigation, or return to the overview." />
    </section>
  );
}
