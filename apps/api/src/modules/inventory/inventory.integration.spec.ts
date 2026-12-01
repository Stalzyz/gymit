import { randomUUID } from 'node:crypto';
import request, { type Response } from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type {
  InventoryBalanceView,
  RetailProductView,
  StockMovementView,
} from '@gym-saas/types';
import {
  bodyData,
  cookieValue,
  createTestHarness,
  registerOwner,
  type RegisteredOwner,
  type TestHarness,
} from '../../test/test-app';

describe('inventory API', () => {
  let harness: TestHarness;

  beforeAll(async () => {
    harness = await createTestHarness();
  });

  afterAll(async () => {
    await harness.close();
  });

  const http = () => request(harness.app.getHttpServer());
  const access = (owner: RegisteredOwner): string =>
    `gym_access=${cookieValue(owner.response, 'gym_access')}`;
  const errorCode = (response: Response): string =>
    (response.body as { error: { code: string } }).error.code;

  const firstOutlet = async (owner: RegisteredOwner): Promise<string> => {
    const response = await http()
      .get('/api/v1/outlets')
      .set('Cookie', access(owner));
    expect(response.status).toBe(200);
    const outlets = bodyData<Array<{ id: string }>>(response);
    expect(outlets.length).toBeGreaterThan(0);
    return outlets[0]!.id;
  };

  const createProduct = async (
    owner: RegisteredOwner,
    sku: string,
  ): Promise<RetailProductView> => {
    const response = await http()
      .post('/api/v1/inventory/products')
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .send({ sku, name: 'Whey Protein', salePrice: '2499.00', taxRate: '5' });
    expect(response.status).toBe(201);
    return bodyData<RetailProductView>(response);
  };

  it('keeps products, stock and movement history inside their tenant', async () => {
    const tenantA = await registerOwner(harness, 'inventory-tenant-a');
    const tenantB = await registerOwner(harness, 'inventory-tenant-b');
    const outletB = await firstOutlet(tenantB);
    const product = await createProduct(tenantB, `SEC-${randomUUID().slice(0, 8)}`);

    const read = await http()
      .get(`/api/v1/inventory/products/${product.id}`)
      .set('Cookie', access(tenantA));
    expect(read.status).toBe(404);
    expect(errorCode(read)).toBe('PRODUCT_NOT_FOUND');

    const adjust = await http()
      .post(`/api/v1/inventory/products/${product.id}/stock-adjustments`)
      .set('Origin', harness.origin)
      .set('Cookie', access(tenantA))
      .send({ outletId: outletB, movementType: 'PURCHASE', quantityDelta: 5 });
    expect(adjust.status).toBe(404);
    expect(errorCode(adjust)).toBe('PRODUCT_NOT_FOUND');

    const list = await http()
      .get('/api/v1/inventory/products')
      .set('Cookie', access(tenantA));
    expect(list.status).toBe(200);
    expect(bodyData<RetailProductView[]>(list).some((item) => item.id === product.id)).toBe(false);

    expect(
      await harness.owner.inventoryBalance.count({
        where: { organizationId: tenantB.organizationId, productId: product.id },
      }),
    ).toBe(0);
    expect(
      await harness.owner.stockMovement.count({
        where: { organizationId: tenantB.organizationId, productId: product.id },
      }),
    ).toBe(0);
  });

  it('records append-only movements and refuses to oversell reserved stock', async () => {
    const owner = await registerOwner(harness, 'inventory-ledger');
    const outletId = await firstOutlet(owner);
    const product = await createProduct(owner, `LEDGER-${randomUUID().slice(0, 6)}`);

    const opening = await http()
      .post(`/api/v1/inventory/products/${product.id}/stock-adjustments`)
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .send({ outletId, movementType: 'OPENING', quantityDelta: 10, reason: 'Opening stock' });
    expect(opening.status).toBe(201);
    const first = bodyData<{ balance: InventoryBalanceView; movement: StockMovementView }>(opening);
    expect(first.balance.quantityOnHand).toBe(10);
    expect(first.movement.balanceAfter).toBe(10);

    const issue = await http()
      .post(`/api/v1/inventory/products/${product.id}/stock-adjustments`)
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .send({ outletId, movementType: 'ADJUSTMENT_OUT', quantityDelta: -3, reason: 'Damaged' });
    expect(issue.status).toBe(201);
    const second = bodyData<{ balance: InventoryBalanceView; movement: StockMovementView }>(issue);
    expect(second.balance.quantityOnHand).toBe(7);
    expect(second.movement.balanceAfter).toBe(7);

    const oversell = await http()
      .post(`/api/v1/inventory/products/${product.id}/stock-adjustments`)
      .set('Origin', harness.origin)
      .set('Cookie', access(owner))
      .send({ outletId, movementType: 'SALE', quantityDelta: -8 });
    expect(oversell.status).toBe(400);
    expect(errorCode(oversell)).toBe('INSUFFICIENT_STOCK');

    const balances = await http()
      .get('/api/v1/inventory/balances')
      .set('Cookie', access(owner));
    expect(bodyData<InventoryBalanceView[]>(balances)[0]?.quantityOnHand).toBe(7);

    const movements = await http()
      .get(`/api/v1/inventory/movements?productId=${product.id}`)
      .set('Cookie', access(owner));
    const history = bodyData<StockMovementView[]>(movements);
    expect(history).toHaveLength(2);
    expect(history.map((movement) => movement.balanceAfter)).toEqual([7, 10]);
  });
});
