import { describe, expect, it } from 'vitest';
import { defaultErrorCode } from './all-exceptions.filter';

describe('defaultErrorCode', () => {
  it('uses stable codes for known statuses', () => {
    expect(defaultErrorCode(400)).toBe('VALIDATION_ERROR');
    expect(defaultErrorCode(403)).toBe('PERMISSION_DENIED');
    expect(defaultErrorCode(503)).toBe('SERVICE_UNAVAILABLE');
  });

  it('falls back to INTERNAL_ERROR', () => {
    expect(defaultErrorCode(418)).toBe('INTERNAL_ERROR');
  });
});
