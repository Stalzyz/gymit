import type { Enquiry } from '@gym-saas/types';
import { EmptyState, ErrorState } from '../../../components/state-views';
import { messageOf, serverApi } from '../../../lib/api';
import EnquiryCreateForm from './enquiry-create-form';

export const dynamic = 'force-dynamic';

export default async function EnquiriesPage() {
  const api = await serverApi();
  let enquiries: Enquiry[] = [];
  let pipeline: Array<{ status: string; count: number; value: number }> = [];
  let error: string | null = null;
  let total = 0;

  try {
    const [page, pipelineRows] = await Promise.all([
      api.enquiries.list({ limit: 100 }),
      api.crm.pipeline(),
    ]);
    enquiries = page.data;
    total = page.meta?.total ?? page.data.length;
    pipeline = pipelineRows;
  } catch (cause) {
    error = messageOf(cause);
  }

  return (
    <div className="space-y-6">
      {pipeline.length > 0 ? (
        <section className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {pipeline.map((stage) => (
            <div key={stage.status} className="rounded-2xl border border-white/10 bg-panel p-4">
              <p className="text-xs uppercase tracking-wider text-slate-400">{stage.status}</p>
              <p className="mt-2 text-2xl font-semibold text-slate-100">{stage.count}</p>
            </div>
          ))}
        </section>
      ) : null}

      <section className="rounded-2xl border border-white/10 bg-panel p-6">
        <EnquiryCreateForm />
        <div className="flex items-baseline justify-between">
          <h2 className="text-xl font-medium">Enquiries &amp; CRM</h2>
          <p className="text-sm text-slate-400">{total} total</p>
        </div>
        {error ? <ErrorState message={error} /> : null}
        <div className="overflow-x-auto md:overflow-visible"><table className="mt-5 w-full text-left text-sm block md:table">
          <thead className="text-slate-400">
            <tr>
              <th className="py-2">Name</th>
              <th>Phone</th>
              <th>Interest</th>
              <th>Score</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {enquiries.map((enquiry) => (
              <tr key={enquiry.id} className="border-t border-white/5">
                <td className="py-2">{enquiry.name}</td>
                <td>{enquiry.phone}</td>
                <td>{enquiry.interestedIn ?? '—'}</td>
                <td>{enquiry.score}</td>
                <td className="font-mono text-xs text-accent">{enquiry.status}</td>
              </tr>
            ))}
          </tbody>
        </table>
        </div>
        {!error && enquiries.length === 0 ? (
          <div className="mt-4">
            <EmptyState message="No enquiries yet in this organization." />
          </div>
        ) : null}
      </section>
    </div>
  );
}
