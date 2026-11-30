import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { RedisService } from '../../platform/cache/redis.service';
import { AppConfigService } from '../../platform/config/config.service';

export interface QrClaims {
  organizationId: string;
  memberId: string;
  nonce: string;
  exp: number;
}

export interface IssuedQrToken {
  token: string;
  expiresAt: string;
}

const TTL_SECONDS = 60;
const PAYLOAD_PATTERN = /^[A-Za-z0-9_-]+$/;

const nonceKey = (organizationId: string, nonce: string): string =>
  `org:${organizationId}:qr:${nonce}`;

const invalidToken = (): UnauthorizedException =>
  new UnauthorizedException({ code: 'QR_TOKEN_INVALID', message: 'QR token is invalid' });

@Injectable()
export class QrService {
  private readonly key: Buffer;

  constructor(config: AppConfigService, private readonly redis: RedisService) {
    this.key = createHash('sha256').update(config.values.ENCRYPTION_MASTER_KEY).digest();
  }

  /** Signs claims without touching Redis; used by issue() and by verification tests. */
  sign(claims: QrClaims): string {
    const payload = Buffer.from(JSON.stringify(claims), 'utf8').toString('base64url');
    const signature = createHmac('sha256', this.key).update(payload, 'utf8').digest('base64url');
    return `${payload}.${signature}`;
  }

  async issue(
    organizationId: string,
    memberId: string,
    ttlSeconds: number = TTL_SECONDS,
  ): Promise<IssuedQrToken> {
    const ttl = Number.isInteger(ttlSeconds) && ttlSeconds > 0 ? ttlSeconds : TTL_SECONDS;
    const claims: QrClaims = {
      organizationId,
      memberId,
      nonce: randomUUID(),
      exp: Math.floor(Date.now() / 1000) + ttl,
    };
    const token = this.sign(claims);
    const stored = await this.redis.client.set(
      nonceKey(organizationId, claims.nonce),
      '1',
      'EX',
      ttl,
      'NX',
    );
    if (stored !== 'OK') {
      throw new ConflictException({
        code: 'QR_TOKEN_REPLAY',
        message: 'QR nonce has already been used',
      });
    }
    return { token, expiresAt: new Date(claims.exp * 1000).toISOString() };
  }

  /** Validates signature, expiry and organization; deliberately never consumes the nonce. */
  verify(token: string, organizationId: string): QrClaims {
    const claims = this.decode(token);
    if (claims.exp <= Math.floor(Date.now() / 1000)) {
      throw new UnauthorizedException({
        code: 'QR_TOKEN_EXPIRED',
        message: 'QR token has expired',
      });
    }
    if (claims.organizationId !== organizationId) throw invalidToken();
    return claims;
  }

  /** Verifies and atomically consumes the one-time nonce. */
  async consume(token: string, organizationId: string): Promise<QrClaims> {
    const claims = this.verify(token, organizationId);
    const removed = await this.redis.client.del(nonceKey(claims.organizationId, claims.nonce));
    if (removed !== 1) {
      throw new ConflictException({
        code: 'QR_TOKEN_REPLAY',
        message: 'QR token has already been used',
      });
    }
    return claims;
  }

  private decode(token: string): QrClaims {
    if (typeof token !== 'string') throw invalidToken();
    const parts = token.split('.');
    if (parts.length !== 2) throw invalidToken();
    const [payloadPart, signaturePart] = parts as [string, string];
    if (!PAYLOAD_PATTERN.test(payloadPart) || !PAYLOAD_PATTERN.test(signaturePart)) {
      throw invalidToken();
    }

    const expected = createHmac('sha256', this.key).update(payloadPart, 'utf8').digest();
    const actual = Buffer.from(signaturePart, 'base64url');
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) throw invalidToken();

    let parsed: unknown;
    try {
      parsed = JSON.parse(Buffer.from(payloadPart, 'base64url').toString('utf8'));
    } catch {
      throw invalidToken();
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw invalidToken();
    const claims = parsed as Record<string, unknown>;
    if (
      typeof claims.organizationId !== 'string' ||
      typeof claims.memberId !== 'string' ||
      typeof claims.nonce !== 'string' ||
      typeof claims.exp !== 'number' ||
      !Number.isInteger(claims.exp)
    ) {
      throw invalidToken();
    }
    return {
      organizationId: claims.organizationId,
      memberId: claims.memberId,
      nonce: claims.nonce,
      exp: claims.exp,
    };
  }
}
