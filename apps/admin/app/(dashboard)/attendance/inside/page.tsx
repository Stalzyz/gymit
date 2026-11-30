import type { AttendanceRecord } from '@gym-saas/types';
import { EmptyState, ErrorState } from '../../../../components/state-views';
import { messageOf, serverApi } from '../../../../lib/api';

export const dynamic = 'force-dynamic';

export default async function InsideNowPage() {
  const api = await serverApi();
  let records: AttendanceRecord[] = [];
  let error: string | null = null;

  try {
    records = await api.attendance.inside();
  } catch (cause) {
    error = messageOf(cause);
  }

  return (
    <section className="rounded-2xl border border-white/10 bg-panel p-6">
      <h2 className="text-xl font-medium">Inside now</h2>
      {error ? <ErrorState message={error} /> : null}
      <p className="mt-2 text-sm text-slate-400">{records.length} open check-in(s)</p>
      <ul className="mt-5 space-y-2 text-sm">
        {records.map((record) => (
          <li key={record.id} className="flex justify-between rounded-lg border border-white/5 px-4 py-3">
            <span className="font-mono text-xs">{record.memberId.slice(0, 8)}</span>
            <span>{new Date(record.checkIn).toLocaleTimeString('en-IN')}</span>
          </li>
        ))}
      </ul>
      {!error && records.length === 0 ? (
        <div className="mt-4">
          <EmptyState message="Nobody is currently checked in." />
        </div>
      ) : null}
    </section>
  );
}
