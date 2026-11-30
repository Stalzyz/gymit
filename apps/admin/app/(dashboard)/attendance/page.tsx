import type { AttendanceRecord } from '@gym-saas/types';
import { messageOf, serverApi } from '../../../lib/api';

export const dynamic = 'force-dynamic';

export default async function AttendancePage() {
  const api = await serverApi();
  let records: AttendanceRecord[] = [];
  let error: string | null = null;

  try {
    records = await api.attendance.today();
  } catch (cause) {
    error = messageOf(cause);
  }

  return (
    <section className="rounded-2xl border border-white/10 bg-panel p-6">
      <h2 className="text-xl font-medium">Today&apos;s attendance</h2>
      {error ? <p className="mt-4 text-sm text-rose-400">{error}</p> : null}
      <table className="mt-5 w-full text-left text-sm">
        <thead className="text-slate-400">
          <tr>
            <th className="py-2">Member</th>
            <th>Check in</th>
            <th>Check out</th>
            <th>Method</th>
          </tr>
        </thead>
        <tbody>
          {records.map((record) => (
            <tr key={record.id} className="border-t border-white/5">
              <td className="py-2 font-mono text-xs">{record.memberId.slice(0, 8)}</td>
              <td>{new Date(record.checkIn).toLocaleTimeString('en-IN')}</td>
              <td>{record.checkOut ? new Date(record.checkOut).toLocaleTimeString('en-IN') : '—'}</td>
              <td>{record.method}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!error && records.length === 0 ? (
        <p className="mt-4 text-sm text-slate-400">No check-ins recorded today.</p>
      ) : null}
    </section>
  );
}
