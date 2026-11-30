import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import request, { type Response } from 'supertest';
import { expect } from 'vitest';
import { AppModule } from '../app.module';
import { configureApp } from '../app.setup';
import { RedisService } from '../platform/cache/redis.service';
import { MailService } from '../platform/mail/mail.service';

export interface CapturedMail {
  kind: 'invitation' | 'member-invitation' | 'reset' | 'otp';
  to: string;
  url: string;
  /** Six-digit code, captured only from the in-memory OTP mail stub. */
  code?: string;
}

export interface TestHarness {
  app: INestApplication;
  /** Schema owner connection for assertions only; never used by route handlers. */
  owner: PrismaClient;
  /** RLS-enforced connection for raw isolation assertions. */
  appRole: PrismaClient;
  /** Direct Redis access for deterministic OTP throttle setup in tests. */
  redis?: RedisService;
  mail: CapturedMail[];
  origin: string;
  close(): Promise<void>;
}

/**
 * Single stub shape for every integration harness. Keep it in sync with
 * MailService so registration and OTP delivery cannot 500 inside tests.
 */
export function createMailStub(mail: CapturedMail[]) {
  return {
    sendInvitation: async (to: string, _organizationName: string, inviteUrl: string) => {
      mail.push({ kind: 'invitation', to, url: inviteUrl });
    },
    sendMemberInvitation: async (to: string, _organizationName: string, inviteUrl: string) => {
      mail.push({ kind: 'member-invitation', to, url: inviteUrl });
    },
    sendPasswordReset: async (to: string, resetUrl: string) => {
      mail.push({ kind: 'reset', to, url: resetUrl });
    },
    sendEmailOtp: async (to: string, code: string, _purpose?: string) => {
      mail.push({ kind: 'otp', to, url: '', code });
    },
  };
}

/**
 * Boots the real module with the production middleware chain. Only outbound
 * email is replaced: database, Redis, sessions, guards and permissions are real.
 */
export async function createTestHarness(): Promise<TestHarness> {
  const mail: CapturedMail[] = [];
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailService)
    .useValue(createMailStub(mail))
    .compile();

  const app = moduleRef.createNestApplication({ rawBody: true });
  const config = configureApp(app);
  await app.init();

  const owner = new PrismaClient({
    datasources: { db: { url: config.values.DATABASE_URL } },
  });
  const appRole = new PrismaClient({
    datasources: { db: { url: config.values.APP_DATABASE_URL } },
  });

  return {
    app,
    owner,
    appRole,
    redis: app.get(RedisService),
    mail,
    origin: new URL(config.values.WEB_BASE_URL).origin,
    async close() {
      await app.close();
      await owner.$disconnect();
      await appRole.$disconnect();
    },
  };
}

export const cookieValue = (response: Response, name: string): string | undefined => {
  const raw = response.headers['set-cookie'];
  const headers = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  for (const header of headers) {
    const pair = header.split(';')[0];
    if (pair?.startsWith(`${name}=`)) return pair.slice(name.length + 1);
  }
  return undefined;
};

export const cookiePair = (response: Response, name: string): string | undefined => {
  const value = cookieValue(response, name);
  return value ? `${name}=${value}` : undefined;
};

/** All successful API responses use the standard `{ data, meta }` envelope. */
export const bodyData = <T>(response: Response): T =>
  (response.body as { data: T }).data;

export const TEST_PASSWORD = 'StrongPassword!123';

export interface RegisteredOwner {
  email: string;
  organizationId: string;
  response: Response;
}

/** Registers a brand-new tenant with a real owner; no fixtures or demo records. */
export async function registerOwner(
  harness: TestHarness,
  label: string,
): Promise<RegisteredOwner> {
  const suffix = randomUUID().slice(0, 8);
  const email = `${label}-${suffix}@example.invalid`;
  const response = await request(harness.app.getHttpServer())
    .post('/api/v1/auth/register')
    .set('Origin', harness.origin)
    .send({
      name: `${label} ${suffix}`,
      email,
      password: TEST_PASSWORD,
      organizationName: `${label} Gym ${suffix}`,
    });
  expect(response.status).toBe(201);
  const organizations = bodyData<{ organizations: Array<{ organizationId: string }> }>(response)
    .organizations;

  // Registration no longer issues a session: verification is the first factor.
  // Existing isolation tests need a verified, cookie-bearing owner session.
  await harness.owner.user.update({
    where: { email },
    data: { emailVerifiedAt: new Date() },
  });
  const login = await request(harness.app.getHttpServer())
    .post('/api/v1/auth/login')
    .set('Origin', harness.origin)
    .send({ email, password: TEST_PASSWORD });
  expect(login.status).toBe(200);
  return { email, organizationId: organizations[0]!.organizationId, response: login };
}
