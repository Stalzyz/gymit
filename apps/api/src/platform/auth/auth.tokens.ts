import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** Opaque, high-entropy tokens. Nothing client-supplied is ever used as a key. */
export const randomToken = (bytes = 32): string => randomBytes(bytes).toString('base64url');

export const tokenHash = (token: string): string =>
  createHash('sha256').update(token, 'utf8').digest('hex');

export const safeEqual = (left: string, right: string): boolean => {
  const a = Buffer.from(left, 'utf8');
  const b = Buffer.from(right, 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
};

export const normalizeEmail = (email: string): string => email.trim().toLowerCase();

export const slugify = (value: string): string =>
  value
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'gym';
