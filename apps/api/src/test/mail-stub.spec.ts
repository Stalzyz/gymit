import { describe, expect, it } from 'vitest';
import { MailService } from '../platform/mail/mail.service';
import { createMailStub } from './test-app';

/**
 * Regression guard for an audit finding: the shared integration mail stub had
 * drifted from MailService, causing registration/OTP requests to fail with 500.
 */
describe('integration mail stub', () => {
  it('implements every outbound MailService method', () => {
    const stub = createMailStub([]) as Record<string, unknown>;
    const methods = Object.getOwnPropertyNames(MailService.prototype).filter(
      (name) => name !== 'constructor',
    );

    expect(methods.length).toBeGreaterThan(0);
    for (const method of methods) {
      expect(typeof stub[method], `missing stub for MailService.${method}`).toBe('function');
    }
  });
});
