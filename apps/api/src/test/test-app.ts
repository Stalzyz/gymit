import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { PrismaClient } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import request, { type Response } from 'supertest';
import { expect } from 'vitest';
import { AppModule } from '../app.module';
import { configureApp } from '../app.setup';
import { MailService } from '../platform/mail/mail.service';

export interface CapturedMail {
  kind: 'invitation' | 'member-invitation' | 'reset';
  to: string;
  url: string;
}

export interface TestHarness {
  app: INestApplication;
  /** Schema owner connection for assertions only; never used by route handlers. */
  owner: PrismaClient;
  /** RLS-enforced connection for raw isolation assertions. */
  appRole: PrismaClient;
  mail: CapturedMail[];
  origin: string;
  close(): Promise<void>;
}

/**
 * Boots the real module with the production middleware chain. Only outbound
 * email is replaced: database, Redis, sessions, guards and permissions are real.
 */
export async function createTestHarness(): Promise<TestHarness> {
  const mail: CapturedMail[] = [];
  const mailStub = {
    sendInvitation: async (to: string, _organizationName: string, inviteUrl: string) => {
      mail.push({ kind: 'invitation', to, url: inviteUrl });
    },
    sendMemberInvitation: async (to: string, _organizationName: string, inviteUrl: string) => {
      mail.push({ kind: 'member-invitation', to, url: inviteUrl });
    },
    sendPasswordReset: async (to: string, resetUrl: string) => {
      mail.push({ kind: 'reset', to, url: resetUrl });
    },
  };

  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(MailService)
    .useValue(mailStub)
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
  return { email, organizationId: organizations[0]!.organizationId, response };
}
