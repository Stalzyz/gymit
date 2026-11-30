import { describe, expect, it } from 'vitest';
import { loadConfig } from './index';

const validEnv = {
  DATABASE_URL: 'postgresql://gym:secret@localhost:5432/gym_saas',
  APP_DATABASE_URL: 'postgresql://gym_app:secret@localhost:5432/gym_saas',
  PLATFORM_DATABASE_URL: 'postgresql://gym_platform:secret@localhost:5432/gym_saas',
  REDIS_URL: 'redis://localhost:6379',
  API_BASE_URL: 'http://localhost:3001',
  WEB_BASE_URL: 'http://localhost:3000',
  SESSION_SECRET: 'a-long-enough-session-secret',
  ENCRYPTION_MASTER_KEY: 'a-long-enough-encryption-key',
};

describe('loadConfig', () => {
  it('applies development defaults', () => {
    const config = loadConfig(validEnv);
    expect(config.NODE_ENV).toBe('development');
    expect(config.LOG_LEVEL).toBe('info');
    expect(config.APP_COOKIE_DOMAIN).toBe('localhost');
  });

  it('rejects missing required values with a readable error', () => {
    expect(() => loadConfig({ ...validEnv, REDIS_URL: undefined })).toThrow(/REDIS_URL/);
  });

  it('rejects short secrets', () => {
    expect(() => loadConfig({ ...validEnv, SESSION_SECRET: 'short' })).toThrow(/SESSION_SECRET/);
  });
});
