import type { AttendanceDevice } from '@gym-saas/types';
import { EmptyState, ErrorState } from '../../../../components/state-views';
import { messageOf, serverApi } from '../../../../lib/api';

export const dynamic = 'force-dynamic';

export default async function DevicesPage() {
  const api = await serverApi();
  let devices: AttendanceDevice[] = [];
  let error: string | null = null;

  try {
    devices = await api.attendance.devices.list();
  } catch (cause) {
    error = messageOf(cause);
  }

  return (
    <section className="rounded-2xl border border-white/10 bg-panel p-6">
      <h2 className="text-xl font-medium">Attendance devices</h2>
      <p className="mt-2 text-sm text-slate-400">Only the mock provider is enabled until a vendor is contracted.</p>
      {error ? <ErrorState message={error} /> : null}
      <table className="mt-5 w-full text-left text-sm">
        <thead className="text-slate-400">
          <tr>
            <th className="py-2">Identifier</th>
            <th>Provider</th>
            <th>Status</th>
            <th>Last seen</th>
          </tr>
        </thead>
        <tbody>
          {devices.map((device) => (
            <tr key={device.id} className="border-t border-white/5">
              <td className="py-2 font-mono text-xs">{device.deviceIdentifier}</td>
              <td>{device.provider}</td>
              <td>{device.status}</td>
              <td>{device.lastSeenAt ? new Date(device.lastSeenAt).toLocaleString('en-IN') : '—'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!error && devices.length === 0 ? (
        <div className="mt-4">
          <EmptyState message="No devices registered yet." />
        </div>
      ) : null}
    </section>
  );
}
