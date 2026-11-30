import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { RedisService } from '../../platform/cache/redis.service';
import type { AppConfigService } from '../../platform/config/config.service';
import { QrService } from './qr.service';

const config = {
  values: { ENCRYPTION_MASTER_KEY: 'unit-test-encryption-master-key' },
} as unknown as AppConfigService;

interface FakeRedis {
  service: RedisService;
  delCalls: () => number;
  hasNonce: () => boolean;
}

const fakeRedis = (): FakeRedis => {
  let stored: string | null = null;
  let deletions = 0;
  return {
    service: {
      client: {
        set: async () => {
          stored = '1';
          return 'OK';
        },
        del: async () => {
          deletions += 1;
          const removed = stored === '1' ? 1 : 0;
          stored = null;
          return removed;
        },
      },
    } as unknown as RedisService,
    delCalls: () => deletions,
    hasNonce: () => stored === '1',
  };
};

const expectCode = (action: () => unknown, code: string): void => {
  try {
    action();
  } catch (error) {
    const response = (error as { getResponse?: () => unknown }).getResponse?.();
    expect(
      response !== null && typeof response === 'object' && 'code' in response
        ? (response as { code: string }).code
        : undefined,
    ).toBe(code);
    return;
  }
  throw new Error(`Expected error code ${code}`);
};

describe('QrService', () => {
  const organizationId = randomUUID();
  const memberId = randomUUID();

  it('rejects an expired signature with QR_TOKEN_EXPIRED', () => {
    const service = new QrService(config, fakeRedis().service);
    const token = service.sign({
      organizationId,
      memberId,
      nonce: randomUUID(),
      exp: Math.floor(Date.now() / 1000) - 1,
    });
    expectCode(() => service.verify(token, organizationId), 'QR_TOKEN_EXPIRED');
  });

  it('rejects a bad signature with QR_TOKEN_INVALID', () => {
    const service = new QrService(config, fakeRedis().service);
    const token = service.sign({
      organizationId,
      memberId,
      nonce: randomUUID(),
      exp: Math.floor(Date.now() / 1000) + 60,
    });
    const [payload, signature] = token.split('.') as [string, string];
    const last = signature.at(-1) ?? 'A';
    const tampered = `${payload}.${signature.slice(0, -1)}${last === 'A' ? 'B' : 'A'}`;
    expectCode(() => service.verify(tampered, organizationId), 'QR_TOKEN_INVALID');
  });

  it('rejects a token signed for another organization', () => {
    const service = new QrService(config, fakeRedis().service);
    const token = service.sign({
      organizationId: randomUUID(),
      memberId,
      nonce: randomUUID(),
      exp: Math.floor(Date.now() / 1000) + 60,
    });
    expectCode(() => service.verify(token, organizationId), 'QR_TOKEN_INVALID');
  });

  it('honours the caller TTL so member QR tokens are short lived', async () => {
    const service = new QrService(config, fakeRedis().service);
    const issued = await service.issue(organizationId, memberId, 1);
    const claims = service.verify(issued.token, organizationId);
    expect(claims.exp).toBeGreaterThan(Math.floor(Date.now() / 1000));
    expect(claims.exp).toBeLessThanOrEqual(Math.floor(Date.now() / 1000) + 1);
  });

  it('verify does not consume the nonce but check-in consumes it once', async () => {
    const redis = fakeRedis();
    const service = new QrService(config, redis.service);
    const issued = await service.issue(organizationId, memberId);
    expect(redis.hasNonce()).toBe(true);

    const claims = service.verify(issued.token, organizationId);
    expect(claims.memberId).toBe(memberId);
    expect(redis.delCalls()).toBe(0);

    await expect(service.consume(issued.token, organizationId)).resolves.toMatchObject({
      memberId,
      organizationId,
    });
    expect(redis.delCalls()).toBe(1);

    await expect(service.consume(issued.token, organizationId)).rejects.toMatchObject({
      response: { code: 'QR_TOKEN_REPLAY' },
      status: 409,
    });
  });
});
