import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, tearDown, UA, type TestContext } from './helpers.js';
import { makeStaffToken } from '../src/lib/live.js';
import { Affiliate, AffOrder, Order, OrderItem, Staff } from '../src/models.js';

let ctx: TestContext;
let owner: Record<string, string>, vendor: Record<string, string>;
beforeAll(async () => {
  ctx = await makeApp();
  const secret = process.env.ADMIN_PASSWORD!;
  await Staff.create([
    { id: 1, username: 'admin', role: 'owner', active: 1, display_name: 'Owner' },
    { id: 2, username: 'shop1', role: 'vendor', active: 1, display_name: 'Shop One', commission_pct: 10 },
  ]);
  owner = { 'user-agent': UA, authorization: 'Bearer ' + (await makeStaffToken(secret, 'admin', 'owner')), 'content-type': 'application/json' };
  vendor = { 'user-agent': UA, authorization: 'Bearer ' + (await makeStaffToken(secret, 'shop1', 'vendor')), 'content-type': 'application/json' };
});
afterAll(async () => { await tearDown(ctx); });
const call = (method: any, url: string, headers: Record<string, string>, payload?: unknown) => ctx.app.inject({ method, url, headers, payload: payload as any });

describe('admin endpoints are owner-only', () => {
  for (const url of ['/api/admin/approvals', '/api/admin/affiliates', '/api/admin/aff-orders', '/api/admin/aff-payouts', '/api/admin/vendors', '/api/admin/expenses', '/api/admin/expenses/allocation', '/api/admin/expenses/costs', '/api/admin/expenses/dashboard']) {
    it(`${url}: 401 without a token, 401 for a vendor`, async () => {
      expect((await call('GET', url, { 'user-agent': UA })).statusCode).toBe(401);
      expect((await call('GET', url, vendor)).statusCode).toBe(401);
    });
  }
});

describe('affiliates and payouts', () => {
  it('lists, pays only approved commission over the minimum, and refuses deleting a paid affiliate', async () => {
    await Affiliate.create({ id: 1, name: 'A', phone: '01000000001', code: 'AAA', status: 'active', wallet_type: 'vodafone_cash', wallet_number: '010', created_at: '2026-01-01 00:00:00' });
    await AffOrder.create({ id: 1, affiliate_id: 1, order_id: 1, base_amount: 2000, rate: 10, amount: 200, status: 'approved', created_at: '2026-01-01 00:00:00' });
    const list = (await call('GET', '/api/admin/affiliates', owner)).json();
    expect(list.affiliates[0]).toMatchObject({ code: 'AAA', approved: 200 });
    const pay = (await call('GET', '/api/admin/aff-payouts', owner)).json();
    expect(pay.payable[0].amount).toBe(200);
    expect((await call('POST', '/api/admin/aff-payouts', owner, { affiliate_id: 1, method: 'instapay' })).statusCode).toBe(400);
    expect((await call('POST', '/api/admin/aff-payouts', owner, { affiliate_id: 1, method: 'instapay', reference: 'REF1' })).json()).toMatchObject({ ok: true, amount: 200 });
    expect((await call('GET', '/api/admin/aff-payouts', owner)).json().past).toHaveLength(1);
    expect((await call('DELETE', '/api/admin/affiliates?id=1', owner)).statusCode).toBe(400);
    const csv = await call('GET', '/api/admin/aff-payouts?export=1', owner);
    expect(csv.headers['content-type']).toContain('text/csv');
  });
});

