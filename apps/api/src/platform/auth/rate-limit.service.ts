import { Injectable } from '@nestjs/common';
import { RedisService } from '../cache/redis.service';

/** Minimal fixed-window limiter for auth events; provider-wide limits arrive later. */
@Injectable()
export class RateLimitService {
  constructor(private readonly redis: RedisService) {}

  async hit(key: string, windowSeconds: number): Promise<number> {
    const client = this.redis.client;
    const count = await client.incr(key);
    if (count === 1) await client.expire(key, windowSeconds);
    return count;
  }

  async clear(key: string): Promise<void> {
    await this.redis.client.del(key);
  }
}
