import { describe, expect, it } from 'vitest';
import {
  attendanceCheckInSchema,
  bookClassSchema,
  createAvailabilitySchema,
  createClassSchema,
  createMemberSchema,
  createMembershipPlanSchema,
  createMembershipSchema,
  createTrainerSchema,
  createTrainerSessionSchema,
  paginationSchema,
  qrVerifySchema,
  registerSchema,
  requestOtpSchema,
  verifyOtpSchema,
} from './index';

describe('shared schemas', () => {
  it('coerces and bounds pagination', () => {
    expect(paginationSchema.parse({ page: '2', limit: '25' })).toEqual({ page: 2, limit: 25 });
    expect(() => paginationSchema.parse({ limit: '1000' })).toThrow();
  });

  it('requires a strong password on registration', () => {
    const input = {
      name: 'Owner',
      email: 'owner@example.com',
      phone: '+919999999999',
      password: 'short',
      organizationName: 'Gym',
    };
    expect(() => registerSchema.parse(input)).toThrow();
    expect(registerSchema.parse({ ...input, password: 'a-strong-password' })).toBeTruthy();
  });

  it('rejects a tenant id smuggled into Phase 2 request bodies', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    const member = {
      memberCode: 'MEM-1',
      name: 'Member One',
      phone: '+919999999999',
    };
    expect(createMemberSchema.parse(member)).toEqual(member);
    expect(() => createMemberSchema.parse({ ...member, organizationId: id })).toThrow();
    expect(() =>
      createMembershipSchema.parse({ planVersionId: id, organizationId: id }),
    ).toThrow();
    expect(() =>
      createMembershipPlanSchema.parse({
        name: 'Monthly',
        durationMonths: 1,
        initialPrice: '999.00',
        organizationId: id,
      }),
    ).toThrow();
  });

  it('accepts only valid money, date and token shapes', () => {
    expect(() => createMembershipPlanSchema.parse({
      name: 'Quarterly',
      durationMonths: 3,
      initialPrice: '2499.99',
      taxRate: '0.18',
    })).not.toThrow();
    expect(() => createMembershipPlanSchema.parse({
      name: 'Quarterly',
      durationMonths: 3,
      initialPrice: 2499.99,
    })).toThrow();
    expect(() => createMemberSchema.parse({
      memberCode: 'MEM-1',
      name: 'Member One',
      phone: '+919999999999',
      dob: '01-01-1990',
    })).toThrow();
    expect(() => attendanceCheckInSchema.parse({ memberId: 'not-a-uuid' })).toThrow();
    expect(() => qrVerifySchema.parse({ token: 'short' })).toThrow();
  });

  it('validates Phase 6 fitness inputs and rejects tenant smuggling', () => {
    const id = '11111111-1111-4111-8111-111111111111';
    expect(createTrainerSchema.parse({
      organizationUserId: id,
      outletId: id,
      certifications: ['ACE'],
    })).toBeTruthy();
    expect(() => createTrainerSchema.parse({
      organizationUserId: id, outletId: id, organizationId: id,
    })).toThrow();
    expect(() => createAvailabilitySchema.parse({
      dayOfWeek: 1, startTime: '18:00', endTime: '09:00',
    })).toThrow();
    expect(() => createTrainerSessionSchema.parse({
      trainerId: id, outletId: id, title: 'PT', scheduledAt: '2026-12-01T10:00:00Z',
      durationMinutes: 10,
    })).toThrow();
    expect(() => createClassSchema.parse({
      outletId: id, title: 'Yoga', capacity: 0,
      startAt: '2026-12-01T10:00:00Z', endAt: '2026-12-01T11:00:00Z',
    })).toThrow();
    expect(bookClassSchema.parse({ memberId: id })).toEqual({ memberId: id });
    expect(() => bookClassSchema.parse({ memberId: id, organizationId: id })).toThrow();
  });

  it('allows WhatsApp to be skipped without blocking registration', () => {
    const input = {
      name: 'Owner',
      email: 'owner@example.com',
      password: 'a-strong-password',
      organizationName: 'Gym',
      skipWhatsappVerification: true,
    };
    expect(registerSchema.parse(input)).toMatchObject({ skipWhatsappVerification: true });
    expect(registerSchema.parse({ ...input, whatsappNumber: '+919999999999' })).toMatchObject({
      whatsappNumber: '+919999999999',
    });
    expect(() => registerSchema.parse({ ...input, whatsappNumber: '9999999999' })).toThrow();
  });

  it('accepts only email or WhatsApp OTP channels, never SMS', () => {
    expect(() =>
      requestOtpSchema.parse({
        audience: 'STAFF',
        channel: 'SMS',
        purpose: 'PASSWORDLESS_LOGIN',
        email: 'owner@example.com',
      }),
    ).toThrow();
    expect(() =>
      requestOtpSchema.parse({
        audience: 'STAFF',
        channel: 'EMAIL',
        purpose: 'PASSWORDLESS_LOGIN',
      }),
    ).toThrow();
    expect(
      requestOtpSchema.parse({
        audience: 'MEMBER',
        channel: 'WHATSAPP',
        purpose: 'WHATSAPP_LOGIN',
        whatsappNumber: '+919999999999',
      }),
    ).toMatchObject({ channel: 'WHATSAPP' });
  });

  it('requires a six-digit OTP code and an opaque challenge id', () => {
    expect(() => verifyOtpSchema.parse({ challengeId: 'short', code: '123456' })).toThrow();
    expect(() =>
      verifyOtpSchema.parse({ challengeId: 'x'.repeat(40), code: '12ab56' }),
    ).toThrow();
    expect(verifyOtpSchema.parse({ challengeId: 'x'.repeat(40), code: '123456' })).toMatchObject({
      code: '123456',
    });
  });
});
