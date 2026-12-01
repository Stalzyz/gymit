import Link from 'next/link';
import type { AttendanceDevice, Outlet } from '@gym-saas/types';
import { messageOf, serverApi } from '../../../../lib/api';
import DeviceManager from './device-manager';

export const dynamic = 'force-dynamic';

export default async function AttendanceDevicesPage() {
  const api = await serverApi();
  let devices: AttendanceDevice[] = [];
  let outlets: Outlet[] = [];
  let error: string | null = null;

  try {
    const [deviceList, outletList] = await Promise.all([
      api.attendance.devices.list(),
      api.outlets.list(),
    ]);
    devices = deviceList;
    outlets = outletList;
  } catch (cause) {
    error = messageOf(cause);
  }

  return (
    <section className="rounded-2xl border border-white/10 bg-panel p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">
            Attendance
          </p>
          <h2 className="mt-1 text-2xl font-semibold">Biometric &amp; Kiosk Devices</h2>
        </div>
        <Link href="/attendance" className="text-sm text-accent hover:underline">
          &larr; Back to attendance
        </Link>
      </div>
      <DeviceManager initialDevices={devices} outlets={outlets} initialError={error} />
    </section>
  );
}
