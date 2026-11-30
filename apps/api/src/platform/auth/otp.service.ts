import { BadRequestException, HttpException, Injectable } from '@nestjs/common';
import { createHmac, randomInt } from 'node:crypto';
import { AuditService, type AuditEntry } from '../audit/audit.service';
import { RedisService } from '../cache/redis.service';
import { AppConfigService } from '../config/config.service';
import { PrismaService } from '../database/prisma.service';
import { withPlatformContext, withTenantTransaction } from '../database/tenant-transaction';
import { MailService } from '../mail/mail.service';
import { normalizeEmail, randomToken, safeEqual, tokenHash } from './auth.tokens';
import type { OtpAudience, OtpChannel, OtpPurpose } from './otp.dto';
import { normalizeWhatsappNumber, type WhatsAppAuthClient } from './whatsapp-auth.client';

const SEND_WINDOW_SECONDS = 15 * 60;
const MAX_SENDS_PER_WINDOW = 5;
const CONSUMED_TTL_SECONDS = 60;
const OTP_SYSTEM_ACTOR_ID = '00000000-0000-4000-8000-000000000002';

type OtpAction =
  | 'auth.otp.requested'
  | 'auth.otp.resent'
  | 'auth.otp.verified'
  | 'auth.otp.failed'
  | 'auth.otp.rate_limited';

export interface OtpRequestInput {
  purpose: OtpPurpose;
  channel: OtpChannel;
  audience: OtpAudience;
  contact: string;
  userId?: string;
  memberId?: string;
  organizationId?: string;
  /** Caller-supplied client IP; used only in the rate-limit key. */
  ip?: string;
  requestId?: string;
}

/** Only hashes and opaque identifiers leave the service; never the plain code. */
export interface OtpChallengeResponse {
  challengeId: string;
  purpose: OtpPurpose;
  channel: OtpChannel;
  audience: OtpAudience;
  destinationMasked: string;
  expiresAt: string;
}

export interface OtpVerificationResult {
  verified: true;
  purpose: OtpPurpose;
  channel: OtpChannel;
  audience: OtpAudience;
  contact: string;
  userId: string | null;
  memberId: string | null;
  organizationId: string | null;
  verifiedAt: string;
}

/** Serialized into `otp:challenge:<tokenHash(challengeId)>`. */
export interface OtpChallengeRecord {
  purpose: OtpPurpose;
  channel: OtpChannel;
  audience: OtpAudience;
  /** Normalized email or E.164 number; never included in Redis key names. */
  contact: string;
  recipientHash: string;
  userId: string | null;
  memberId: string | null;
  organizationId: string | null;
  codeHash: string;
  attempts: number;
  expiresAt: string;
  consumedAt: string | null;
  createdAt: string;
  lastSentAt: string;
  destinationMasked: string;
  /** Internal only: an unrecognized recipient gets a structurally identical challenge. */
  dummy: boolean;
}

interface ResolvedRecipient {
  exists: boolean;
  userId: string | null;
  memberId: string | null;
  organizationId: string | null;
  actorId: string | null;
}

interface OtpAuditContext {
  actorId: string | null;
  requestId?: string;
  purpose: OtpPurpose;
  channel: OtpChannel;
  destinationMasked: string;
}

const challengeKey = (hash: string): string => `otp:challenge:${hash}`;
const recipientKey = (purpose: string, channel: string, hash: string): string =>
  `otp:recipient:${purpose}:${channel}:${hash}`;
const resendKey = (hash: string): string => `otp:resend:${hash}`;
const rateKey = (hash: string, ip: string): string => `otp:rate:${hash}:${ip}`;

/**
 * Email-first OTP core. Challenge identifiers are opaque bearer tokens; only
 * their SHA-256 hash is used as a Redis key. The six-digit code exists only as
 * an HMAC-SHA256 digest in Redis and in the outbound provider message.
 */
