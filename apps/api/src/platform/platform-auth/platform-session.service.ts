import { Injectable } from '@nestjs/common';
import { RedisService } from '../cache/redis.service';
import { randomToken, tokenHash } from '../auth/auth.tokens';

const PLATFORM_TTL_SECONDS = 12 * 60 * 60;
const key = (hash: string): string => `platform:sess:${hash}`;

interface PlatformSession {
  platformUserId: string;
  expiresAt: number;
}

@Injectable()
export class PlatformSessionService {
  constructor(private readonly redis: RedisService) {}

  async issue(platformUserId: string): Promise<string> {
    const token = randomToken();
    const payload: PlatformSession = {
      platformUserId,
      expiresAt: Date.now() + PLATFORM_TTL_SECONDS * 1000,
    };
    await this.redis.client.set(
      key(tokenHash(token)),
      JSON.stringify(payload),
      'EX',
      PLATFORM_TTL_SECONDS,
    );
    return token;
  }

  async authenticate(token: string): Promise<string | null> {
    const value = await this.redis.client.get(key(tokenHash(token)));
    if (!value) return null;
    try {
      const payload = JSON.parse(value) as PlatformSession;
      return payload.expiresAt > Date.now() ? payload.platformUserId : null;
    } catch {
      return null;
    }
  }

  async revoke(token: string): Promise<void> {
    await this.redis.client.del(key(tokenHash(token)));
  }
}
