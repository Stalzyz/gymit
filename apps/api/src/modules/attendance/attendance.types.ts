export const ATTENDANCE_METHODS = ['QR', 'BIOMETRIC', 'MANUAL', 'STAFF'] as const;

export type AttendanceMethodValue = (typeof ATTENDANCE_METHODS)[number];

export const isAttendanceMethod = (value: unknown): value is AttendanceMethodValue =>
  typeof value === 'string' && (ATTENDANCE_METHODS as readonly string[]).includes(value);

/** Device event ids are free-form strings; only UUIDs can back sourceEventId. */
export const isUuid = (value: unknown): value is string =>
  typeof value === 'string' &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
