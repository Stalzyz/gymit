import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createTestHarness,
  registerOwner,
  TEST_PASSWORD,
  type TestHarness,
} from '../../test/test-app';
import {
  AutomationRateLimitService,
  RATE_LIMIT_BUCKETS,
} from '../../modules/automation/automation-rate-limit.service';
import { cacheKey } from '@gym-saas/types';
import { RedisService } from '../cache/redis.service';
import { normalizeEmail, tokenHash } from './auth.tokens';
import { MAX_LOGIN_ATTEMPTS } from './auth.service';

/**
 * Deterministic 429/RATE_LIMITED gate plus per-org automation throttling.
 * Uses the real Redis-backed limiters through the production HTTP chain.
 */
describe('rate-limit gates (429 RATE_LIMITED, threshold and reset)', () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  it('blocks login with 429 RATE_LIMITED after the configured threshold and resets after clear', async () => {
    const owner = await registerOwner(harness, 'rate-login');
    const email = normalizeEmail(owner.email);
    const http = () =>
      request(harness.app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('Origin', harness.origin);

    for (let attempt = 0; attempt < MAX_LOGIN_ATTEMPTS; attempt += 1) {
      const response = await http().send({ email, password: `${TEST_PASSWORD}-wrong` });
      expect(response.status).toBe(401);
      expect((response.body as { error: { code: string } }).error.code).toBe('UNAUTHENTICATED');
    }

    const blocked = await http().send({ email, password: TEST_PASSWORD });
    expect(blocked.status).toBe(429);
    expect((blocked.body as { error: { code: string } }).error.code).toBe('RATE_LIMITED');

    // Clear only this throwaway account's key to prove the window can reset.
    const hash = tokenHash(email);
    const redis = harness.app.get(RedisService);
    const keys = (await redis.client.keys('auth:login:*')).filter((key) => key.includes(hash));
    expect(keys).toHaveLength(1);
    for (const key of keys) await redis.client.del(key);

    const afterReset = await http().send({ email, password: TEST_PASSWORD });
    expect(afterReset.status).toBe(200);
    expect(await redis.client.exists(keys[0]!)).toBe(0); // successful login clears the bucket
  });

  it('blocks per-org automation actions at capacity and refills after the window', async () => {
    const redis = harness.app.get(RedisService);
    const limiter = harness.app.get(AutomationRateLimitService);
    const organizationId = randomUUID();
    const action = 'webhook' as const;
    const config = RATE_LIMIT_BUCKETS[action]!;
    const key = cacheKey(organizationId, 'rate', action);

    try {
      for (let i = 0; i < config.capacity; i += 1) {
        expect(await limiter.take(organizationId, action)).toBe(true);
      }
      expect(await limiter.take(organizationId, action)).toBe(false);

      // Move the bucket clock back by two refill windows; the next take succeeds.
      await redis.client.hset(key, 'updatedAt', String(Date.now() - config.refillMs * 2));
      expect(await limiter.take(organizationId, action)).toBe(true);
    } finally {
      await redis.client.del(key);
    }
  });
});
