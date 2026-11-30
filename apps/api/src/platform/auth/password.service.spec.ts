import { describe, expect, it, vi } from 'vitest';
import { Logger } from '@nestjs/common';
import { PasswordService } from './password.service';

const SECRET = 'AuthPassphrase-DoNotLog-!123';
const WRONG_SECRET = 'WrongPassphrase-DoNotLog-!456';

describe('PasswordService', () => {
  it('hashes with Argon2id and the security-policy parameters', async () => {
    const hash = await new PasswordService().hash(SECRET);

    // RFC 9106 encoding: $argon2id$v=19$m=65536,t=3,p=1$<salt>$<digest>.
    expect(hash).toMatch(/^\$argon2id\$v=19\$m=65536,t=3,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/);
    expect(hash).not.toContain(SECRET);
  });

  it('verifies the matching passphrase and rejects a different one', async () => {
    const service = new PasswordService();
    const hash = await service.hash(SECRET);

    expect(await service.verify(hash, SECRET)).toBe(true);
    expect(await service.verify(hash, WRONG_SECRET)).toBe(false);
    expect(await service.verify('not-an-argon2-hash', SECRET)).toBe(false);
  });

  it('never writes the passphrase or its hash to application logs', async () => {
    const consoleSpies = ['log', 'info', 'warn', 'error', 'debug'].map((method) =>
      vi.spyOn(console, method as 'log').mockImplementation(() => undefined),
    );
    const loggerSpies = ['log', 'warn', 'error', 'debug', 'verbose'].map((method) =>
      vi.spyOn(Logger.prototype, method as 'log').mockImplementation(() => undefined),
    );
    const service = new PasswordService();

    try {
      const hash = await service.hash(SECRET);
      expect(await service.verify(hash, SECRET)).toBe(true);
      expect(await service.verify(hash, WRONG_SECRET)).toBe(false);

      const logCalls = [...consoleSpies, ...loggerSpies].flatMap((spy) => spy.mock.calls);
      // No secret-shaped value is passed to any log sink, in either direction.
      for (const args of logCalls) {
        const serialized = JSON.stringify(args);
        expect(serialized).not.toContain(SECRET);
        expect(serialized).not.toContain(WRONG_SECRET);
        expect(serialized).not.toContain(hash);
      }
    } finally {
      for (const spy of [...consoleSpies, ...loggerSpies]) spy.mockRestore();
    }
  });
});
