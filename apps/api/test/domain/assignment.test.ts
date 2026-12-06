import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, tearDown, type TestContext } from '../helpers.js';
import { SupplierAssignmentService, RELIABILITY_FLOOR } from '../../src/application/SupplierAssignmentService.js';
import { FulfillmentRequest, Supplier, SupplierProduct } from '../../src/supplierModels.js';
import { Order, OrderEvent, OrderItem, VendorSubOrder, nextId, nowUtc } from '../../src/models.js';

let ctx: TestContext;
const svc = new SupplierAssignmentService();

beforeAll(async () => {
  ctx = await makeApp();
  // Two suppliers: one reliable primary, one cheap but unreliable, one blocked.
  await Supplier.create([
    { id: 1, name: 'مورد القاهرة', status: 'active', coverage: ['القاهرة'], reliability: 95, avg_prep_hours: 12 },
    { id: 2, name: 'مورد رخيص', status: 'active', coverage: [], reliability: 20, avg_prep_hours: 48 },
    { id: 3, name: 'مورد موقوف', status: 'blocked', coverage: [], reliability: 99, avg_prep_hours: 6 },
    { id: 4, name: 'مورد الجيزة', status: 'active', coverage: ['القاهرة', 'الجيزة'], reliability: 80, avg_prep_hours: 24 },
  ]);
  await SupplierProduct.create([
    { id: 1, supplier_id: 1, product_id: 1, variant_id: null, cost_price: 60, availability: 'available', is_primary: 1, prep_hours: 12 },
    { id: 2, supplier_id: 2, product_id: 1, variant_id: null, cost_price: 30, availability: 'available', is_primary: 0, prep_hours: 48 },
    { id: 3, supplier_id: 3, product_id: 1, variant_id: null, cost_price: 25, availability: 'available', is_primary: 0, prep_hours: 6 },
    { id: 4, supplier_id: 4, product_id: 2, variant_id: null, cost_price: 90, availability: 'available', is_primary: 1, prep_hours: 24 },
  ]);
  const now = nowUtc();
  await Order.create([
    { id: 1, code: 'P-TEST-1', status: 'confirmed', governorate: 'القاهرة', total: 200, created_at: now },
    { id: 2, code: 'P-TEST-2', status: 'new', governorate: 'القاهرة', total: 200, created_at: now },
    { id: 3, code: 'P-TEST-3', status: 'confirmed', governorate: 'القاهرة', total: 300, created_at: now },
    { id: 4, code: 'P-TEST-4', status: 'confirmed', governorate: 'القاهرة', total: 300, created_at: now },
  ]);
  await OrderItem.create([
    { id: 1, order_id: 1, product_id: 1, name: 'منتج اختبار', qty: 2, price: 100 },
    { id: 2, order_id: 2, product_id: 1, name: 'منتج اختبار', qty: 1, price: 100 },
    { id: 3, order_id: 3, product_id: 1, name: 'منتج اختبار', qty: 1, price: 100 },
    { id: 4, order_id: 3, product_id: 2, name: 'منتج ثانٍ', qty: 2, price: 100 },
    { id: 5, order_id: 4, product_id: 99, name: 'منتج بلا مورد', qty: 1, price: 100 },
  ]);
});

afterAll(async () => { await tearDown(ctx); });

describe('supplier candidates', () => {
  it('ranks the reliable supplier above the cheaper unreliable one', async () => {
    const list = await svc.candidates(1, null, 'القاهرة');
    expect(list.length).toBeGreaterThan(0);
    expect(list[0].supplier_id).toBe(1);
    expect(list.map((c) => c.supplier_id)).not.toContain(3); // blocked
    const cheap = list.find((c) => c.supplier_id === 2);
    expect(cheap && cheap.reliability).toBeLessThan(RELIABILITY_FLOOR);
    expect(list[0].cost_price).toBeGreaterThan(cheap!.cost_price);
  });

  it('drops a supplier that does not cover the governorate', async () => {
    const list = await svc.candidates(1, null, 'الجيزة');
    expect(list.map((c) => c.supplier_id)).not.toContain(1);
    // supplier 2 covers everywhere, so it is the only option outside Cairo
    const gizaList = await svc.candidates(1, null, 'الجيزة');
    expect(gizaList.map((c) => c.supplier_id)).toEqual([2]);
  });
});

describe('assignment plan', () => {
  it('keeps a single-supplier order as one group', async () => {
    const plan = await svc.plan(1);
    expect(plan!.groups.length).toBe(1);
    expect(plan!.split).toBe(false);
    expect(plan!.groups[0].expected_cost).toBe(120); // 60 x 2
  });

  it('marks an order that needs two suppliers as a split shipment', async () => {
    const plan = await svc.plan(3);
    expect(plan!.split).toBe(true);
    expect(plan!.groups.length).toBe(2);
    const total = plan!.groups.reduce((t, g) => t + g.expected_cost, 0);
    expect(total).toBe(60 + 180);
  });

  it('reports a line no supplier can ship instead of guessing', async () => {
    const plan = await svc.plan(4);
    expect(plan!.unassignable.length).toBe(1);
    expect(plan!.unassignable[0].product_id).toBe(99);
  });
});

describe('assignment', () => {
  it('refuses an order the customer has not confirmed', async () => {
    const r = await svc.assign(2, 'admin');
    expect(r.status).toBe(409);
    expect((r.body as { error: string }).error).toBe('not_assignable');
    expect(await FulfillmentRequest.countDocuments({ order_id: 2 })).toBe(0);
  });

  it('creates one fulfillment request per supplier, mirrors the vendor sub-order and logs it', async () => {
    const r = await svc.assign(3, 'admin');
    expect(r.status).toBe(200);
    const body = r.body as { split: boolean; requests: number[] };
    expect(body.split).toBe(true);
    expect(body.requests.length).toBe(2);
    const reqs: any[] = await FulfillmentRequest.find({ order_id: 3 }).lean();
    expect(reqs.length).toBe(2);
    expect(reqs.every((x) => x.status === 'assigned')).toBe(true);
    expect(reqs.reduce((t, x) => t + x.expected_cost, 0)).toBe(240);
    const subs = await VendorSubOrder.countDocuments({ order_id: 3 });
    expect(subs).toBe(2);
    const events: any[] = await OrderEvent.find({ order_id: 3, kind: 'assign' }).lean();
    expect(events.length).toBe(1);
    expect(events[0].by).toBe('admin');
    const order: any = await Order.findOne({ id: 3 }).lean();
    expect(order.lifecycle_state).toBe('assigned');
  });

  it('does not create a second request when the order is assigned twice', async () => {
    const again = await svc.assign(3, 'admin');
    expect(again.status).toBe(200);
    expect(await FulfillmentRequest.countDocuments({ order_id: 3 })).toBe(2);
  });
});

describe('model defaults', () => {
  it('gives a new supplier product a safe default availability', async () => {
    const row = await SupplierProduct.create({ id: await nextId('supplier_products'), supplier_id: 1, product_id: 7 });
    expect(row.availability).toBe('confirmation_required');
    expect(row.cost_price).toBe(0);
  });
});
