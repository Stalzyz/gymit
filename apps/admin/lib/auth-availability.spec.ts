import { afterEach, describe, expect, it } from 'vitest';
import { passwordLoginEnabled } from './auth-availability';

describe('passwordLoginEnabled', () => {
  const original = process.env.AUTH_PASSWORD_LOGIN_ENABLED;

  afterEach(() => {
    if (original === undefined) delete process.env.AUTH_PASSWORD_LOGIN_ENABLED;
    else process.env.AUTH_PASSWORD_LOGIN_ENABLED = original;
  });

  it('fails closed by default and for non-true values', () => {
    delete process.env.AUTH_PASSWORD_LOGIN_ENABLED;
    expect(passwordLoginEnabled()).toBe(false);

    process.env.AUTH_PASSWORD_LOGIN_ENABLED = 'false';
    expect(passwordLoginEnabled()).toBe(false);

    process.env.AUTH_PASSWORD_LOGIN_ENABLED = 'yes';
    expect(passwordLoginEnabled()).toBe(false);
  });

  it('enables only when explicitly set to true or 1', () => {
    process.env.AUTH_PASSWORD_LOGIN_ENABLED = 'true';
    expect(passwordLoginEnabled()).toBe(true);

    process.env.AUTH_PASSWORD_LOGIN_ENABLED = '1';
    expect(passwordLoginEnabled()).toBe(true);
  });
});
