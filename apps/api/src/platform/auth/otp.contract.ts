import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { AuditService } from '../audit/audit.service';
import { RedisService } from '../cache/redis.service';
import { AppConfigService } from '../config/config.service';
import { PrismaService } from '../database/prisma.service';
import { MailService } from '../mail/mail.service';
import { tokenHash } from './auth.tokens';
import { OtpService } from './otp.service';
import { WhatsAppAuthClient } from './whatsapp-auth.client';
import type {
  AuthOtpRequestDto,
  ExternalAuthAudience,
  ExternalOtpPurpose,
  OtpAudience,
  OtpPurpose,
} from './otp.dto';
import type { OtpChallengeResponse } from './otp.service';

/**
 * OtpService imports WhatsAppAuthClient as a type-only symbol, so the emitted
 * `design:paramtypes` metadata cannot name that provider. Restating the exact
 * constructor signature here lets Nest resolve the unchanged core service.
 */
Reflect.defineMetadata(
  'design:paramtypes',
  [PrismaService, RedisService, AuditService, MailService, WhatsAppAuthClient, AppConfigService],
  OtpService,
);

/** Frontend audience/purpose → internal OTP core enums. */
export const mapOtpAudience = (audience: ExternalAuthAudience): OtpAudience =>
  audience === 'MEMBER' ? 'MEMBER' : 'USER';

export const mapOtpPurpose = (purpose: ExternalOtpPurpose): OtpPurpose => {
  if (purpose === 'PASSWORDLESS_LOGIN' || purpose === 'WHATSAPP_LOGIN') return 'LOGIN';
  if (purpose === 'PASSWORD_RECOVERY') return 'PASSWORD_RESET';
  return purpose;
};

/** Google has no reset-purpose flow here; both LOGIN and LINK are login exchanges. */
export const mapGooglePurpose = (_purpose: 'LOGIN' | 'LINK'): OtpPurpose => 'LOGIN';

export const contactForDto = (dto: Pick<AuthOtpRequestDto, 'channel' | 'email' | 'whatsappNumber'>): string => {
  const contact = dto.channel === 'EMAIL' ? dto.email : dto.whatsappNumber;
  if (!contact) {
    throw new BadRequestException({
      code: 'OTP_CONTACT_REQUIRED',
      message:
        dto.channel === 'EMAIL'
          ? 'An email address is required for this code'
          : 'A WhatsApp number is required for this code',
    });
  }
  return contact;
};

/** The HTTP response contract deliberately renames `destinationMasked`. */
export interface PublicOtpChallenge {
  challengeId: string;
  maskedDestination: string;
  expiresAt: string;
  resendAt: string;
}

export const toPublicChallenge = (
  challenge: OtpChallengeResponse,
  config: AppConfigService,
): PublicOtpChallenge => ({
  challengeId: challenge.challengeId,
  maskedDestination: challenge.destinationMasked,
  expiresAt: challenge.expiresAt,
  resendAt: new Date(
    Date.now() + config.values.OTP_RESEND_COOLDOWN_SECONDS * 1000,
  ).toISOString(),
});

export const assertAudience = (
  actual: ExternalAuthAudience,
  expected: ExternalAuthAudience | readonly ExternalAuthAudience[],
): void => {
  const allowed = Array.isArray(expected) ? expected : [expected];
  if (!allowed.includes(actual)) {
    throw new BadRequestException({
      code: 'OTP_AUDIENCE_MISMATCH',
      message: 'This sign-in route does not accept that audience',
    });
  }
};

interface GoogleStateMeta {
  audience: ExternalAuthAudience;
  purpose: 'LOGIN' | 'LINK';
}

const googleMetaKey = (state: string): string => `oauth:google:meta:${tokenHash(state)}`;
const GOOGLE_META_TTL_SECONDS = 10 * 60;

/** Keeps the audience out of the browser-controlled state value. */
export async function storeGoogleStateMeta(
  redis: RedisService,
  state: string,
  meta: GoogleStateMeta,
): Promise<void> {
  await redis.client.set(
    googleMetaKey(state),
    JSON.stringify(meta),
    'EX',
    GOOGLE_META_TTL_SECONDS,
  );
}

export async function readGoogleStateMeta(
  redis: RedisService,
  state: string,
): Promise<GoogleStateMeta | null> {
  const raw = await redis.client.getdel(googleMetaKey(state));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as GoogleStateMeta;
  } catch {
    return null;
  }
}
