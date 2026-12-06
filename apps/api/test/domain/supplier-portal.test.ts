import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, tearDown, UA, type TestContext } from '../helpers.js';
import { makeStaffToken } from '../../src/lib/live.js';
import { Order, OrderEvent, OrderItem, Staff, nowUtc } from '../../src/models.js';
import { FulfillmentRequest, Supplier } from '../../src/supplierModels.js';

let ctx: TestContext;
let aH: Record<string, string>, bH: Record<string, string>, adminH: Record<string, string>;
let reqA = 0, reqB = 0;

beforeAll(async () => {
  ctx = await makeApp();
  const secret = process.env.TOKEN_SECRET!;
  await Staff.create([
    { id: 1, username: 'sup_a', role: 'vendor', active: 1, display_name: 'Supplier A' },
    { id: 2, username: 'sup_b', role: 'vendor', active: 1, display_name: 'Supplier B' },
    { id: 3, username: 'admin', role: 'owner', active: 1, display_name: 'Owner' },
  ]);
  const h = (t: string) => ({ 'user-agent': UA, authorization: 'Bearer ' + t, 'content-type': 'application/json' });
  aH = h(await makeStaffToken(secret, 'sup_a', 'vendor'));
  bH = h(await makeStaffToken(secret, 'sup_b', 'vendor'));
  adminH = h(await makeStaffToken(secret, 'admin', 'owner'));

  await Supplier.create([
    { id: 1, name: 'مورد أ', staff_user: 'sup_a', status: 'active', payment_terms: 'weekly' },
    { id: 2, name: 'مورد ب', staff_user: 'sup_b', status: 'active' },
  ]);
  const now = nowUtc();
  await Order.create([
    { id: 700, code: 'P-SUP-1', status: 'confirmed', governorate: 'القاهرة', customer_name: 'عميل', phone: '01000000000', total: 200, created_at: now },
    { id: 701, code: 'P-SUP-2', status: 'confirmed', governorate: 'الجيزة', customer_name: 'عميل آخر', phone: '01000000001', total: 100, created_at: now },
  ]);
  await OrderItem.create([
    { id: 800, order_id: 700, product_id: 1, name: 'منتج اختبار', qty: 2, price: 100 },
    { id: 801, order_id: 701, product_id: 1, name: 'منتج اختبار', qty: 1, price: 100 },
  ]);
  reqA = 1; reqB = 2;
  await FulfillmentRequest.create([
    {
      id: 1, order_id: 700, supplier_id: 1, status: 'assigned', expected_cost: 120,
      lines: [{ order_item_id: 800, product_id: 1, qty: 2, cost_price: 60, name: 'منتج اختبار' }],
      assigned_at: now, created_at: now,
    },
    {
      id: 2, order_id: 701, supplier_id: 2, status: 'assigned', expected_cost: 90,
      lines: [{ order_item_id: 801, product_id: 1, qty: 1, cost_price: 90, name: 'منتج اختبار' }],
      assigned_at: now, created_at: now,
    },
  ]);
});

afterAll(async () => { await tearDown(ctx); });

const call = (method: string, url: string, headers: Record<string, string>, payload?: unknown) =>
  ctx.app.inject({ method: method as never, url, headers, payload: payload as never });

