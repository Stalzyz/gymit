import type {
  InventoryBalanceView,
  Outlet,
  RetailProductView,
  StockMovementView,
} from '@gym-saas/types';
import { messageOf, serverApi } from '../../../lib/api';
import InventoryManager from './inventory-manager';

export const dynamic = 'force-dynamic';

export default async function InventoryPage() {
  const api = await serverApi();
  let products: RetailProductView[] = [];
  let balances: InventoryBalanceView[] = [];
  let movements: StockMovementView[] = [];
  let outlets: Outlet[] = [];
  let error: string | null = null;

  try {
    [products, balances, movements, outlets] = await Promise.all([
      api.inventory.products(),
      api.inventory.balances(),
      api.inventory.movements(),
      api.outlets.list(),
    ]);
  } catch (cause) {
    error = messageOf(cause);
  }

  return (
    <InventoryManager
      initialProducts={products}
      initialBalances={balances}
      initialMovements={movements}
      outlets={outlets.map((outlet) => ({ id: outlet.id, name: outlet.name }))}
      initialError={error}
    />
  );
}
