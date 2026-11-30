import { Injectable } from '@nestjs/common';
import { PrismaService } from '../database/prisma.service';
import { RedisService } from '../cache/redis.service';

export interface HealthReport {
  status: 'ok' | 'degraded';
  version: string;
  uptimeSeconds: number;
  checks: {
    database: { ok: boolean; latencyMs: number };
    redis: { ok: boolean; latencyMs: number };
  };
}

@Injectable()
export class HealthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
  ) {}

  async check(): Promise<HealthReport> {
    const database = await this.timed(async () => {
      await this.prisma.$queryRaw`SELECT 1`;
      return true;
    });
    const redis = await this.timed(async () => (await this.redis.ping()) === 'PONG');

    return {
      status: database.ok && redis.ok ? 'ok' : 'degraded',
      version: process.env.npm_package_version ?? '0.0.0',
      uptimeSeconds: Math.floor(process.uptime()),
      checks: { database, redis },
    };
  }

  private async timed(fn: () => Promise<boolean>): Promise<{ ok: boolean; latencyMs: number }> {
    const startedAt = Date.now();
    try {
      return { ok: await fn(), latencyMs: Date.now() - startedAt };
    } catch {
      return { ok: false, latencyMs: Date.now() - startedAt };
    }
  }
}
