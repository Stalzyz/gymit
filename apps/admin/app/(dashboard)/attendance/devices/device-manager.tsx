'use client';

import { createApiClient } from '@gym-saas/api-client';
import type { AttendanceDevice, Outlet } from '@gym-saas/types';
import { useState, type FormEvent } from 'react';

const api = createApiClient({ baseUrl: '/api/tenant' });
const input =
  'mt-1 w-full rounded-xl border border-white/10 bg-surface px-3 py-2.5 text-sm text-slate-100';

export default function DeviceManager({
  initialDevices,
  outlets,
  initialError,
}: {
  initialDevices: AttendanceDevice[];
  outlets: Outlet[];
  initialError: string | null;
}) {
  const [devices, setDevices] = useState(initialDevices);
  const [outletId, setOutletId] = useState(outlets[0]?.id ?? '');
  const [deviceIdentifier, setDeviceIdentifier] = useState('');
  const [message, setMessage] = useState(initialError ?? '');
  const [busy, setBusy] = useState(false);

  async function createDevice(event: FormEvent) {
    event.preventDefault();
    if (!outletId || !deviceIdentifier.trim()) return;
    setBusy(true);
    setMessage('');
    try {
      const created = await api.attendance.devices.create({
        outletId,
        deviceIdentifier: deviceIdentifier.trim(),
        provider: 'MOCK',
      });
      setDevices((prev) => [created, ...prev]);
      setDeviceIdentifier('');
      setMessage('Device registered.');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Unable to add device.');
    } finally {
      setBusy(false);
    }
  }

  async function testDevice(id: string) {
    setMessage('');
    try {
      const result = await api.attendance.devices.test(id);
      setMessage(result.ok ? 'Device heartbeat OK.' : 'Device test failed.');
    } catch (cause) {
      setMessage(cause instanceof Error ? cause.message : 'Device test failed.');
    }
  }

  const outletMap = new Map(outlets.map((o) => [o.id, o.name]));

  return (
    <div className="mt-6 space-y-6">
      <form onSubmit={createDevice} className="rounded-2xl border border-accent/30 bg-accent/5 p-5">
        <h3 className="text-lg font-medium">Register biometric / kiosk device</h3>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="text-sm text-slate-300">
            Gym / Outlet
            <select
              className={input}
              required
              value={outletId}
              onChange={(e) => setOutletId(e.target.value)}
            >
              {outlets.map((outlet) => (
                <option key={outlet.id} value={outlet.id}>
                  {outlet.name} ({outlet.code})
                </option>
              ))}
            </select>
          </label>
          <label className="text-sm text-slate-300">
            Device identifier / serial
            <input
              className={input}
              required
              placeholder="ESSL-MAIN-GATE-01"
              value={deviceIdentifier}
              onChange={(e) => setDeviceIdentifier(e.target.value)}
            />
          </label>
        </div>
        <button
          type="submit"
          disabled={busy || !outletId}
          className="mt-4 rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-surface disabled:opacity-60"
        >
          {busy ? 'Registering…' : 'Register device'}
        </button>
      </form>

      {message ? <p className="text-sm text-emerald-300">{message}</p> : null}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-slate-400">
            <tr>
              <th className="py-2">Identifier</th>
              <th>Outlet</th>
              <th>Provider</th>
              <th>Status</th>
              <th>Last seen</th>
              <th className="text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {devices.map((device) => (
              <tr key={device.id} className="border-t border-white/5">
                <td className="py-3 font-mono text-xs text-accent">{device.deviceIdentifier}</td>
                <td>{outletMap.get(device.outletId) ?? device.outletId.slice(0, 8)}</td>
                <td>{device.provider}</td>
                <td>{device.status}</td>
                <td>
                  {device.lastSeenAt
                    ? new Date(device.lastSeenAt).toLocaleString('en-IN')
                    : 'Never'}
                </td>
                <td className="text-right">
                  <button
                    type="button"
                    onClick={() => void testDevice(device.id)}
                    className="rounded-full border border-white/20 px-3 py-1 text-xs text-slate-200 hover:border-accent hover:text-accent"
                  >
                    Test
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {devices.length === 0 ? (
          <p className="mt-4 text-sm text-slate-400">No biometric devices registered yet.</p>
        ) : null}
      </div>
    </div>
  );
}
