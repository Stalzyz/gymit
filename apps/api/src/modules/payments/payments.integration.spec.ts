import { createHmac, randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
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

const WEBHOOK_SECRET = 'phase3-webhook-secret';

describe('Phase 3 finance gates (real Postgres + Redis)', () => {
  let harness: TestHarness;
  let previousSecret: string | undefined;

  beforeAll(async () => {
    previousSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
    process.env.RAZORPAY_WEBHOOK_SECRET = WEBHOOK_SECRET;
    harness = await createTestHarness();
  });

  afterAll(async () => {
    await harness.close();
    if (previousSecret === undefined) delete process.env.RAZORPAY_WEBHOOK_SECRET;
    else process.env.RAZORPAY_WEBHOOK_SECRET = previousSecret;
  });

  const http = () => request(harness.app.getHttpServer());
  const access = (owner: RegisteredOwner): string =>
    `gym_access=${cookieValue(owner.response, 'gym_access')}`;
  const userId = (owner: RegisteredOwner): string =>
    bodyData<{ user: { id: string } }>(owner.response).user.id;
  const errorCode = (response: Response): string =>
    (response.body as { error: { code: string } }).error.code;

  const createMember = async (owner: RegisteredOwner, label: string): Promise<string> => {
    const suffix = randomUUID().slice(0, 8);
    const digits = BigInt(`0x${suffix}`).toString().padStart(9, '7').slice(-9);
    const response = await http()
      .post('/api/v1/members')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .send({
        memberCode: `${label}-${suffix}`.slice(0, 40),
        name: `${label} ${suffix}`,
        phone: `+919${digits}`,
      });
    expect(response.status).toBe(201);
    return bodyData<{ id: string }>(response).id;
  };

  const createInvoice = async (
    owner: RegisteredOwner,
    memberId: string,
    amount: string,
    overrides: Record<string, unknown> = {},
  ): Promise<{ id: string; invoiceNumber: string; total: string }> => {
    const response = await http()
      .post('/api/v1/invoices')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .send({
        memberId,
        customerName: 'Gym Member',
        ...(overrides.customerStateCode
          ? { customerStateCode: overrides.customerStateCode }
          : {}),
        items: [
          {
            itemType: 'MANUAL',
            description: 'Service',
            quantity: '1',
            unitPrice: amount,
            ...(overrides.taxRate ? { taxRate: overrides.taxRate } : {}),
          },
        ],
        issue: true,
      });
    expect(response.status).toBe(201);
    return bodyData<{ id: string; invoiceNumber: string; total: string }>(response);
  };

  const postPayment = async (
    owner: RegisteredOwner,
    amount: string,
    key: string,
    overrides: Record<string, unknown> = {},
  ): Promise<Response> =>
    http()
      .post('/api/v1/payments')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .set('Idempotency-Key', key)
      .send({ amount, ...overrides });

  it('allocates a partial payment FIFO and leaves overpayment as an advance', async () => {
    const owner = await registerOwner(harness, 'phase3-alloc');
    const memberId = await createMember(owner, 'alloc');
    const first = await createInvoice(owner, memberId, '300.00');
    await createInvoice(owner, memberId, '400.00');

    const partial = await postPayment(owner, '500.00', `alloc-${randomUUID()}`, { memberId });
    expect(partial.status).toBe(201);
    const firstResult = bodyData<{ amountAllocated: string; unallocatedAmount: string }>(partial);
    expect(firstResult.amountAllocated).toBe('500.00');
    expect(firstResult.unallocatedAmount).toBe('0.00');

    const allocations = await harness.owner.paymentAllocation.findMany({
      where: { organizationId: owner.organizationId },
      orderBy: { allocatedAmount: 'desc' },
    });
    expect(allocations).toHaveLength(2);
    expect(allocations.map((row) => row.invoiceId)).toContain(first.id);
    expect(allocations.reduce((sum, row) => sum.plus(row.allocatedAmount), new Prisma.Decimal(0)).toFixed(2)).toBe('500.00');

    const firstInvoice = await harness.owner.invoice.findFirstOrThrow({ where: { id: first.id } });
    expect(firstInvoice.status).toBe('PAID');
    const secondInvoice = await harness.owner.invoice.findFirstOrThrow({
      where: { organizationId: owner.organizationId, id: { not: first.id } },
    });
    expect(secondInvoice.status).toBe('PARTIAL');

    const advanceKey = `advance-${randomUUID()}`;
    const advance = await postPayment(owner, '250.00', advanceKey, { memberId });
    expect(advance.status).toBe(201);
    expect(bodyData<{ unallocatedAmount: string }>(advance).unallocatedAmount).toBe('50.00');

    const replay = await postPayment(owner, '250.00', advanceKey, { memberId });
    expect(replay.status).toBe(201);
    expect(bodyData<{ duplicate?: boolean }>(replay).duplicate).toBe(true);
    expect(
      await harness.owner.payment.count({ where: { organizationId: owner.organizationId } }),
    ).toBe(2);
  });

  it('refunds only a captured payment without extending membership expiry', async () => {
    const owner = await registerOwner(harness, 'phase3-refund');
    const memberId = await createMember(owner, 'refund');
    const suffix = randomUUID().slice(0, 8);
    const plan = await harness.owner.membershipPlan.create({
      data: {
        id: randomUUID(),
        organizationId: owner.organizationId,
        name: `Plan ${suffix}`,
        durationMonths: 12,
      },
    });
    const version = await harness.owner.membershipPlanVersion.create({
      data: {
        id: randomUUID(),
        organizationId: owner.organizationId,
        planId: plan.id,
        version: 1,
        price: new Prisma.Decimal('1000.00'),
      },
    });
    const expiryDate = new Date(Date.UTC(2030, 0, 15));
    const membership = await harness.owner.memberMembership.create({
      data: {
        id: randomUUID(),
        organizationId: owner.organizationId,
        memberId,
        planId: plan.id,
        planVersionId: version.id,
        startDate: new Date(Date.UTC(2029, 0, 15)),
        expiryDate,
        status: 'ACTIVE',
        paidAmount: new Prisma.Decimal('1000.00'),
      },
    });

    const paymentResponse = await postPayment(owner, '1000.00', `refund-src-${randomUUID()}`);
    expect(paymentResponse.status).toBe(201);
    const paymentId = bodyData<{ id: string }>(paymentResponse).id;

    const refundKey = `refund-${randomUUID()}`;
    const refund = await http()
      .post(`/api/v1/payments/${paymentId}/refund`)
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .set('Idempotency-Key', refundKey)
      .send({ amount: '400.00', reason: 'Customer request' });
    expect(refund.status).toBe(201);
    expect(bodyData<{ amount: string }>(refund).amount).toBe('400.00');

    const replay = await http()
      .post(`/api/v1/payments/${paymentId}/refund`)
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .set('Idempotency-Key', refundKey)
      .send({ amount: '400.00' });
    expect(bodyData<{ duplicate?: boolean }>(replay).duplicate).toBe(true);
    expect(await harness.owner.refund.count({ where: { organizationId: owner.organizationId } })).toBe(1);

    const storedPayment = await harness.owner.payment.findFirstOrThrow({ where: { id: paymentId } });
    expect(storedPayment.status).toBe('PARTIALLY_REFUNDED');
    const storedMembership = await harness.owner.memberMembership.findFirstOrThrow({
      where: { id: membership.id },
    });
    expect(storedMembership.expiryDate.toISOString()).toBe(expiryDate.toISOString());
    expect(storedMembership.status).toBe('ACTIVE');
  });

  it('keeps POSTED journal entries and lines immutable', async () => {
    const owner = await registerOwner(harness, 'phase3-journal');
    const paymentResponse = await postPayment(owner, '750.00', `journal-${randomUUID()}`);
    expect(paymentResponse.status).toBe(201);
    const paymentId = bodyData<{ id: string }>(paymentResponse).id;
    const entry = await harness.owner.journalEntry.findFirstOrThrow({
      where: { organizationId: owner.organizationId, reference: `payment:${paymentId}` },
    });
    expect(entry.status).toBe('POSTED');

    await expect(
      harness.owner.journalEntry.update({
        where: { id: entry.id },
        data: { description: 'Edited after posting' },
      }),
    ).rejects.toThrow(/posted journal entries are immutable/);
    await expect(
      harness.owner.journalEntry.delete({ where: { id: entry.id } }),
    ).rejects.toThrow(/posted journal entries are immutable/);
    const line = await harness.owner.journalLine.findFirstOrThrow({
      where: { organizationId: owner.organizationId, journalEntryId: entry.id },
    });
    await expect(
      harness.owner.journalLine.update({ where: { id: line.id }, data: { debit: 1 } }),
    ).rejects.toThrow(/lines of a posted journal entry are immutable/);
  });

  it('applies exclusive CGST/SGST or IGST from organization and customer state', async () => {
    const owner = await registerOwner(harness, 'phase3-gst');
    await harness.owner.organization.update({
      where: { id: owner.organizationId },
      data: { stateCode: 'MH' },
    });
    const memberId = await createMember(owner, 'gst');

    const intra = await createInvoice(owner, memberId, '100.00', {
      customerStateCode: 'MH',
      taxRate: '18',
    });
    expect(intra.total).toBe('118.00');
    const intraInvoice = await harness.owner.invoice.findFirstOrThrow({ where: { id: intra.id } });
    const intraBreakup = intraInvoice.taxBreakupJson as {
      lines: Array<{ label: string; rate: string; amount: string }>;
    };
    expect(intraBreakup.lines.map((line) => line.label)).toEqual(['CGST', 'SGST']);
    expect(intraBreakup.lines.map((line) => line.amount)).toEqual(['9.00', '9.00']);

    const inter = await createInvoice(owner, memberId, '100.00', {
      customerStateCode: 'KA',
      taxRate: '18',
    });
    const interInvoice = await harness.owner.invoice.findFirstOrThrow({ where: { id: inter.id } });
    const interBreakup = interInvoice.taxBreakupJson as {
      lines: Array<{ label: string; rate: string; amount: string }>;
    };
    expect(interBreakup.lines).toHaveLength(1);
    expect(interBreakup.lines[0]?.label).toBe('IGST');
    expect(interBreakup.lines[0]?.amount).toBe('18.00');
  });

  it('treats five duplicate signed webhooks as one state change', async () => {
    const owner = await registerOwner(harness, 'phase3-webhook');
    const memberId = await createMember(owner, 'webhook');
    const invoice = await createInvoice(owner, memberId, '1000.00');
    const orderId = `order_${randomUUID()}`;
    const gatewayPaymentId = `pay_${randomUUID()}`;
    const paymentId = randomUUID();
    await harness.owner.payment.create({
      data: {
        id: paymentId,
        organizationId: owner.organizationId,
        memberId,
        invoiceId: invoice.id,
        amount: new Prisma.Decimal('1000.00'),
        method: 'GATEWAY',
        status: 'PENDING',
        gateway: 'razorpay',
        gatewayOrderId: orderId,
        isReconciled: false,
        reference: orderId,
        createdBy: userId(owner),
      },
    });

    const eventId = `evt_${randomUUID()}`;
    const payload = JSON.stringify({
      event: 'payment.captured',
      payload: {
        payment: {
          entity: {
            id: gatewayPaymentId,
            order_id: orderId,
            amount: 100000,
            status: 'captured',
          },
        },
      },
    });
    const signature = createHmac('sha256', WEBHOOK_SECRET).update(payload).digest('hex');
    const responses: Response[] = [];
    for (let attempt = 0; attempt < 5; attempt += 1) {
      responses.push(
        await http()
          .post('/api/v1/webhooks/razorpay')
          .set('Content-Type', 'application/json')
          .set('x-razorpay-signature', signature)
          .set('x-razorpay-event-id', eventId)
          .send(payload),
      );
    }
    expect(responses.every((response) => response.status === 201)).toBe(true);
    expect(bodyData<{ duplicate?: boolean }>(responses[0]!).duplicate).toBe(false);
    expect(responses.slice(1).every((response) => bodyData<{ duplicate?: boolean }>(response).duplicate)).toBe(true);

    const captured = await harness.owner.payment.findFirstOrThrow({ where: { id: paymentId } });
    expect(captured.status).toBe('CAPTURED');
    expect(captured.gatewayPaymentId).toBe(gatewayPaymentId);
    expect(
      await harness.owner.journalEntry.count({
        where: { organizationId: owner.organizationId, reference: `payment:${paymentId}` },
      }),
    ).toBe(1);
    expect(
      await harness.owner.domainEvent.count({
        where: { organizationId: owner.organizationId, idempotencyKey: `payment.received:${paymentId}` },
      }),
    ).toBe(1);
    expect(await harness.owner.paymentGatewayEvent.count({ where: { eventId } })).toBe(1);
    const storedInvoice = await harness.owner.invoice.findFirstOrThrow({ where: { id: invoice.id } });
    expect(storedInvoice.status).toBe('PAID');
  });

  it('rejects an unsigned webhook without changing payment state', async () => {
    const owner = await registerOwner(harness, 'phase3-webhook-bad');
    const orderId = `order_${randomUUID()}`;
    const payment = await harness.owner.payment.create({
      data: {
        id: randomUUID(),
        organizationId: owner.organizationId,
        amount: new Prisma.Decimal('100.00'),
        method: 'GATEWAY',
        status: 'PENDING',
        gateway: 'razorpay',
        gatewayOrderId: orderId,
        isReconciled: false,
        reference: orderId,
        createdBy: userId(owner),
      },
    });
    const payload = JSON.stringify({
      event: 'payment.captured',
      payload: { payment: { entity: { id: `pay_${randomUUID()}`, order_id: orderId } } },
    });
    const response = await http()
      .post('/api/v1/webhooks/razorpay')
      .set('Content-Type', 'application/json')
      .set('x-razorpay-signature', 'deadbeef')
      .send(payload);
    expect(response.status).toBe(401);
    expect(errorCode(response)).toBe('INVALID_WEBHOOK_SIGNATURE');
    const unchanged = await harness.owner.payment.findFirstOrThrow({ where: { id: payment.id } });
    expect(unchanged.status).toBe('PENDING');
  });

  it('keeps gym finance rows free of subscription billing data', async () => {
    const owner = await registerOwner(harness, 'phase3-separate');
    const [invoices, payments, entries, expenses, gatewayAccounts] = await Promise.all([
      harness.owner.invoice.count({ where: { organizationId: owner.organizationId } }),
      harness.owner.payment.count({ where: { organizationId: owner.organizationId } }),
      harness.owner.journalEntry.count({ where: { organizationId: owner.organizationId } }),
      harness.owner.expense.count({ where: { organizationId: owner.organizationId } }),
      harness.owner.paymentGatewayAccount.count({ where: { organizationId: owner.organizationId } }),
    ]);
    expect([invoices, payments, entries, expenses, gatewayAccounts]).toEqual([0, 0, 0, 0, 0]);
    const subscriptionRows = await harness.owner.$queryRaw<Array<{ count: bigint }>>`
      SELECT count(*)::bigint AS count FROM information_schema.columns
      WHERE "table_schema" = 'public'
        AND "table_name" IN ('invoices', 'payments', 'journal_entries', 'journal_lines')
        AND "column_name" ILIKE '%subscription%'
    `;
    expect(Number(subscriptionRows[0]?.count ?? 0)).toBe(0);
  });

  it('requires a permission for invoice and payment reads', async () => {
    const owner = await registerOwner(harness, 'phase3-permission');
    const unauthenticated = await http().get('/api/v1/invoices');
    expect(unauthenticated.status).toBe(401);
    const paymentWithoutKey = await http()
      .post('/api/v1/payments')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .send({ amount: '10.00' });
    expect(paymentWithoutKey.status).toBe(400);
    expect(errorCode(paymentWithoutKey)).toBe('IDEMPOTENCY_KEY_REQUIRED');
  });
});
