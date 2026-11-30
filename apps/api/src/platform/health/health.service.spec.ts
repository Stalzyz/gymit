import { describe, expect, it, vi } from 'vitest';
import { HealthService } from './health.service';

const makeService = (databaseWorks: boolean, redisWorks: boolean) => {
  const prisma = { $queryRaw: vi.fn().mockImplementation(() => databaseWorks ? Promise.resolve([{ '?column?': 1 }]) : Promise.reject(new Error('db down'))) };
  const redis = { ping: vi.fn().mockImplementation(() => redisWorks ? Promise.resolve('PONG') : Promise.reject(new Error('redis down'))) };
  return new HealthService(prisma as never, redis as never);
};

describe('HealthService', () => {
  it('reports ok when both dependencies respond', async () => {
    const report = await makeService(true, true).check();
    expect(report.status).toBe('ok');
    expect(report.checks.database.ok).toBe(true);
    expect(report.checks.redis.ok).toBe(true);
  });

  it('reports degraded when redis is down', async () => {
    const report = await makeService(true, false).check();
    expect(report.status).toBe('degraded');
    expect(report.checks.redis.ok).toBe(false);
  });

  it('does not throw when the database is down', async () => {
    const report = await makeService(false, true).check();
    expect(report.status).toBe('degraded');
    expect(report.checks.database.ok).toBe(false);
  });
});
