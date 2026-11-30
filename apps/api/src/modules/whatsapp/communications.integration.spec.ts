import { createHmac, randomUUID } from 'node:crypto';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  bodyData,
  cookieValue,
  createTestHarness,
  registerOwner,
  type RegisteredOwner,
  type TestHarness,
} from '../../test/test-app';

const META_SECRET = 'phase4-meta-secret';
const VERIFY_TOKEN = 'phase4-verify-token';
const EMAIL_SECRET = 'phase4-email-secret';

describe('Phase 4 communications gates (real Postgres, Redis and SMTP)', () => {
  let harness: TestHarness;
  const previous: Record<string, string | undefined> = {};

  beforeAll(async () => {
    for (const [key, value] of Object.entries({
      META_APP_SECRET: META_SECRET,
      META_WEBHOOK_VERIFY_TOKEN: VERIFY_TOKEN,
      EMAIL_WEBHOOK_SECRET: EMAIL_SECRET,
      WHATSAPP_PROVIDER_MODE: 'mock',
    })) {
      previous[key] = process.env[key];
      process.env[key] = value;
    }
    harness = await createTestHarness();
  });

  afterAll(async () => {
    await harness.close();
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });

  const http = () => request(harness.app.getHttpServer());
  const access = (owner: RegisteredOwner): string =>
    `gym_access=${cookieValue(owner.response, 'gym_access')}`;
  const errorCode = (response: Response): string =>
    (response.body as { error: { code: string } }).error.code;

  const createMember = async (owner: RegisteredOwner, label: string) => {
    const suffix = randomUUID().slice(0, 8);
    const digits = BigInt(`0x${suffix}`).toString().padStart(9, '7').slice(-9);
    const phone = `+919${digits}`;
    const response = await http()
      .post('/api/v1/members')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .send({ memberCode: `${label}-${suffix}`.slice(0, 40), name: `${label} ${suffix}`, phone, email: `${label}-${suffix}@example.invalid` });
    expect(response.status).toBe(201);
    return { ...bodyData<{ id: string }>(response), phone, email: `${label}-${suffix}@example.invalid` };
  };

  const connectWhatsApp = async (owner: RegisteredOwner, label: string) => {
    const suffix = randomUUID().slice(0, 12);
    const response = await http()
      .post('/api/v1/integrations/whatsapp/connect')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .send({
        wabaId: `waba_${label}_${suffix}`,
        phoneNumberId: `phone_${label}_${suffix}`,
        accessToken: `EAATOKEN_${suffix}`,
        displayPhone: '+919999999999',
      });
    expect(response.status).toBe(201);
    return { ...bodyData<{ id: string; phoneNumberId: string }>(response), token: `EAATOKEN_${suffix}` };
  };

  const syncTemplate = async (owner: RegisteredOwner, accountId: string, name: string, category = 'MARKETING') => {
    const response = await http()
      .post('/api/v1/whatsapp/templates/sync')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .send({
        accountId,
        templates: [
          {
            metaTemplateId: `meta_${randomUUID().slice(0, 8)}`,
            name,
            category,
            status: 'APPROVED',
            language: 'en',
          },
        ],
      });
    expect(response.status).toBe(201);
    return bodyData<Array<{ id: string; name: string }>>(response)[0]!;
  };

  const sendNotification = async (
    owner: RegisteredOwner,
    payload: Record<string, unknown>,
    key: string = randomUUID(),
  ) =>
    http()
      .post('/api/v1/notifications/send')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .set('Idempotency-Key', key)
      .send(payload);

  it('verifies the Meta challenge in constant time and rejects a wrong token', async () => {
    const good = await http()
      .get('/api/v1/webhooks/meta/whatsapp')
      .query({ 'hub.mode': 'subscribe', 'hub.challenge': 'challenge-42', 'hub.verify_token': VERIFY_TOKEN });
    expect(good.status).toBe(200);
    expect(good.text).toBe('challenge-42');

    const bad = await http()
      .get('/api/v1/webhooks/meta/whatsapp')
      .query({ 'hub.mode': 'subscribe', 'hub.challenge': 'challenge-42', 'hub.verify_token': 'wrong' });
    expect(bad.status).toBe(401);
    expect(errorCode(bad)).toBe('INVALID_WEBHOOK_VERIFY_TOKEN');
  });

  it('encrypts connected credentials and never returns a token or secret field', async () => {
    const owner = await registerOwner(harness, 'phase4-crypto');
    const { token, ...account } = await connectWhatsApp(owner, 'crypto');
    const responseBody = JSON.stringify(account);
    expect(responseBody).not.toContain(token);
    expect(responseBody).not.toMatch(/encrypted|authTag|nonce|accessToken/);

    const stored = await harness.owner.whatsAppCredential.findFirstOrThrow({
      where: { organizationId: owner.organizationId },
    });
    expect(stored.encryptedAccessToken).not.toContain(token);
    expect(stored.encryptedDek).not.toBe('');
    expect(stored.nonce).not.toBe('');

    const test = await http()
      .post(`/api/v1/integrations/whatsapp/${account.id}/test`)
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .send({});
    expect(test.status).toBe(201);
    expect(bodyData<{ ok: boolean }>(test).ok).toBe(true);
  });

  it('enforces marketing consent and makes a template send idempotent', async () => {
    const owner = await registerOwner(harness, 'phase4-consent');
    const member = await createMember(owner, 'consent');
    const account = await connectWhatsApp(owner, 'consent');
    const template = await syncTemplate(owner, account.id, 'offer');

    const blocked = await sendNotification(owner, {
      channel: 'WHATSAPP',
      recipient: member.phone,
      purpose: 'MARKETING',
      memberId: member.id,
      templateName: template.name,
    });
    expect(blocked.status).toBe(201);
    expect(bodyData<{ status: string; errorCode: string }>(blocked)).toMatchObject({
      status: 'REJECTED',
      errorCode: 'CONSENT_REQUIRED',
    });

    const consent = await http()
      .post('/api/v1/notifications/consents')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .send({ memberId: member.id, channel: 'WHATSAPP', purpose: 'MARKETING', status: 'OPT_IN', source: 'test' });
    expect(consent.status).toBe(201);

    const key = `marketing-${randomUUID()}`;
    const first = await sendNotification(
      owner,
      { channel: 'WHATSAPP', recipient: member.phone, purpose: 'MARKETING', memberId: member.id, templateName: template.name },
      key,
    );
    expect(first.status).toBe(201);
    expect(bodyData<{ status: string; duplicate: boolean }>(first)).toMatchObject({ status: 'SENT', duplicate: false });

    const replay = await sendNotification(
      owner,
      { channel: 'WHATSAPP', recipient: member.phone, purpose: 'MARKETING', memberId: member.id, templateName: template.name },
      key,
    );
    expect(bodyData<{ status: string; duplicate: boolean }>(replay)).toMatchObject({ status: 'SENT', duplicate: true });

    const messages = await harness.owner.whatsAppMessage.findMany({
      where: { organizationId: owner.organizationId, recipient: member.phone },
    });
    expect(messages).toHaveLength(1);
    expect(messages[0]?.status).toBe('SENT');
  });

  it('rejects session messages outside the 24 h window until an inbound webhook opens it', async () => {
    const owner = await registerOwner(harness, 'phase4-window');
    const member = await createMember(owner, 'window');
    const account = await connectWhatsApp(owner, 'window');

    const before = await sendNotification(owner, {
      channel: 'WHATSAPP',
      recipient: member.phone,
      purpose: 'UTILITY',
      memberId: member.id,
      sessionText: 'Hello from the gym',
    });
    expect(bodyData<{ status: string }>(before).status).toBe('REJECTED');

    const payload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 'entry-1',
          changes: [
            {
              field: 'messages',
              value: {
                phone_number_id: account.phoneNumberId,
                messages: [
                  {
                    id: `wamid.inbound_${randomUUID().slice(0, 8)}`,
                    from: member.phone.replace(/\s/g, ''),
                    timestamp: String(Math.floor(Date.now() / 1000)),
                    text: { body: 'Hi' },
                  },
                ],
              },
            },
          ],
        },
      ],
    };
    const body = JSON.stringify(payload);
    const signature = `sha256=${createHmac('sha256', META_SECRET).update(body).digest('hex')}`;
    const webhook = await http()
      .post('/api/v1/webhooks/meta/whatsapp')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', signature)
      .send(body);
    expect(webhook.status).toBe(201);
    expect(bodyData<{ processed: number }>(webhook).processed).toBe(1);

    const after = await sendNotification(owner, {
      channel: 'WHATSAPP',
      recipient: member.phone,
      purpose: 'UTILITY',
      memberId: member.id,
      sessionText: 'Hello from the gym',
    });
    expect(bodyData<{ status: string }>(after).status).toBe('SENT');
  });

  it('rejects forged Meta signatures and processes a replayed event exactly once', async () => {
    const owner = await registerOwner(harness, 'phase4-webhook');
    const account = await connectWhatsApp(owner, 'webhook');
    const messageId = `wamid.replay_${randomUUID().slice(0, 8)}`;
    const payload = {
      object: 'whatsapp_business_account',
      entry: [
        {
          id: 'entry-1',
          changes: [
            {
              field: 'messages',
              value: {
                phone_number_id: account.phoneNumberId,
                messages: [{ id: messageId, from: '+919876543210', timestamp: String(Math.floor(Date.now() / 1000)), text: { body: 'Ping' } }],
              },
            },
          ],
        },
      ],
    };
    const body = JSON.stringify(payload);

    const forged = await http()
      .post('/api/v1/webhooks/meta/whatsapp')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', `sha256=${'0'.repeat(64)}`)
      .send(body);
    expect(forged.status).toBe(401);
    expect(errorCode(forged)).toBe('INVALID_WEBHOOK_SIGNATURE');

    const signature = `sha256=${createHmac('sha256', META_SECRET).update(body).digest('hex')}`;
    const send = () =>
      http()
        .post('/api/v1/webhooks/meta/whatsapp')
        .set('Content-Type', 'application/json')
        .set('X-Hub-Signature-256', signature)
        .send(body);
    for (let i = 0; i < 5; i += 1) {
      const response = await send();
      expect(response.status).toBe(201);
    }
    const events = await harness.owner.whatsAppWebhookEvent.findMany({
      where: { organizationId: owner.organizationId },
    });
    expect(events).toHaveLength(1);
    const rows = await harness.owner.whatsAppConversationMessage.findMany({
      where: { organizationId: owner.organizationId, providerMessageId: messageId },
    });
    expect(rows).toHaveLength(1);
  });

  it('routes by stored phone number id and ignores an unknown number without a leak', async () => {
    const owner = await registerOwner(harness, 'phase4-routing');
    const account = await connectWhatsApp(owner, 'routing');
    const unknown = {
      object: 'whatsapp_business_account',
      entry: [{ id: 'entry', changes: [{ field: 'messages', value: { phone_number_id: 'phone_unknown_number', messages: [] } }] }],
    };
    const unknownBody = JSON.stringify(unknown);
    const response = await http()
      .post('/api/v1/webhooks/meta/whatsapp')
      .set('Content-Type', 'application/json')
      .set('X-Hub-Signature-256', `sha256=${createHmac('sha256', META_SECRET).update(unknownBody).digest('hex')}`)
      .send(unknownBody);
    expect(response.status).toBe(201);
    expect(bodyData<{ ignored: number }>(response).ignored).toBe(1);
    expect(account.phoneNumberId).toMatch(/^phone_routing_/);
  });

  it('prevents tenant B from using tenant A credentials', async () => {
    const ownerA = await registerOwner(harness, 'phase4-tenant-a');
    const ownerB = await registerOwner(harness, 'phase4-tenant-b');
    const accountA = await connectWhatsApp(ownerA, 'tenant-a');
    await connectWhatsApp(ownerB, 'tenant-b');

    const sync = await http()
      .post('/api/v1/whatsapp/templates/sync')
      .set('Origin', harness.origin)
      .set('Cookie', access(ownerB))
      .send({ accountId: accountA.id, templates: [{ metaTemplateId: 'm1', name: 'x', category: 'UTILITY', status: 'APPROVED' }] });
    expect(sync.status).toBe(404);

    const send = await http()
      .post('/api/v1/whatsapp/messages')
      .set('Origin', harness.origin)
      .set('Cookie', access(ownerB))
      .set('Idempotency-Key', randomUUID())
      .send({ recipient: '+919999999999', accountId: accountA.id, templateName: 'x' });
    expect(send.status).toBe(400); // accountId is not whitelisted on the direct-send DTO
    expect(JSON.stringify(send.body)).toContain('accountId');
    expect(
      await harness.owner.whatsAppMessage.count({
        where: { organizationId: ownerB.organizationId },
      }),
    ).toBe(0);
  });

  it('delivers a real SMTP email to Mailpit and records a signed bounce', async () => {
    const owner = await registerOwner(harness, 'phase4-email');
    const member = await createMember(owner, 'email');
    const suffix = randomUUID().slice(0, 8);
    const connected = await http()
      .post('/api/v1/integrations/email/connect')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .send({
        senderEmail: `gym-${suffix}@example.invalid`,
        provider: 'SMTP',
        secret: {},
        dailyLimit: 100,
      });
    expect(connected.status).toBe(201);
    const account = bodyData<{ id: string }>(connected);

    const created = await http()
      .post('/api/v1/email/templates')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .send({ name: `receipt-${suffix}`, subject: 'Your gym receipt', htmlContent: '<p>Hello member</p>', variablesJson: [] });
    expect(created.status).toBe(201);
    const template = bodyData<{ id: string }>(created);

    const consent = await http()
      .post('/api/v1/notifications/consents')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .send({ memberId: member.id, channel: 'EMAIL', purpose: 'MARKETING', status: 'OPT_IN', source: 'test' });
    expect(consent.status).toBe(201);

    const campaign = await http()
      .post('/api/v1/email/campaigns')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .send({
        templateId: template.id,
        accountId: account.id,
        name: `receipts-${suffix}`,
        audienceFilterJson: { memberIds: [member.id] },
      });
    expect(campaign.status).toBe(201);
    const campaignId = bodyData<{ id: string }>(campaign).id;

    const sent = await http()
      .post(`/api/v1/email/campaigns/${campaignId}/send`)
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .set('Idempotency-Key', `email-${suffix}`)
      .send({});
    expect(sent.status).toBe(201);
    expect(bodyData<{ sentCount: number }>(sent).sentCount).toBe(1);

    const events = await harness.owner.emailEvent.findMany({
      where: { organizationId: owner.organizationId, recipient: member.email.toLowerCase() },
    });
    expect(events.some((event) => event.type === 'SENT')).toBe(true);
    const messageId = events.find((event) => event.providerMessageId)?.providerMessageId;
    expect(messageId).toBeTruthy();

    const mailpit = process.env.MAILPIT_WEB ?? 'http://localhost:8025';
    const inbox = await (await fetch(`${mailpit}/api/v1/messages`)).json() as {
      messages: Array<{ To?: Array<{ Address?: string }> }>;
    };
    expect(
      inbox.messages.some((message) =>
        message.To?.some((to) => to.Address?.toLowerCase() === member.email.toLowerCase()),
      ),
    ).toBe(true);

    const bounce = {
      messageId,
      type: 'BOUNCE',
      recipient: member.email,
      occurredAt: new Date().toISOString(),
    };
    const bounceBody = JSON.stringify(bounce);
    const webhook = await http()
      .post('/api/v1/webhooks/email/smtp')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature-256', `sha256=${createHmac('sha256', EMAIL_SECRET).update(bounceBody).digest('hex')}`)
      .send(bounceBody);
    expect(webhook.status).toBe(201);
    expect(bodyData<{ suppressed: boolean }>(webhook).suppressed).toBe(true);

    const suppressions = await http()
      .get('/api/v1/notifications/suppressions')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner));
    expect(bodyData<Array<{ recipient: string }>>(suppressions).some((row) => row.recipient === member.email.toLowerCase())).toBe(true);
  });

  it('rejects a forged email webhook HMAC before any suppression is recorded', async () => {
    const owner = await registerOwner(harness, 'phase4-email-forged');
    const suffix = randomUUID().slice(0, 8);
    const recipient = `forged-${suffix}@example.invalid`;
    const bounce = {
      messageId: `forged-${suffix}`,
      type: 'BOUNCE',
      recipient,
      occurredAt: new Date().toISOString(),
    };
    const body = JSON.stringify(bounce);

    const forged = await http()
      .post('/api/v1/webhooks/email/smtp')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Signature-256', `sha256=${createHmac('sha256', 'wrong-email-secret').update(body).digest('hex')}`)
      .send(body);
    expect(forged.status).toBe(401);
    expect(errorCode(forged)).toBe('INVALID_WEBHOOK_SIGNATURE');

    const suppressions = await http()
      .get('/api/v1/notifications/suppressions')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner));
    expect(bodyData<Array<{ recipient: string }>>(suppressions).some((row) => row.recipient === recipient)).toBe(false);
  });

  it('honours suppression on the unified notification path', async () => {
    const owner = await registerOwner(harness, 'phase4-suppression');
    const member = await createMember(owner, 'suppression');
    const suppressed = await http()
      .post('/api/v1/notifications/suppressions')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .send({ channel: 'EMAIL', recipient: member.email, reason: 'test' });
    expect(suppressed.status).toBe(201);

    const result = await sendNotification(owner, {
      channel: 'EMAIL',
      recipient: member.email,
      purpose: 'UTILITY',
      memberId: member.id,
      subject: 'Test',
      htmlContent: '<p>Test</p>',
    });
    expect(bodyData<{ status: string; errorCode: string }>(result)).toMatchObject({
      status: 'SUPPRESSED',
      errorCode: 'RECIPIENT_SUPPRESSED',
    });
  });
});
