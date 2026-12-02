// Live HTTP smoke for Phase 4. Requires a running API with real Postgres,
// Redis and Mailpit. The API process must use WHATSAPP_PROVIDER_MODE=mock and
// the same META_APP_SECRET / META_WEBHOOK_VERIFY_TOKEN / EMAIL_WEBHOOK_SECRET
// values supplied to this script when signed-webhook checks are required.
//
// This deliberately does NOT claim real WhatsApp or hosted-email sandbox
// delivery. It proves code paths, policy, webhook integrity and real local SMTP
// delivery, then reports the live-delivery gate as UNVERIFIED.
import { createHmac, randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const requireApi = createRequire(new URL('../apps/api/package.json', import.meta.url));
const { PrismaClient } = requireApi('@prisma/client');

const BASE = process.env.API_BASE_URL ?? 'http://localhost:3001';
const ORIGIN = process.env.WEB_BASE_URL ?? 'http://localhost:3000';
const META_SECRET = process.env.META_APP_SECRET;
const VERIFY_TOKEN = process.env.META_WEBHOOK_VERIFY_TOKEN;
const EMAIL_SECRET = process.env.EMAIL_WEBHOOK_SECRET;
const MAILPIT_WEB = process.env.MAILPIT_WEB ?? 'http://localhost:8025';

const jars = new Map([
  ['a', new Map()],
  ['b', new Map()],
]);
let pass = 0;

function assert(condition, label, detail) {
  if (!condition) throw new Error(`FAIL ${label}${detail ? `: ${JSON.stringify(detail)}` : ''}`);
  pass += 1;
  console.log(`  ok ${label}`);
}

function cookieHeader(jarName) {
  return [...jars.get(jarName)].map(([key, value]) => `${key}=${value}`).join('; ');
}

async function call(method, path, body, options = {}) {
  const {
    expect,
    code,
    check,
    cookie,
    jarName = 'a',
    headers: extraHeaders = {},
  } = options;
  const jar = jars.get(jarName);
  const headers = {
    Accept: 'application/json',
    Origin: ORIGIN,
    ...extraHeaders,
    ...(cookie ? { Cookie: cookie } : jar.size ? { Cookie: cookieHeader(jarName) } : {}),
  };
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const response = await fetch(`${BASE}${path}`, {
    method,
    headers,
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  for (const item of response.headers.getSetCookie()) {
    const [pair] = item.split(';');
    const index = pair.indexOf('=');
    if (index > 0) jar.set(pair.slice(0, index), pair.slice(index + 1));
  }
  const payload = await response.json();
  if (expect !== undefined) {
    assert(response.status === expect, `${method} ${path} → ${expect}`, {
      status: response.status,
      payload,
    });
  }
  if (code !== undefined) {
    assert(payload.error?.code === code, `${method} ${path} error ${code}`, payload);
  }
  if (check) check(payload.data ?? payload);
  return { status: response.status, payload, response };
}

async function signedWebhook(path, body, secret, header) {
  const signature = `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`;
  const response = await fetch(`${BASE}${path}`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      [header]: signature,
    },
    body,
  });
  return { status: response.status, payload: await response.json() };
}

// Registration provisions the tenant but issues no session. Verify the
// throwaway user in the local DB, then sign in through the real login route.
async function verifyAndLogin(email, password, options = {}) {
  await prisma.user.update({
    where: { email },
    data: { emailVerifiedAt: new Date() },
  });
  return call('POST', '/api/v1/auth/login', { email, password }, { expect: 200, ...options });
}

const suffix = randomUUID().slice(0, 8);
const digits = BigInt(`0x${suffix}`).toString().padStart(9, '6').slice(-9);
const memberPhone = `+919${digits}`;
const memberEmail = `smoke4-${suffix}@example.invalid`;
const password = 'SmokeTest-Passphrase-2026';
const prisma = new PrismaClient();

try {
  console.log(`Phase 4 live smoke against ${BASE}`);
  await call('GET', '/health', undefined, {
    expect: 200,
    check: (data) => assert(data.checks?.database?.ok && data.checks?.redis?.ok, 'health DB + Redis'),
  });

  const registered = await call('POST', '/api/v1/auth/register', {
    name: 'Phase 4 Smoke',
    email: `smoke4-${suffix}@example.invalid`,
    password,
    organizationName: `Smoke Org 4 ${suffix}`,
  }, {
    expect: 201,
    check: (data) => assert(data.organizations?.length === 1, 'register provisions one org'),
  });
  const org = registered.payload.data.organizations[0];
  await verifyAndLogin(registered.payload.data.user.email, password, { jarName: 'a' });
  assert(jars.get('a').has('gym_access'), 'access cookie issued');

  const outlets = await call('GET', '/api/v1/outlets', undefined, { expect: 200 });
  const outletId = outlets.payload.data[0].id;
  const member = await call('POST', '/api/v1/members', {
    memberCode: `P4-${suffix}`,
    name: 'Phase 4 Member',
    phone: memberPhone,
    email: memberEmail,
    outletId,
  }, { expect: 201 });
  const memberId = member.payload.data.id;

  // --- WhatsApp credential handling ------------------------------------------
  const token = `EAASMOKETOKEN_${suffix}`;
  const connected = await call('POST', '/api/v1/integrations/whatsapp/connect', {
    wabaId: `waba_smoke_${suffix}`,
    phoneNumberId: `phone_smoke_${suffix}`,
    accessToken: token,
    displayPhone: '+919999999999',
  }, {
    expect: 201,
    check: (data) => assert(data.status === 'ACTIVE', 'WhatsApp account connected'),
  });
  const account = connected.payload.data;
  assert(!JSON.stringify(account).includes(token), 'connect response does not contain the token');
  assert(!JSON.stringify(account).match(/encrypted|authTag|nonce|accessToken/), 'connect response has no secret fields');

  const credential = await prisma.whatsAppCredential.findFirstOrThrow({
    where: { organizationId: org.organizationId },
  });
  assert(!credential.encryptedAccessToken.includes(token), 'stored token is envelope-encrypted');
  assert(Boolean(credential.encryptedDek && credential.nonce && credential.authTag), 'envelope fields stored');

  await call('POST', `/api/v1/integrations/whatsapp/${account.id}/test`, {}, {
    expect: 201,
    check: (data) => assert(data.ok === true, 'mock WhatsApp credential verification succeeds'),
  });

  // --- Meta verification and signed webhooks ---------------------------------
  const challengeUrl = new URL('/api/v1/webhooks/meta/whatsapp', BASE);
  challengeUrl.searchParams.set('hub.mode', 'subscribe');
  challengeUrl.searchParams.set('hub.challenge', `challenge-${suffix}`);
  challengeUrl.searchParams.set('hub.verify_token', VERIFY_TOKEN ?? '');
  const verify = await fetch(challengeUrl);
  if (VERIFY_TOKEN) {
    assert(verify.status === 200, 'Meta verification challenge accepted');
    assert((await verify.text()) === `challenge-${suffix}`, 'Meta challenge is returned as raw text');
  } else {
    assert(verify.status === 401, 'Meta verification fails closed without a token');
  }

  const badVerifyUrl = new URL(challengeUrl);
  badVerifyUrl.searchParams.set('hub.verify_token', 'wrong-token');
  const badVerify = await fetch(badVerifyUrl);
  assert(badVerify.status === 401, 'wrong Meta verification token rejected');

  const inboundId = `wamid.smoke_${suffix}`;
  const metaBody = JSON.stringify({
    object: 'whatsapp_business_account',
    entry: [{
      id: `entry-${suffix}`,
      changes: [{
        field: 'messages',
        value: {
          phone_number_id: account.phoneNumberId,
          messages: [{
            id: inboundId,
            from: memberPhone.replace(/\s/g, ''),
            timestamp: String(Math.floor(Date.now() / 1000)),
            text: { body: 'Hi' },
          }],
        },
      }],
    }],
  });
  if (META_SECRET) {
    const forged = await fetch(`${BASE}/api/v1/webhooks/meta/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': `sha256=${'0'.repeat(64)}` },
      body: metaBody,
    });
    assert(forged.status === 401, 'forged Meta signature rejected');
    assert((await forged.json()).error?.code === 'INVALID_WEBHOOK_SIGNATURE', 'forged signature error code');

    const responses = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      responses.push(await signedWebhook(
        '/api/v1/webhooks/meta/whatsapp', metaBody, META_SECRET, 'X-Hub-Signature-256',
      ));
    }
    assert(responses.every((item) => item.status === 201), 'five signed Meta webhooks accepted');
    assert(responses[0].payload.data.processed === 1, 'first Meta webhook processes the event');
    assert(
      responses.slice(1).every((item) => item.payload.data.duplicates === 1),
      'four Meta replays reported duplicate',
    );
    assert(
      await prisma.whatsAppWebhookEvent.count({
        where: { organizationId: org.organizationId, eventKey: `message:${inboundId}` },
      }) === 1,
      'one claimed Meta webhook event',
    );
    assert(
      await prisma.whatsAppConversationMessage.count({
        where: { organizationId: org.organizationId, providerMessageId: inboundId },
      }) === 1,
      'one stored inbound conversation message',
    );
  } else {
    const unconfigured = await fetch(`${BASE}/api/v1/webhooks/meta/whatsapp`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': `sha256=${'0'.repeat(64)}` },
      body: metaBody,
    });
    assert(unconfigured.status === 503, 'Meta webhook fails closed without a secret');
    console.log('  skip signed Meta webhook replay (set META_APP_SECRET on the API process)');
  }

  // --- Consent, window and idempotency ---------------------------------------
  const templateName = `smoke_offer_${suffix}`;
  await call('POST', '/api/v1/whatsapp/templates/sync', {
    accountId: account.id,
    templates: [{
      metaTemplateId: `meta_${suffix}`,
      name: templateName,
      category: 'MARKETING',
      status: 'APPROVED',
      language: 'en',
    }],
  }, {
    expect: 201,
    check: (data) => assert(data[0]?.status === 'APPROVED', 'approved template synced'),
  });

  const send = (payload, key = randomUUID(), jarName = 'a') =>
    call('POST', '/api/v1/notifications/send', payload, {
      expect: 201,
      jarName,
      headers: { 'Idempotency-Key': key },
    });

  const blocked = await send({
    channel: 'WHATSAPP', recipient: memberPhone, purpose: 'MARKETING',
    memberId, templateName,
  });
  assert(blocked.payload.data.status === 'REJECTED', 'marketing blocked without opt-in');
  assert(blocked.payload.data.errorCode === 'CONSENT_REQUIRED', 'consent rejection code');

  const sessionBefore = await send({
    channel: 'WHATSAPP', recipient: memberPhone, purpose: 'UTILITY',
    memberId, sessionText: 'Hello from the gym',
  });
  // The inbound webhook above may already have opened this contact's window;
  // if secrets were absent, the fail-closed branch must still reject it.
  assert(
    META_SECRET
      ? sessionBefore.payload.data.status === 'SENT'
      : sessionBefore.payload.data.status === 'REJECTED',
    'session message follows the 24 h window state',
  );

  await call('POST', '/api/v1/notifications/consents', {
    memberId, channel: 'WHATSAPP', purpose: 'MARKETING', status: 'OPT_IN', source: 'phase4-smoke',
  }, { expect: 201 });

  const key = `smoke-marketing-${randomUUID()}`;
  const first = await send({
    channel: 'WHATSAPP', recipient: memberPhone, purpose: 'MARKETING', memberId, templateName,
  }, key);
  assert(first.payload.data.status === 'SENT' && first.payload.data.duplicate === false, 'opted-in template send succeeds');
  const replay = await send({
    channel: 'WHATSAPP', recipient: memberPhone, purpose: 'MARKETING', memberId, templateName,
  }, key);
  assert(replay.payload.data.status === 'SENT' && replay.payload.data.duplicate === true, 'idempotent send replay is a duplicate');
  assert(
    await prisma.whatsAppMessage.count({
      where: {
        organizationId: org.organizationId,
        recipient: memberPhone,
        messageType: 'TEMPLATE',
      },
    }) === 1,
    'one outbound WhatsApp template message for two sends',
  );

  // --- Real SMTP delivery and signed bounce ----------------------------------
  await call('POST', '/api/v1/integrations/email/connect', {
    senderEmail: `gym-smoke-${suffix}@example.invalid`,
    provider: 'SMTP',
    secret: process.env.SMTP_URL ? { url: process.env.SMTP_URL } : {},
    dailyLimit: 100,
  }, {
    expect: 201,
    check: (data) => assert(data.provider === 'SMTP', 'SMTP account connected'),
  });
  const emailAccountId = (await call('GET', '/api/v1/integrations/email', undefined, {
    expect: 200,
  })).payload.data[0].id;

  await call('POST', '/api/v1/email/templates', {
    name: `smoke_receipt_${suffix}`,
    subject: 'Your gym receipt',
    htmlContent: '<p>Hello member</p>',
    variablesJson: [],
  }, { expect: 201 });
  const emailTemplateId = (await call('GET', '/api/v1/email/templates', undefined, {
    expect: 200,
  })).payload.data.find((item) => item.name === `smoke_receipt_${suffix}`).id;

  await call('POST', '/api/v1/notifications/consents', {
    memberId, channel: 'EMAIL', purpose: 'MARKETING', status: 'OPT_IN', source: 'phase4-smoke',
  }, { expect: 201 });

  const campaign = await call('POST', '/api/v1/email/campaigns', {
    templateId: emailTemplateId,
    accountId: emailAccountId,
    name: `smoke_campaign_${suffix}`,
    audienceFilterJson: { memberIds: [memberId] },
  }, { expect: 201 });
  const campaignId = campaign.payload.data.id;
  await call('POST', `/api/v1/email/campaigns/${campaignId}/send`, {}, {
    expect: 201,
    headers: { 'Idempotency-Key': `smoke-email-${randomUUID()}` },
    check: (data) => assert(data.sentCount === 1, 'SMTP campaign sends to one opted-in member'),
  });

  await call('GET', '/api/v1/email/events', undefined, {
    expect: 200,
    check: (data) => assert(data.some((event) => event.type === 'SENT'), 'SENT email event recorded'),
  });
  const sentEvent = await prisma.emailEvent.findFirst({
    where: {
      organizationId: org.organizationId,
      recipient: memberEmail.toLowerCase(),
      type: 'SENT',
    },
    orderBy: { occurredAt: 'desc' },
  });
  const messageId = sentEvent?.providerMessageId;
  assert(Boolean(messageId), 'provider message id stored on the SENT event');

  const inbox = await (await fetch(`${MAILPIT_WEB}/api/v1/messages`)).json();
  assert(
    inbox.messages?.some((item) => item.To?.some((to) => to.Address?.toLowerCase() === memberEmail.toLowerCase())),
    'Mailpit received the real SMTP message',
  );

  if (EMAIL_SECRET) {
    const bounceBody = JSON.stringify({
      messageId,
      type: 'BOUNCE',
      recipient: memberEmail,
      occurredAt: new Date().toISOString(),
    });
    const bounce = await signedWebhook(
      '/api/v1/webhooks/email/smtp', bounceBody, EMAIL_SECRET, 'X-Webhook-Signature-256',
    );
    assert(bounce.status === 201, 'signed email bounce webhook accepted');
    assert(bounce.payload.data.suppressed === true, 'bounce added the recipient to the suppression list');
  } else {
    console.log('  skip signed email webhook (set EMAIL_WEBHOOK_SECRET on the API process)');
  }

  await call('POST', '/api/v1/notifications/suppressions', {
    channel: 'EMAIL', recipient: memberEmail, reason: 'smoke suppression',
  }, { expect: 201 });
  const suppressed = await send({
    channel: 'EMAIL', recipient: memberEmail, purpose: 'UTILITY', memberId,
    subject: 'Suppressed', htmlContent: '<p>Should not send</p>',
  });
  assert(suppressed.payload.data.status === 'SUPPRESSED', 'suppression blocks every email send');

  // --- Tenant isolation -------------------------------------------------------
  const other = await call('POST', '/api/v1/auth/register', {
    name: 'Phase 4 Other',
    email: `smoke4-other-${suffix}@example.invalid`,
    password,
    organizationName: `Other Org 4 ${suffix}`,
  }, { expect: 201, jarName: 'b' });
  await verifyAndLogin(other.payload.data.user.email, password, { jarName: 'b' });

  await call('POST', '/api/v1/integrations/whatsapp/connect', {
    wabaId: `waba_other_${suffix}`,
    phoneNumberId: `phone_other_${suffix}`,
    accessToken: `EAATOKEN_OTHER_${suffix}`,
    displayPhone: '+919999999998',
  }, { expect: 201, jarName: 'b' });

  await call('POST', '/api/v1/whatsapp/templates/sync', {
    accountId: account.id,
    templates: [{
      metaTemplateId: `foreign_${suffix}`,
      name: `foreign_${suffix}`,
      category: 'UTILITY',
      status: 'APPROVED',
    }],
  }, { expect: 404, jarName: 'b', code: 'NOT_FOUND' });

  assert(
    await prisma.whatsAppTemplate.count({
      where: { organizationId: org.organizationId, name: `foreign_${suffix}` },
    }) === 0,
    'tenant B cannot write a template into tenant A',
  );

  const docs = await call('GET', '/api/docs-json', undefined, { expect: 200 });
  const paths = Object.keys(docs.payload.paths ?? {});
  for (const path of [
    '/api/v1/integrations/whatsapp',
    '/api/v1/integrations/whatsapp/connect',
    '/api/v1/whatsapp/messages',
    '/api/v1/whatsapp/templates/sync',
    '/api/v1/whatsapp/campaigns',
    '/api/v1/webhooks/meta/whatsapp',
    '/api/v1/integrations/email/connect',
    '/api/v1/email/campaigns/{id}/send',
    '/api/v1/webhooks/email/{provider}',
    '/api/v1/notifications/send',
    '/api/v1/notifications/consents',
    '/api/v1/notifications/suppressions',
  ]) {
    assert(paths.includes(path), `OpenAPI exposes ${path}`);
  }

  console.log('  gate real WhatsApp sandbox delivery: UNVERIFIED (mock gateway; no live WABA credentials supplied)');
  console.log('  gate hosted email sandbox delivery: UNVERIFIED (local SMTP/Mailpit verified; no hosted sandbox credentials supplied)');
  console.log(`Phase 4 live smoke passed: ${pass} assertions; live-delivery gates remain open.`);
} finally {
  await prisma.$disconnect();
}
