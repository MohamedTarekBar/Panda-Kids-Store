import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, tearDown, type TestContext } from '../helpers.js';
import { SupplierSettlementService } from '../../src/application/SupplierSettlementService.js';
import { FulfillmentRequest, Supplier, SupplierInvoice } from '../../src/supplierModels.js';
import { nowUtc } from '../../src/models.js';

let ctx: TestContext;
const svc = new SupplierSettlementService();

beforeAll(async () => {
  ctx = await makeApp();
  await Supplier.create({ id: 1, name: 'مورد أ', status: 'active', payment_terms: 'weekly' });
  const now = nowUtc();
  await FulfillmentRequest.create([
    { id: 1, order_id: 10, supplier_id: 1, status: 'delivered', expected_cost: 120, supplier_shipping_cost: 20, delivered_at: now, created_at: now },
    { id: 2, order_id: 11, supplier_id: 1, status: 'delivered', expected_cost: 80, supplier_shipping_cost: 0, delivered_at: now, created_at: now },
    { id: 3, order_id: 12, supplier_id: 1, status: 'shipped', expected_cost: 50, created_at: now },
    { id: 4, order_id: 13, supplier_id: 1, status: 'out_of_stock', expected_cost: 90, created_at: now },
    { id: 5, order_id: 14, supplier_id: 1, status: 'preparing', expected_cost: 30, created_at: now },
  ]);
});

afterAll(async () => { await tearDown(ctx); });

describe('supplier settlement', () => {
  it('counts only delivered work as owed, and shows work in progress separately', async () => {
    const s = await svc.statement(1);
    expect(s!.delivered.length).toBe(2);
    expect(s!.delivered_total).toBe(220); // 120+20 and 80
    expect(s!.in_progress.orders).toBe(2); // shipped + preparing, not the out-of-stock one
    expect(s!.in_progress.value).toBe(80);
    expect(s!.outstanding).toBe(220);
  });

  it('invoices a period once and refuses a second invoice for it', async () => {
    const first = await svc.createInvoice(1, null, null, 'admin');
    expect(first.status).toBe(200);
    const body = first.body as { id: number; amount: number };
    expect(body.amount).toBe(220);
    const again = await svc.createInvoice(1, null, null, 'admin');
    expect(again.status).toBe(409);
    expect((again.body as { error: string }).error).toBe('already_invoiced');
    const inv = await SupplierInvoice.findOne({ id: body.id }).lean();
    expect(inv!.status).toBe('open');
    expect(inv!.paid_amount).toBe(0);
  });

  it('records a partial payment, then refuses to overpay', async () => {
    const inv = await SupplierInvoice.findOne({ supplier_id: 1 }).lean();
    const partial = await svc.recordPayment(inv!.id, 100, 'finance');
    expect(partial.status).toBe(200);
    expect((partial.body as { status: string }).status).toBe('partial');
    const over = await svc.recordPayment(inv!.id, 500, 'finance');
    expect(over.status).toBe(409);
    expect((over.body as { remaining: number }).remaining).toBe(120);
    const rest = await svc.recordPayment(inv!.id, 120, 'finance');
    expect((rest.body as { status: string }).status).toBe('paid');
    const s = await svc.statement(1);
    expect(s!.paid).toBe(220);
    expect(s!.outstanding).toBe(0);
  });

  it('refuses to invoice a period with nothing delivered', async () => {
    await Supplier.create({ id: 2, name: 'مورد ب', status: 'active' });
    const r = await svc.createInvoice(2, null, null, 'admin');
    expect(r.status).toBe(409);
    expect((r.body as { error: string }).error).toBe('nothing_delivered_in_period');
  });

  it('returns null for an unknown supplier', async () => {
    expect(await svc.statement(99)).toBe(null);
    expect((await svc.createInvoice(99, null, null, 'admin')).status).toBe(404);
  });
});
