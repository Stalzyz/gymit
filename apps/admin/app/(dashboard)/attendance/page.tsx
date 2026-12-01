import type { AttendanceDevice, AttendanceRecord, Member } from '@gym-saas/types';
import { ErrorState } from '../../../components/state-views';
import { messageOf, serverApi } from '../../../lib/api';
import { getStaffSession } from '../../../lib/staff-session';
import AttendanceCheckInPanel from './attendance-checkin-panel';

export const dynamic = 'force-dynamic';

export default async function AttendancePage() {
  const [api, session] = await Promise.all([serverApi(), getStaffSession()]);
  const organizationName = session?.organizations[0]?.organizationName ?? 'Gym';

  let todayRecords: AttendanceRecord[] = [];
  let insideRecords: AttendanceRecord[] = [];
  let historyRecords: AttendanceRecord[] = [];
  let members: Member[] = [];
  let devices: AttendanceDevice[] = [];
  let error: string | null = null;

  try {
    const [today, inside, historyPage, memberPage, deviceList] = await Promise.all([
      api.attendance.today(),
      api.attendance.inside().catch(() => [] as AttendanceRecord[]),
      api.attendance.history({ limit: 50 }).catch(() => ({ data: [] as AttendanceRecord[] })),
      api.members.list({ limit: 100 }).catch(() => ({ data: [] as Member[] })),
      api.attendance.devices.list().catch(() => [] as AttendanceDevice[]),
    ]);
    todayRecords = today;
    insideRecords = inside;
    historyRecords = historyPage.data;
    members = memberPage.data;
    devices = deviceList;
  } catch (cause) {
    error = messageOf(cause);
  }

  const devicesOnline = devices.filter((d) => d.status === 'ACTIVE').length;

  return (
    <div className="space-y-4">
      {error ? <ErrorState message={error} /> : null}
      <AttendanceCheckInPanel
        members={members.map(({ id, memberCode, name, phone }) => ({
          id,
          memberCode,
          name,
          phone,
        }))}
        todayRecords={todayRecords}
        insideRecords={insideRecords}
        historyRecords={historyRecords}
        devicesOnline={devicesOnline}
        devicesTotal={devices.length}
        organizationName={organizationName}
      />
    </div>
  );
}