describe('vendors', () => {
  it('computes commission and net payable from delivered sales, then records a settlement', async () => {
    await Order.create({ id: 501, code: 'P-20260101-0001', status: 'delivered', created_at: '2026-01-01 10:00:00', total: 100 });
    await OrderItem.create({ id: 901, order_id: 501, product_id: 1, qty: 2, price: 100, name: 'x' });
    await (await import('../src/models.js')).Product.updateOne({ id: 1 }, { $set: { vendor: 'shop1' } });
    const v = (await call('GET', '/api/admin/vendors', owner)).json().vendors[0];
    expect(v).toMatchObject({ username: 'shop1', delivered_sales: 200, commission_due: 20, net_payable: 180 });
    expect((await call('POST', '/api/admin/vendors', owner, { vendor: 'shop1', amount: 50 })).statusCode).toBe(201);
    expect((await call('GET', '/api/admin/vendors', owner)).json().vendors[0].net_payable).toBe(130);
    const stats = (await call('GET', '/api/vendor/stats', vendor)).json();
    expect(stats).toMatchObject({ gross_delivered: 200, net_payable: 130 });
    expect((await call('GET', '/api/vendor/stats', owner)).statusCode).toBe(401);
  });
});

describe('expenses', () => {
  it('adds a category and an expense, normalizes to monthly, and rejects bad input', async () => {
    expect((await call('POST', '/api/admin/expenses', owner, { name: '', amount: 5 })).statusCode).toBe(400);
    expect((await call('POST', '/api/admin/expenses', owner, { category_op: 'add', name: 'شحن', allocation_method: 'per_order' })).statusCode).toBe(200);
    expect((await call('POST', '/api/admin/expenses', owner, { name: 'إيجار', category: 'شحن', amount: 1200, frequency: 'yearly' })).json().ok).toBe(true);
    const d = (await call('GET', '/api/admin/expenses', owner)).json();
    expect(d.totals.monthly_total).toBe(100);
    expect(d.expenses[0].category_name).toBe('شحن');
  });
});

describe('exports', () => {
  it('returns an Arabic-safe CSV with a BOM and refuses unknown types', async () => {
    const r = await call('GET', '/api/admin/exports?type=orders', owner);
    expect(r.statusCode).toBe(200);
    expect(r.body.charCodeAt(0)).toBe(0xfeff);
    expect((await call('GET', '/api/admin/exports?type=nope', owner)).statusCode).toBe(400);
  });
});

describe('product import safety', () => {
  it('refuses private or non-https image URLs', async () => {
    for (const url of ['http://example.com/a.png', 'https://127.0.0.1/a.png', 'https://localhost/a.png']) {
      expect((await call('POST', '/api/admin/product-import', owner, { action: 'image', url })).statusCode).toBe(400);
    }
  });
  it('telegram pull stays disabled like live', async () => {
    expect((await call('POST', '/api/admin/telegram/pull', owner, {})).statusCode).toBe(410);
  });
});

describe('API docs', () => {
  it('serves an OpenAPI document that lists the registered routes', async () => {
    const r = await call('GET', '/api/openapi.json', { 'user-agent': UA });
    expect(r.statusCode).toBe(200);
    const spec = r.json();
    expect(spec.openapi).toBe('3.0.3');
    expect(spec.paths['/api/products']).toHaveProperty('get');
    expect(spec.paths['/api/admin/vendors'].get.security).toBeTruthy();
    expect((await call('GET', '/api/docs', { 'user-agent': UA })).headers['content-type']).toContain('text/html');
  });
  it('sets security headers', async () => {
    const h = (await call('GET', '/healthz', { 'user-agent': UA })).headers;
    expect(h['x-content-type-options']).toBe('nosniff');
    expect(h['permissions-policy']).toBeTruthy();
  });
});

describe('bodyless requests with a JSON content type (what the admin UI sends)', () => {
  it('deletes a coupon with an empty JSON body, and still rejects malformed JSON', async () => {
    expect((await call('POST', '/api/admin/coupons', owner, { code: 'EMPTYBODY', kind: 'percent', value: 5 })).statusCode).toBe(201);
    expect((await call('DELETE', '/api/admin/coupons?code=EMPTYBODY', owner)).statusCode).toBe(200);
    const bad = await ctx.app.inject({ method: 'POST', url: '/api/admin/coupons', headers: owner, payload: '{nope' });
    expect(bad.statusCode).toBe(400);
  });
});
