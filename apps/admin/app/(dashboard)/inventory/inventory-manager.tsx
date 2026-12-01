'use client';

import { createApiClient, type ApiClient } from '@gym-saas/api-client';
import type {
  InventoryBalanceView,
  RetailProductView,
  StockMovementType,
  StockMovementView,
} from '@gym-saas/types';
import { useMemo, useState, type FormEvent } from 'react';
import { EmptyState, ErrorState } from '../../../components/state-views';

const fieldClass = 'mt-1 w-full rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm text-slate-100';
const buttonClass = 'rounded-lg border border-accent px-3 py-2 text-sm text-accent hover:bg-accent/10 transition';
const ghostClass = 'rounded-lg border border-white/10 px-3 py-2 text-sm text-slate-300 hover:border-white/20';

type InventoryManagerProps = {
  initialProducts: RetailProductView[];
  initialBalances: InventoryBalanceView[];
  initialMovements: StockMovementView[];
  outlets: Array<{ id: string; name: string }>;
  initialError: string | null;
};

const MOVEMENT_TYPES: StockMovementType[] = [
  'OPENING',
  'PURCHASE',
  'ADJUSTMENT_IN',
  'ADJUSTMENT_OUT',
  'DAMAGE',
  'RETURN',
];

export default function InventoryManager({
  initialProducts,
  initialBalances,
  initialMovements,
  outlets,
  initialError,
}: InventoryManagerProps) {
  const api = useMemo<ApiClient>(() => createApiClient({ baseUrl: '' }), []);
  const [products, setProducts] = useState(initialProducts);
  const [balances, setBalances] = useState(initialBalances);
  const [movements, setMovements] = useState(initialMovements);
  const [error, setError] = useState(initialError);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [productForm, setProductForm] = useState({
    sku: '',
    name: '',
    category: '',
    unitType: 'PIECE',
    hsnCode: '',
    salePrice: '',
    costPrice: '',
    taxRate: '0',
    lowStockThreshold: '0',
  });
  const [stockForm, setStockForm] = useState({
    productId: initialProducts[0]?.id ?? '',
    outletId: outlets[0]?.id ?? '',
    movementType: 'PURCHASE' as StockMovementType,
    quantityDelta: '1',
    reason: '',
  });

  const outletName = (id: string): string => outlets.find((outlet) => outlet.id === id)?.name ?? 'Unknown outlet';
  const productLabel = (id: string): string =>
    products.find((product) => product.id === id)?.name ?? balances.find((balance) => balance.productId === id)?.product?.name ?? id;

  const refresh = async (): Promise<void> => {
    const [nextProducts, nextBalances, nextMovements] = await Promise.all([
      api.inventory.products(),
      api.inventory.balances(),
      api.inventory.movements(),
    ]);
    setProducts(nextProducts);
    setBalances(nextBalances);
    setMovements(nextMovements);
  };

  const run = async (action: () => Promise<void>, success: string): Promise<void> => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await action();
      setNotice(success);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Inventory request failed');
    } finally {
      setBusy(false);
    }
  };

  const createProduct = (event: FormEvent): void => {
    event.preventDefault();
    void run(async () => {
      await api.inventory.createProduct({
        sku: productForm.sku,
        name: productForm.name,
        ...(productForm.category ? { category: productForm.category } : {}),
        unitType: productForm.unitType,
        ...(productForm.hsnCode ? { hsnCode: productForm.hsnCode } : {}),
        salePrice: productForm.salePrice,
        ...(productForm.costPrice ? { costPrice: productForm.costPrice } : {}),
        taxRate: productForm.taxRate,
        lowStockThreshold: Number(productForm.lowStockThreshold),
      });
      await refresh();
      setProductForm({
        sku: '',
        name: '',
        category: '',
        unitType: 'PIECE',
        hsnCode: '',
        salePrice: '',
        costPrice: '',
        taxRate: '0',
        lowStockThreshold: '0',
      });
    }, 'Product created.');
  };

  const adjustStock = (event: FormEvent): void => {
    event.preventDefault();
    void run(async () => {
      if (!stockForm.productId || !stockForm.outletId) {
        throw new Error('Choose a product and outlet.');
      }
      await api.inventory.adjustStock(stockForm.productId, {
        outletId: stockForm.outletId,
        movementType: stockForm.movementType,
        quantityDelta: Number(stockForm.quantityDelta),
        ...(stockForm.reason ? { reason: stockForm.reason } : {}),
      });
      await refresh();
      setStockForm((current) => ({ ...current, quantityDelta: '1', reason: '' }));
    }, 'Stock movement recorded.');
  };

  const archive = (id: string): void => {
    void run(async () => {
      await api.inventory.archiveProduct(id);
      await refresh();
    }, 'Product archived. History is preserved.');
  };

  return (
    <section className="space-y-6 rounded-2xl border border-white/10 bg-panel p-6">
      <div>
        <h2 className="text-xl font-medium">Inventory</h2>
        <p className="mt-1 text-sm text-slate-400">
          Products are catalogued once per organization. Stock is held per outlet, and every
          adjustment writes an append-only movement record.
        </p>
      </div>
      {error ? <ErrorState message={error} /> : null}
      {notice ? <p className="rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-300">{notice}</p> : null}

      <div className="grid gap-6 lg:grid-cols-2">
        <form className="space-y-3 rounded-xl border border-white/10 p-4" onSubmit={createProduct}>
          <h3 className="text-sm font-medium text-accent">New product</h3>
          <label className="block text-sm text-slate-300">SKU<input required className={fieldClass} value={productForm.sku} onChange={(event) => setProductForm({ ...productForm, sku: event.target.value })} /></label>
          <label className="block text-sm text-slate-300">Name<input required className={fieldClass} value={productForm.name} onChange={(event) => setProductForm({ ...productForm, name: event.target.value })} /></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm text-slate-300">Category<input className={fieldClass} value={productForm.category} onChange={(event) => setProductForm({ ...productForm, category: event.target.value })} /></label>
            <label className="block text-sm text-slate-300">Unit
              <select className={fieldClass} value={productForm.unitType} onChange={(event) => setProductForm({ ...productForm, unitType: event.target.value })}>
                {['PIECE', 'BOX', 'KG', 'LITRE', 'SACHET', 'BOTTLE', 'SERVICE'].map((unit) => <option key={unit}>{unit}</option>)}
              </select>
            </label>
            <label className="block text-sm text-slate-300">HSN / SAC<input className={fieldClass} value={productForm.hsnCode} onChange={(event) => setProductForm({ ...productForm, hsnCode: event.target.value })} /></label>
            <label className="block text-sm text-slate-300">Low stock alert<input type="number" min="0" className={fieldClass} value={productForm.lowStockThreshold} onChange={(event) => setProductForm({ ...productForm, lowStockThreshold: event.target.value })} /></label>
            <label className="block text-sm text-slate-300">Sale price<input required inputMode="decimal" className={fieldClass} value={productForm.salePrice} onChange={(event) => setProductForm({ ...productForm, salePrice: event.target.value })} /></label>
            <label className="block text-sm text-slate-300">Cost price<input inputMode="decimal" className={fieldClass} value={productForm.costPrice} onChange={(event) => setProductForm({ ...productForm, costPrice: event.target.value })} /></label>
            <label className="block text-sm text-slate-300">Tax rate %<input required inputMode="decimal" className={fieldClass} value={productForm.taxRate} onChange={(event) => setProductForm({ ...productForm, taxRate: event.target.value })} /></label>
          </div>
          <button className={buttonClass} type="submit" disabled={busy}>Create product</button>
        </form>

        <form className="space-y-3 rounded-xl border border-white/10 p-4" onSubmit={adjustStock}>
          <h3 className="text-sm font-medium text-accent">Record stock movement</h3>
          <label className="block text-sm text-slate-300">Product
            <select className={fieldClass} value={stockForm.productId} onChange={(event) => setStockForm({ ...stockForm, productId: event.target.value })}>
              {products.filter((product) => product.status === 'ACTIVE').map((product) => (
                <option key={product.id} value={product.id}>{product.sku} · {product.name}</option>
              ))}
            </select>
          </label>
          <label className="block text-sm text-slate-300">Outlet
            <select className={fieldClass} value={stockForm.outletId} onChange={(event) => setStockForm({ ...stockForm, outletId: event.target.value })}>
              {outlets.map((outlet) => <option key={outlet.id} value={outlet.id}>{outlet.name}</option>)}
            </select>
          </label>
          <label className="block text-sm text-slate-300">Movement type
            <select className={fieldClass} value={stockForm.movementType} onChange={(event) => setStockForm({ ...stockForm, movementType: event.target.value as StockMovementType })}>
              {MOVEMENT_TYPES.map((type) => <option key={type}>{type}</option>)}
            </select>
          </label>
          <label className="block text-sm text-slate-300">Quantity delta (negative for outgoing)<input type="number" required className={fieldClass} value={stockForm.quantityDelta} onChange={(event) => setStockForm({ ...stockForm, quantityDelta: event.target.value })} /></label>
          <label className="block text-sm text-slate-300">Reason (optional)<input className={fieldClass} value={stockForm.reason} onChange={(event) => setStockForm({ ...stockForm, reason: event.target.value })} /></label>
          <button className={buttonClass} type="submit" disabled={busy}>Record movement</button>
        </form>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="text-slate-400">
            <tr>
              <th className="py-2">Product</th>
              <th>SKU</th>
              <th>Price</th>
              <th>Tax</th>
              <th>Stock by outlet</th>
              <th>Status</th>
              <th aria-label="Actions" />
            </tr>
          </thead>
          <tbody>
            {products.map((product) => (
              <tr key={product.id} className="border-t border-white/5 align-top">
                <td className="py-3">{product.name}</td>
                <td className="font-mono text-xs text-accent">{product.sku}</td>
                <td>{product.salePrice}</td>
                <td>{product.taxRate}%</td>
                <td>
                  {product.balances.length === 0 ? '—' : product.balances.map((balance) => (
                    <span key={balance.id} className="mr-3 whitespace-nowrap text-slate-300">
                      {outletName(balance.outletId)}: {balance.availableQuantity}
                    </span>
                  ))}
                </td>
                <td className="text-xs text-slate-400">{product.status}</td>
                <td>
                  {product.status === 'ACTIVE' ? (
                    <button className="text-xs text-rose-300" type="button" disabled={busy} onClick={() => archive(product.id)}>Archive</button>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!error && products.length === 0 ? <div className="mt-4"><EmptyState message="No products yet. Create the first catalog item above." /></div> : null}
      </div>

      <div>
        <h3 className="text-sm font-medium text-accent">Stock movement history</h3>
        {movements.length === 0 ? (
          <div className="mt-3"><EmptyState message="No stock movements recorded yet." /></div>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[720px] text-left text-sm">
              <thead className="text-slate-400">
                <tr>
                  <th className="py-2">When</th>
                  <th>Product</th>
                  <th>Outlet</th>
                  <th>Type</th>
                  <th>Delta</th>
                  <th>Balance after</th>
                  <th>Reason</th>
                </tr>
              </thead>
              <tbody>
                {movements.map((movement) => (
                  <tr key={movement.id} className="border-t border-white/5">
                    <td className="py-2 text-xs text-slate-400">{new Date(movement.createdAt).toLocaleString()}</td>
                    <td>{productLabel(movement.productId)}</td>
                    <td>{outletName(movement.outletId)}</td>
                    <td className="font-mono text-xs">{movement.movementType}</td>
                    <td className={movement.quantityDelta > 0 ? 'text-emerald-300' : 'text-rose-300'}>{movement.quantityDelta}</td>
                    <td>{movement.balanceAfter}</td>
                    <td>{movement.reason ?? '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
      <button className={ghostClass} type="button" disabled={busy} onClick={() => void run(refresh, 'Inventory refreshed.')}>Refresh</button>
    </section>
  );
}
