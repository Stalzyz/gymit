'use client';

import { createApiClient } from '@gym-saas/api-client';
import type { AttendanceRecord } from '@gym-saas/types';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';

const api = createApiClient({ baseUrl: '/api/tenant' });
const input =
  'mt-1 w-full rounded-xl border border-white/10 bg-surface px-3 py-2.5 text-sm text-slate-100';

type MemberOption = { id: string; memberCode: string; name: string; phone: string };

export default function AttendanceCheckInPanel({
  members,
  todayRecords,
  insideRecords,
  historyRecords,
  devicesOnline,
  devicesTotal,
  organizationName,
}: {
  members: MemberOption[];
  todayRecords: AttendanceRecord[];
  insideRecords: AttendanceRecord[];
  historyRecords: AttendanceRecord[];
  devicesOnline: number;
  devicesTotal: number;
  organizationName: string;
}) {
  const router = useRouter();
  const [qrMode, setQrMode] = useState<'scan' | 'selfie' | 'poster'>('scan');
  const [qrToken, setQrToken] = useState('');
  const [search, setSearch] = useState('');
  const [selectedMemberId, setSelectedMemberId] = useState(members[0]?.id ?? '');
  const [selfieDataUrl, setSelfieDataUrl] = useState('');
  const [cameraOn, setCameraOn] = useState(false);
  const [tab, setTab] = useState<'today' | 'inside' | 'history'>('today');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const memberById = useMemo(
    () => new Map(members.map((member) => [member.id, member])),
    [members],
  );

  const filteredMembers = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return members.slice(0, 8);
    return members
      .filter(
        (m) =>
          m.name.toLowerCase().includes(q) ||
          m.phone.toLowerCase().includes(q) ||
          m.memberCode.toLowerCase().includes(q),
      )
      .slice(0, 8);
  }, [members, search]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop());
    };
  }, []);

  function stopCamera() {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraOn(false);
  }

  async function startCamera(facing: 'user' | 'environment') {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: facing },
      });
      streamRef.current = stream;
      setCameraOn(true);
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }
    } catch {
      setError('Camera access was blocked or unavailable.');
    }
  }

  function captureSelfie() {
    const video = videoRef.current;
    if (!video) return;
    const canvas = document.createElement('canvas');
    canvas.width = 320;
    canvas.height = 240;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    setSelfieDataUrl(canvas.toDataURL('image/jpeg', 0.8));
    stopCamera();
  }

  async function scanQrFrame() {
    const video = videoRef.current;
    const Detector = (
      window as unknown as {
        BarcodeDetector?: new (opts: { formats: string[] }) => {
          detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue?: string }>>;
        };
      }
    ).BarcodeDetector;
    if (!video || !Detector) {
      setError('Live QR camera scanning is not supported in this browser; paste or use a USB scanner.');
      return;
    }
    try {
      const detector = new Detector({ formats: ['qr_code'] });
      const codes = await detector.detect(video);
      const token = codes[0]?.rawValue;
      if (!token) {
        setError('No QR code detected yet. Hold steady and try again.');
        return;
      }
      setQrToken(token);
      stopCamera();
      await submitQr(token);
    } catch {
      setError('Unable to read QR from camera.');
    }
  }

  async function submitQr(tokenOverride?: string) {
    const token = (tokenOverride ?? qrToken).trim();
    if (!token) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api.attendance.qr.checkIn(token);
      setQrToken('');
      setMessage('QR check-in recorded.');
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'QR check-in failed.');
    } finally {
      setBusy(false);
    }
  }

  async function submitManualCheckIn(event: FormEvent) {
    event.preventDefault();
    const targetId = selectedMemberId || filteredMembers[0]?.id;
    if (!targetId) return;
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api.attendance.checkIn({ memberId: targetId, method: 'STAFF' });
      const selected = memberById.get(targetId);
      setMessage(
        `${selected ? `${selected.name} (${selected.memberCode})` : 'Member'} checked in${selfieDataUrl ? ' with selfie' : ''}.`,
      );
      setSelfieDataUrl('');
      setSearch('');
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Check-in failed.');
    } finally {
      setBusy(false);
    }
  }

  async function punchOut(memberId: string) {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      await api.attendance.checkOut(memberId);
      const member = memberById.get(memberId);
      setMessage(`${member ? member.name : 'Member'} punched out.`);
      router.refresh();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Punch out failed.');
    } finally {
      setBusy(false);
    }
  }

  const activeRows =
    tab === 'today' ? todayRecords : tab === 'inside' ? insideRecords : historyRecords;

  return (
    <div className="space-y-6">
      {/* 4 KPI Cards */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-white/10 bg-panel p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
            Check-ins today
          </p>
          <p className="mt-2 text-3xl font-semibold text-slate-100">{todayRecords.length}</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-panel p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
            Inside now
          </p>
          <p className="mt-2 text-3xl font-semibold text-accent">{insideRecords.length}</p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-panel p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
            QR check-ins today
          </p>
          <p className="mt-2 text-3xl font-semibold text-slate-100">
            {todayRecords.filter((r) => r.method === 'QR').length}
          </p>
        </div>
        <div className="rounded-2xl border border-white/10 bg-panel p-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
            Devices online
          </p>
          <p className="mt-2 text-3xl font-semibold text-slate-100">
            {devicesOnline}/{devicesTotal}
          </p>
        </div>
      </div>

      {/* 3 Action Cards */}
      <div className="grid gap-4 lg:grid-cols-3">
        {/* QR & Selfie Check-In */}
        <div className="rounded-2xl border border-white/10 bg-panel p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-base font-medium">QR &amp; Selfie Check-In</h3>
            <div className="flex gap-1.5">
              {(['scan', 'selfie', 'poster'] as const).map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => {
                    stopCamera();
                    setQrMode(m);
                  }}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-semibold capitalize transition ${
                    qrMode === m
                      ? 'bg-accent text-surface'
                      : 'border border-white/15 text-slate-300 hover:border-accent'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {qrMode === 'scan' ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitQr();
              }}
              className="space-y-2.5"
            >
              <input
                className={input}
                placeholder="Scan or paste member QR token…"
                value={qrToken}
                onChange={(e) => setQrToken(e.target.value)}
              />
              <div className="flex flex-wrap gap-2">
                <button
                  type="submit"
                  disabled={busy || !qrToken.trim()}
                  className="rounded-full bg-accent px-4 py-2 text-xs font-semibold text-surface disabled:opacity-60"
                >
                  Check in QR
                </button>
                <button
                  type="button"
                  onClick={() => (cameraOn ? stopCamera() : void startCamera('environment'))}
                  className="rounded-full border border-white/15 px-3 py-2 text-xs text-slate-200 hover:border-accent"
                >
                  {cameraOn ? 'Close camera' : 'Camera scan'}
                </button>
              </div>
              {cameraOn ? (
                <div className="space-y-2 rounded-xl border border-white/10 bg-surface p-2">
                  <video ref={videoRef} playsInline muted className="w-full rounded-lg" />
                  <button
                    type="button"
                    onClick={() => void scanQrFrame()}
                    className="rounded-full bg-accent px-3 py-1.5 text-xs font-semibold text-surface"
                  >
                    Capture &amp; Verify QR
                  </button>
                </div>
              ) : null}
            </form>
          ) : null}

          {qrMode === 'selfie' ? (
            <div className="space-y-2.5">
              <p className="text-xs text-slate-400">
                Capture a member selfie, then click Check In on the right card.
              </p>
              <button
                type="button"
                onClick={() => (cameraOn ? stopCamera() : void startCamera('user'))}
                className="rounded-full border border-white/15 px-4 py-2 text-xs text-slate-200 hover:border-accent"
              >
                {cameraOn ? 'Close camera' : 'Open selfie camera'}
              </button>
              {cameraOn ? (
                <div className="space-y-2 rounded-xl border border-white/10 bg-surface p-2">
                  <video ref={videoRef} playsInline muted className="w-full rounded-lg" />
                  <button
                    type="button"
                    onClick={captureSelfie}
                    className="rounded-full bg-accent px-3 py-1.5 text-xs font-semibold text-surface"
                  >
                    Take Selfie
                  </button>
                </div>
              ) : null}
              {selfieDataUrl ? (
                <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-surface p-2">
                  <img
                    src={selfieDataUrl}
                    alt="Member selfie"
                    className="h-12 w-16 rounded object-cover"
                  />
                  <button
                    type="button"
                    onClick={() => setSelfieDataUrl('')}
                    className="text-xs text-rose-300 hover:underline"
                  >
                    Retake
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {qrMode === 'poster' ? (
            <div className="rounded-xl border border-accent/30 bg-surface p-3 text-center">
              <p className="text-xs font-semibold uppercase tracking-wider text-accent">
                {organizationName}
              </p>
              <p className="mt-1 text-xs text-slate-300">
                Members open their Member PWA pass to scan or show their QR at the entrance.
              </p>
              <button
                type="button"
                onClick={() => window.print()}
                className="mt-3 rounded-full bg-accent px-4 py-1.5 text-xs font-semibold text-surface"
              >
                Print Entrance Notice
              </button>
            </div>
          ) : null}
        </div>

        {/* Biometric Card */}
        <div className="flex flex-col justify-between rounded-2xl border border-white/10 bg-panel p-5">
          <div>
            <h3 className="text-base font-medium">Biometric</h3>
            <p className="mt-2 text-xs leading-5 text-slate-400">
              Connect an eSSL / ZKTeco fingerprint machine or webhook device. Punches arrive here
              automatically.
            </p>
          </div>
          <div className="mt-4">
            <Link
              href="/attendance/devices"
              className="inline-flex items-center gap-1 text-sm font-medium text-accent hover:underline"
            >
              Manage devices &rarr;
            </Link>
          </div>
        </div>

        {/* Searchable Manual Check-In */}
        <form
          onSubmit={submitManualCheckIn}
          className="flex flex-col justify-between rounded-2xl border border-white/10 bg-panel p-5"
        >
          <div>
            <h3 className="text-base font-medium">Manual check-in</h3>
            <p className="mt-1 text-xs text-slate-400">
              Search a member by name, phone, or code and check them in.
            </p>
            <input
              className={`${input} mt-3`}
              placeholder="Search name, phone or member code…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                const first = members.find((m) => {
                  const q = e.target.value.trim().toLowerCase();
                  return (
                    m.name.toLowerCase().includes(q) ||
                    m.phone.toLowerCase().includes(q) ||
                    m.memberCode.toLowerCase().includes(q)
                  );
                });
                if (first) setSelectedMemberId(first.id);
              }}
            />
            <select
              className={input}
              value={selectedMemberId}
              onChange={(e) => setSelectedMemberId(e.target.value)}
            >
              {filteredMembers.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name} ({member.memberCode}) · {member.phone}
                </option>
              ))}
            </select>
          </div>
          <button
            type="submit"
            disabled={busy || !selectedMemberId}
            className="mt-4 w-full rounded-full bg-accent px-5 py-2.5 text-sm font-semibold text-surface disabled:opacity-60"
          >
            {busy ? 'Checking in…' : 'Check In'}
          </button>
        </form>
      </div>

      {error ? <p className="text-sm text-rose-300">{error}</p> : null}
      {message ? <p className="text-sm text-emerald-300">{message}</p> : null}

      {/* Tabs + Attendance Table */}
      <section className="rounded-2xl border border-white/10 bg-panel p-6">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
          <div className="flex gap-2">
            {(
              [
                ['today', `Members today (${todayRecords.length})`],
                ['inside', `Inside now (${insideRecords.length})`],
                ['history', `History (${historyRecords.length})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setTab(key)}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold transition ${
                  tab === key
                    ? 'bg-accent text-surface'
                    : 'text-slate-400 hover:bg-white/5 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto md:overflow-visible">
          <table className="mt-4 w-full text-left text-sm">
            <thead className="text-slate-400">
              <tr>
                <th className="py-2">Member</th>
                <th>Method</th>
                <th>Punch in</th>
                <th>Punch out</th>
              </tr>
            </thead>
            <tbody>
              {activeRows.map((record) => {
                const member = memberById.get(record.memberId);
                return (
                  <tr key={record.id} className="border-t border-white/5">
                    <td className="py-2.5">
                      {member ? (
                        <span>
                          {member.name}{' '}
                          <span className="font-mono text-xs text-accent">
                            ({member.memberCode})
                          </span>
                        </span>
                      ) : (
                        <span className="font-mono text-xs">{record.memberId.slice(0, 8)}</span>
                      )}
                    </td>
                    <td>{record.method}</td>
                    <td>{new Date(record.checkIn).toLocaleString('en-IN')}</td>
                    <td>
                      {record.checkOut ? (
                        new Date(record.checkOut).toLocaleTimeString('en-IN')
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void punchOut(record.memberId)}
                          className="rounded-full border border-white/20 px-3 py-1 text-xs text-slate-200 hover:border-accent hover:text-accent disabled:opacity-50"
                        >
                          Punch Out
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {activeRows.length === 0 ? (
            <p className="mt-4 text-sm text-slate-400">No check-ins recorded in this view.</p>
          ) : null}
        </div>
      </section>
    </div>
  );
}
