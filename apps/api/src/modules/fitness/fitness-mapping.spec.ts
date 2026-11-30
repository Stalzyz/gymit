import { describe, expect, it } from 'vitest';
import {
  addMinutes,
  isTrainerRole,
  mapPlanAssignment,
  mapTrainer,
  parseDateOnly,
  type TrainerRow,
} from './fitness-mapping';

describe('fitness mapping helpers', () => {
  it('parses date-only values strictly', () => {
    expect(parseDateOnly('2026-12-01').toISOString()).toBe('2026-12-01T00:00:00.000Z');
    expect(() => parseDateOnly('2026-13-01')).toThrow('INVALID_DATE');
    expect(() => parseDateOnly('01-12-2026')).toThrow('INVALID_DATE');
  });

  it('adds session duration without mutating the input', () => {
    expect(addMinutes('2026-12-01T10:00:00.000Z', 45).toISOString()).toBe(
      '2026-12-01T10:45:00.000Z',
    );
  });

  it('recognises the trainer role explicitly', () => {
    expect(isTrainerRole(['Trainer'])).toBe(true);
    expect(isTrainerRole(['TRAINER'])).toBe(true);
    expect(isTrainerRole(['GYM_OWNER'])).toBe(false);
    expect(isTrainerRole([])).toBe(false);
  });

  it('maps trainer profile fields without exposing unrelated tenant data', () => {
    const row = {
      id: 'trainer-1',
      organizationId: 'org-1',
      staffProfileId: 'profile-1',
      specialization: 'Strength',
      bio: null,
      certifications: [{ type: 'wrong-shape' }, 'ACE'],
      status: 'ACTIVE',
      createdAt: new Date('2026-12-01T10:00:00.000Z'),
      staffProfile: {
        organizationUserId: 'org-user-1',
        outletId: 'outlet-1',
        organizationUser: {
          user: { name: 'Coach Rao', email: 'coach@example.invalid' },
        },
      },
    } as unknown as TrainerRow;
    expect(mapTrainer(row)).toEqual({
      id: 'trainer-1',
      organizationId: 'org-1',
      staffProfileId: 'profile-1',
      organizationUserId: 'org-user-1',
      outletId: 'outlet-1',
      name: 'Coach Rao',
      email: 'coach@example.invalid',
      specialization: 'Strength',
      bio: null,
      certifications: ['ACE'],
      status: 'ACTIVE',
      createdAt: '2026-12-01T10:00:00.000Z',
    });
  });

  it('keeps workout and diet assignments distinguishable', () => {
    const row = {
      id: 'assignment-1',
      organizationId: 'org-1',
      memberId: 'member-1',
      planId: 'plan-1',
      status: 'ACTIVE',
      startDate: new Date('2026-12-01T00:00:00.000Z'),
      endDate: null,
      assignedAt: new Date('2026-12-01T09:00:00.000Z'),
    } as unknown as Parameters<typeof mapPlanAssignment>[0];
    expect(mapPlanAssignment(row, 'WORKOUT').kind).toBe('WORKOUT');
    expect(mapPlanAssignment(row, 'DIET').kind).toBe('DIET');
  });
});
