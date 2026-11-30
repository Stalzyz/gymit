import { Injectable } from '@nestjs/common';
import { cacheKey } from '@gym-saas/types';
import { RedisService } from '../../platform/cache/redis.service';

interface BucketConfig {
  capacity: number;
  refillMs: number;
}

/** Configured capacities exposed for deterministic limiter gate tests. */
export const RATE_LIMIT_BUCKETS: Readonly<Record<string, Readonly<BucketConfig>>> = {
  messaging: { capacity: 20, refillMs: 60_000 },
  webhook: { capacity: 10, refillMs: 60_000 },
  default: { capacity: 60, refillMs: 60_000 },
};

// Atomic per-org token bucket. BullMQ OSS has no per-group limiter, so the
// Redis key is always `org:{organizationId}:rate:{action}`.
const TAKE_TOKEN = `
local key = KEYS[1]
local capacity = tonumber(ARGV[1])
local refill_ms = tonumber(ARGV[2])
local now = tonumber(ARGV[3])
local state = redis.call('HMGET', key, 'tokens', 'updatedAt')
local tokens = tonumber(state[1])
local updated = tonumber(state[2])
if tokens == nil then tokens = capacity end
if updated == nil then updated = now end
tokens = math.min(capacity, tokens + math.floor((now - updated) / refill_ms))
local allowed = 0
if tokens > 0 then
  tokens = tokens - 1
  allowed = 1
end
redis.call('HSET', key, 'tokens', tokens, 'updatedAt', now)
redis.call('PEXPIRE', key, refill_ms * 2)
return allowed
`;

@Injectable()
export class AutomationRateLimitService {
  constructor(private readonly redis: RedisService) {}

  async take(organizationId: string, action: 'messaging' | 'webhook' | 'default'): Promise<boolean> {
    const config = RATE_LIMIT_BUCKETS[action] ?? RATE_LIMIT_BUCKETS.default!;
    const allowed = await this.redis.client.eval(
      TAKE_TOKEN,
      1,
      cacheKey(organizationId, 'rate', action),
      String(config.capacity),
      String(config.refillMs),
      String(Date.now()),
    );
    return Number(allowed) === 1;
  }
}