describe('supplier portal isolation', () => {
  it('shows a supplier only its own requests', async () => {
    const a = await call('GET', '/api/supplier/orders', aH);
    expect(a.statusCode).toBe(200);
    const body = JSON.parse(a.body);
    expect(body.requests.length).toBe(1);
    expect(body.requests[0].id).toBe(reqA);
    expect(body.supplier.id).toBe(1);
    const b = await call('GET', '/api/supplier/orders', bH);
    expect(JSON.parse(b.body).requests[0].id).toBe(reqB);
  });

  it('never leaks the customer name, phone or address', async () => {
    const r = await call('GET', '/api/supplier/orders', aH);
    expect(r.body).not.toContain('01000000000');
    expect(r.body).not.toContain('عميل');
    const lines = await call('GET', `/api/supplier/orders/${reqA}/lines`, aH);
    expect(lines.statusCode).toBe(200);
    expect(lines.body).not.toContain('01000000000');
    expect(lines.body).toContain('القاهرة');
  });

  it('answers 404, not 403, on another supplier request', async () => {
    const r = await call('POST', '/api/supplier/orders', aH, { id: reqB, action: 'accept' });
    expect(r.statusCode).toBe(404);
    const untouched = await FulfillmentRequest.findOne({ id: reqB }).lean();
    expect(untouched!.status).toBe('assigned');
  });

  it('refuses a non-supplier role', async () => {
    const r = await call('GET', '/api/supplier/orders', adminH);
    expect(r.statusCode).toBe(401);
  });
});

describe('supplier portal actions', () => {
  it('accepts, prepares, ships and delivers, and the order follows', async () => {
    const accept = await call('POST', '/api/supplier/orders', aH, { id: reqA, action: 'accept' });
    expect(accept.statusCode).toBe(200);
    expect(JSON.parse(accept.body).status).toBe('accepted');
    expect((await Order.findOne({ id: 700 }).lean())!.status).toBe('confirmed');

    expect((await call('POST', '/api/supplier/orders', aH, { id: reqA, action: 'prepare' })).statusCode).toBe(200);
    expect((await call('POST', '/api/supplier/orders', aH, { id: reqA, action: 'ready' })).statusCode).toBe(200);
    const ship = await call('POST', '/api/supplier/orders', aH, { id: reqA, action: 'ship', tracking_number: 'TRK-1', courier: 'أرامكس' });
    expect(ship.statusCode).toBe(200);
    expect((await Order.findOne({ id: 700 }).lean())!.status).toBe('shipped');
    const deliver = await call('POST', '/api/supplier/orders', aH, { id: reqA, action: 'deliver' });
    expect(deliver.statusCode).toBe(200);
    expect((await Order.findOne({ id: 700 }).lean())!.status).toBe('delivered');

    const events = await OrderEvent.countDocuments({ order_id: 700 });
    expect(events).toBe(5); // accept, prepare, ready, ship, deliver
    const req = await FulfillmentRequest.findOne({ id: reqA }).lean();
    expect(req!.tracking_number).toBe('TRK-1');
    expect(req!.delivered_at).toBeTruthy();
  });

  it('refuses a step out of order', async () => {
    const r = await call('POST', '/api/supplier/orders', bH, { id: reqB, action: 'deliver' });
    expect(r.statusCode).toBe(409);
    expect(JSON.parse(r.body).error).toBe('bad_transition');
  });

  it('sends the order back for reassignment when a supplier reports out of stock', async () => {
    const r = await call('POST', '/api/supplier/orders', bH, { id: reqB, action: 'out_of_stock', reason: 'خلص من المخزن' });
    expect(r.statusCode).toBe(200);
    const order: any = await Order.findOne({ id: 701 }).lean();
    expect(order.lifecycle_state).toBe('assignment_pending');
    expect(order.status).toBe('confirmed');
    const req = await FulfillmentRequest.findOne({ id: reqB }).lean();
    expect(req!.status).toBe('out_of_stock');
    expect(req!.rejection_reason).toBe('خلص من المخزن');
  });

  it('keeps a statement per supplier', async () => {
    const r = await call('GET', '/api/supplier/statement', aH);
    expect(r.statusCode).toBe(200);
    const body = JSON.parse(r.body);
    expect(body.delivered_orders).toBe(1);
    expect(body.delivered_value).toBe(120);
    expect(body.outstanding).toBe(120);
    expect(body.supplier.payment_terms).toBe('weekly');
    const b = JSON.parse((await call('GET', '/api/supplier/statement', bH)).body);
    expect(b.delivered_orders).toBe(0);
  });
});
