/** Every job and event must be attributable to one organization. */
export interface TenantJobData {
  organizationId: string;
  eventId?: string;
  [key: string]: unknown;
}

export const hasTenantScope = (data: unknown): data is TenantJobData =>
  data !== null &&
  typeof data === 'object' &&
  typeof (data as Record<string, unknown>).organizationId === 'string' &&
  (data as Record<string, unknown>).organizationId !== '';
