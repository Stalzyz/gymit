import { LoadingState, PageHeading } from '../../components/state-views';

export default function DashboardLoading() {
  return (
    <section className="rounded-2xl border border-white/10 bg-panel p-6" aria-busy="true">
      <PageHeading title="Operations" />
      <LoadingState label="Loading your workspace…" />
    </section>
  );
}