@Injectable()
export class OtpService {
  private readonly otpKey: Buffer;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly audit: AuditService,
    private readonly mail: MailService,
    private readonly whatsapp: WhatsAppAuthClient,
    private readonly config: AppConfigService,
  ) {
    // A dedicated secret is preferred; SESSION_SECRET with a fixed label is a
    // safe derivation fallback because SESSION_SECRET is required at boot.
    this.otpKey = this.config.values.OTP_SECRET
      ? Buffer.from(this.config.values.OTP_SECRET, 'utf8')
      : createHmac('sha256', this.config.values.SESSION_SECRET)
          .update('gym-saas:otp:v1')
          .digest();
  }

  async request(input: OtpRequestInput): Promise<OtpChallengeResponse> {
    const contact = this.normalizeContact(input.channel, input.contact);
    const recipient = await this.resolveRecipient(input, contact);
    const recipientHash = this.contactHash(contact);
    const context: OtpAuditContext = {
      actorId: recipient.actorId,
      ...(input.requestId !== undefined ? { requestId: input.requestId } : {}),
      purpose: input.purpose,
      channel: input.channel,
      destinationMasked: maskContact(input.channel, contact),
    };

    await this.assertCooldown(recipientHash, context);
    await this.assertSendAllowed(recipientHash, input.ip, context);

    const challengeId = randomToken();
    const challengeHash = tokenHash(challengeId);
    const code = this.newCode();
    const now = new Date();
    const ttl = this.config.values.OTP_TTL_SECONDS;
    const record: OtpChallengeRecord = {
      purpose: input.purpose,
      channel: input.channel,
      audience: input.audience,
      contact,
      recipientHash,
      userId: recipient.userId,
      memberId: recipient.memberId,
      organizationId: recipient.organizationId,
      codeHash: this.hashCode(code),
      attempts: 0,
      expiresAt: new Date(now.getTime() + ttl * 1000).toISOString(),
      consumedAt: null,
      createdAt: now.toISOString(),
      lastSentAt: now.toISOString(),
      destinationMasked: context.destinationMasked,
      dummy: !recipient.exists,
    };

    // Only one live challenge per purpose/channel/recipient.
    const previousHash = await this.redis.client.get(
      recipientKey(record.purpose, record.channel, recipientHash),
    );
    if (previousHash) await this.redis.client.del(challengeKey(previousHash));
    await this.saveChallenge(challengeHash, record, ttl);
    await this.redis.client.set(
      recipientKey(record.purpose, record.channel, recipientHash),
      challengeHash,
      'EX',
      ttl,
    );
    await this.redis.client.set(
      resendKey(recipientHash),
      challengeHash,
      'EX',
      this.config.values.OTP_RESEND_COOLDOWN_SECONDS,
    );

    await this.deliver(record, code, context);
    await this.auditEvent('auth.otp.requested', context);
    return this.challengeResponse(challengeId, record);
  }

  async resend(challengeId: string, ip?: string, requestId?: string): Promise<OtpChallengeResponse> {
    const challengeHash = tokenHash(challengeId);
    const loaded = await this.loadChallenge(challengeHash);
    if (!loaded) {
      const context = this.anonymousContext(requestId);
      await this.auditEvent('auth.otp.failed', context, 'Challenge not found');
      throw new BadRequestException({ code: 'OTP_INVALID', message: 'Verification code is invalid or expired' });
    }
    const { record } = loaded;
    const context = this.contextFromRecord(record, requestId);
    if (record.consumedAt) {
      await this.auditEvent('auth.otp.failed', context, 'Challenge already used');
      throw new BadRequestException({ code: 'OTP_ALREADY_USED', message: 'Verification code was already used' });
    }
    if (this.isExpired(record)) {
      await this.cleanup(challengeHash, record);
      await this.auditEvent('auth.otp.failed', context, 'Challenge expired');
      throw new BadRequestException({ code: 'OTP_EXPIRED', message: 'Verification code has expired' });
    }

    await this.assertCooldown(record.recipientHash, context);
    await this.assertSendAllowed(record.recipientHash, ip, context);

    const code = this.newCode();
    const ttl = this.config.values.OTP_TTL_SECONDS;
    const now = new Date();
    // Attempts are not reset by resends: a caller cannot refresh a brute-force budget.
    record.codeHash = this.hashCode(code);
    record.lastSentAt = now.toISOString();
    record.expiresAt = new Date(now.getTime() + ttl * 1000).toISOString();
    await this.saveChallenge(challengeHash, record, ttl);
    await this.redis.client.set(
      resendKey(record.recipientHash),
      challengeHash,
      'EX',
      this.config.values.OTP_RESEND_COOLDOWN_SECONDS,
    );

    await this.deliver(record, code, context);
    await this.auditEvent('auth.otp.resent', context);
    return this.challengeResponse(challengeId, record);
  }

  async verify(
    challengeId: string,
    code: string,
    ip?: string,
    requestId?: string,
  ): Promise<OtpVerificationResult> {
    const challengeHash = tokenHash(challengeId);
    const loaded = await this.loadChallenge(challengeHash);
    if (!loaded) {
      await this.auditEvent('auth.otp.failed', this.anonymousContext(requestId), 'Challenge not found');
      throw new BadRequestException({ code: 'OTP_INVALID', message: 'Verification code is invalid or expired' });
    }
    const { record } = loaded;
    const context = this.contextFromRecord(record, requestId);
    if (record.consumedAt) {
      await this.auditEvent('auth.otp.failed', context, 'Challenge already used');
      throw new BadRequestException({ code: 'OTP_ALREADY_USED', message: 'Verification code was already used' });
    }
    if (this.isExpired(record)) {
      await this.cleanup(challengeHash, record);
      await this.auditEvent('auth.otp.failed', context, 'Challenge expired');
      throw new BadRequestException({ code: 'OTP_EXPIRED', message: 'Verification code has expired' });
    }

    if (!safeEqual(record.codeHash, this.hashCode(code))) {
      const attempts = record.attempts + 1;
      if (attempts >= this.config.values.OTP_MAX_ATTEMPTS) {
        await this.cleanup(challengeHash, record);
        await this.auditEvent('auth.otp.failed', context, 'Too many invalid verification attempts');
        throw new BadRequestException({
          code: 'OTP_TOO_MANY_ATTEMPTS',
          message: 'Too many invalid verification attempts',
        });
      }
      record.attempts = attempts;
      await this.saveChallenge(challengeHash, record, this.remainingSeconds(record));
      await this.auditEvent('auth.otp.failed', context, 'Invalid verification code');
      throw new BadRequestException({ code: 'OTP_INVALID', message: 'Verification code is invalid or expired' });
    }

    const verifiedAt = new Date().toISOString();
    record.consumedAt = verifiedAt;
    await this.saveChallenge(challengeHash, record, CONSUMED_TTL_SECONDS);
    await this.redis.client.del(
      recipientKey(record.purpose, record.channel, record.recipientHash),
      resendKey(record.recipientHash),
      rateKey(record.recipientHash, ip ?? 'unknown'),
    );
    await this.auditEvent('auth.otp.verified', context);
    return {
      verified: true,
      purpose: record.purpose,
      channel: record.channel,
      audience: record.audience,
      contact: record.contact,
      userId: record.userId,
      memberId: record.memberId,
      organizationId: record.organizationId,
      verifiedAt,
    };
  }

  // --- Verification persistence helpers; controllers decide when to call them. ---

  async markUserEmailVerified(userId: string): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { emailVerifiedAt: new Date() },
    });
  }

  async markUserWhatsAppVerified(userId: string, phone: string): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: { whatsappNumber: normalizeWhatsappNumber(phone), whatsappVerifiedAt: new Date() },
    });
  }

  async markMemberEmailVerified(memberId: string, organizationId: string, actorUserId: string): Promise<void> {
    await withTenantTransaction(this.prisma, { organizationId, userId: actorUserId }, async (tx) => {
      await tx.member.update({ where: { id: memberId }, data: { emailVerifiedAt: new Date() } });
    });
  }

  async markMemberWhatsAppVerified(
    memberId: string,
    organizationId: string,
    actorUserId: string,
    phone: string,
  ): Promise<void> {
    await withTenantTransaction(this.prisma, { organizationId, userId: actorUserId }, async (tx) => {
      await tx.member.update({
        where: { id: memberId },
        data: { whatsappNumber: normalizeWhatsappNumber(phone), whatsappVerifiedAt: new Date() },
      });
    });
  }

  /** Google identities are linked only after a server-side code exchange. */
  async linkGoogleIdentity(userId: string, subject: string, emailVerified: boolean): Promise<void> {
    await this.prisma.user.update({
      where: { id: userId },
      data: {
        googleSubject: subject,
        ...(emailVerified ? { emailVerifiedAt: new Date() } : {}),
      },
    });
  }

  private async assertSendAllowed(
    recipientHash: string,
    ip: string | undefined,
    context: OtpAuditContext,
  ): Promise<void> {
    const key = rateKey(recipientHash, ip ?? 'unknown');
    const count = await this.redis.client.incr(key);
    if (count === 1) await this.redis.client.expire(key, SEND_WINDOW_SECONDS);
    if (count > MAX_SENDS_PER_WINDOW) {
      await this.auditEvent('auth.otp.rate_limited', context, 'Send rate limit exceeded');
      throw new HttpException(
        { code: 'RATE_LIMITED', message: 'Too many verification codes requested. Try again later.' },
        429,
      );
    }
  }

  private async assertCooldown(recipientHash: string, context: OtpAuditContext): Promise<void> {
    const recent = await this.redis.client.get(resendKey(recipientHash));
    if (recent) {
      await this.auditEvent('auth.otp.rate_limited', context, 'Resend cooldown active');
      throw new HttpException(
        { code: 'OTP_RESEND_COOLDOWN', message: 'Please wait before requesting another code' },
        429,
      );
    }
  }

  private async deliver(record: OtpChallengeRecord, code: string, context: OtpAuditContext): Promise<void> {
    // Dummy challenges intentionally deliver nothing: responses stay identical
    // without turning the API into a mail relay for unregistered addresses.
    if (record.dummy) return;
    try {
      if (record.channel === 'EMAIL') {
        await this.mail.sendEmailOtp(record.contact, code, record.purpose);
      } else {
        await this.whatsapp.sendOtp(record.contact, code);
      }
    } catch (error) {
      await this.auditEvent('auth.otp.failed', context, 'OTP delivery failed');
      throw error;
    }
  }

  private async resolveRecipient(input: OtpRequestInput, contact: string): Promise<ResolvedRecipient> {
    if (input.audience === 'USER') {
      const user =
        input.channel === 'EMAIL'
          ? await this.prisma.user.findUnique({ where: { email: contact }, select: { id: true } })
          : await this.prisma.user.findFirst({
              where: { whatsappNumber: contact },
              select: { id: true },
            });
      return {
        exists: Boolean(user),
        userId: user?.id ?? null,
        memberId: null,
        organizationId: input.organizationId ?? null,
        actorId: user?.id ?? null,
      };
    }

    const contactClause =
      input.channel === 'EMAIL' ? { email: contact } : { whatsappNumber: contact };
    const member = await withPlatformContext(this.prisma, async (tx) =>
      tx.member.findFirst({
        where: {
          ...contactClause,
          ...(input.organizationId !== undefined ? { organizationId: input.organizationId } : {}),
        },
        select: { id: true, userId: true, organizationId: true },
      }),
    );
    return {
      exists: Boolean(member),
      userId: member?.userId ?? null,
      memberId: member?.id ?? null,
      organizationId: member?.organizationId ?? input.organizationId ?? null,
      actorId: member?.userId ?? member?.id ?? null,
    };
  }

  private normalizeContact(channel: OtpChannel, contact: string): string {
    if (channel === 'WHATSAPP') return normalizeWhatsappNumber(contact);
    const email = normalizeEmail(contact);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new BadRequestException('Invalid email address');
    }
    return email;
  }

  private hashCode(code: string): string {
    return createHmac('sha256', this.otpKey).update(code, 'utf8').digest('hex');
  }

  private contactHash(contact: string): string {
    return createHmac('sha256', this.otpKey).update(contact, 'utf8').digest('hex');
  }

  private newCode(): string {
    return randomInt(0, 1_000_000).toString().padStart(6, '0');
  }

  private isExpired(record: OtpChallengeRecord): boolean {
    return Date.now() >= Date.parse(record.expiresAt);
  }

  private remainingSeconds(record: OtpChallengeRecord): number {
    return Math.max(1, Math.ceil((Date.parse(record.expiresAt) - Date.now()) / 1000));
  }

  private async loadChallenge(
    challengeHash: string,
  ): Promise<{ hash: string; record: OtpChallengeRecord } | null> {
    const raw = await this.redis.client.get(challengeKey(challengeHash));
    if (!raw) return null;
    try {
      return { hash: challengeHash, record: JSON.parse(raw) as OtpChallengeRecord };
    } catch {
      return null;
    }
  }

  private async saveChallenge(hash: string, record: OtpChallengeRecord, ttlSeconds: number): Promise<void> {
    await this.redis.client.set(challengeKey(hash), JSON.stringify(record), 'EX', Math.max(1, ttlSeconds));
  }

  private async cleanup(hash: string, record: OtpChallengeRecord): Promise<void> {
    await this.redis.client.del(
      challengeKey(hash),
      recipientKey(record.purpose, record.channel, record.recipientHash),
      resendKey(record.recipientHash),
    );
  }

  private challengeResponse(challengeId: string, record: OtpChallengeRecord): OtpChallengeResponse {
    return {
      challengeId,
      purpose: record.purpose,
      channel: record.channel,
      audience: record.audience,
      destinationMasked: record.destinationMasked,
      expiresAt: record.expiresAt,
    };
  }

  private contextFromRecord(record: OtpChallengeRecord, requestId?: string): OtpAuditContext {
    return {
      actorId: record.userId ?? record.memberId,
      ...(requestId !== undefined ? { requestId } : {}),
      purpose: record.purpose,
      channel: record.channel,
      destinationMasked: record.destinationMasked,
    };
  }

  private anonymousContext(requestId?: string): OtpAuditContext {
    return {
      actorId: null,
      ...(requestId !== undefined ? { requestId } : {}),
      purpose: 'LOGIN' as OtpPurpose,
      channel: 'EMAIL' as OtpChannel,
      destinationMasked: 'unknown',
    };
  }

  private async auditEvent(action: OtpAction, context: OtpAuditContext, detail?: string): Promise<void> {
    const entry: AuditEntry = {
      actorType: context.actorId ? 'USER' : 'SYSTEM',
      actorId: context.actorId ?? OTP_SYSTEM_ACTOR_ID,
      action,
      targetType: 'otp_challenge',
      reason: `OTP ${context.purpose} via ${context.channel} for ${context.destinationMasked}${
        detail !== undefined ? `: ${detail}` : ''
      }`.slice(0, 500),
      ...(context.requestId !== undefined ? { requestId: context.requestId } : {}),
    };
    await this.audit.write(entry);
  }
}

const maskContact = (channel: OtpChannel, contact: string): string => {
  if (channel === 'EMAIL') {
    const [local = '', domain = ''] = contact.split('@');
    return `${local.slice(0, 1)}***@${domain}`;
  }
  const digits = contact.replace(/[^0-9]/g, '');
  return `+${'*'.repeat(Math.max(0, digits.length - 4))}${digits.slice(-4)}`;
};
