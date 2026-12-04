import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, tearDown, UA, type TestContext } from './helpers.js';

let ctx: TestContext;
beforeAll(async () => { ctx = await makeApp(); });
afterAll(async () => { await tearDown(ctx); });

const get = (url: string, headers: Record<string, string> = { 'user-agent': UA }) => ctx.app.inject({ method: 'GET', url, headers });

describe('public API contract (unversioned /api/*, same shapes as the live site)', () => {
  it('301s /checkout to /cart like the live _redirects', async () => {
    const r = await get('/checkout?x=1');
    expect(r.statusCode).toBe(301);
    expect(r.headers.location).toBe('/cart?x=1');
  });

  it('health endpoint answers', async () => {
    const r = await get('/healthz');
    expect(r.statusCode).toBe(200);
    expect(r.json().ok).toBe(true);
  });

  it('GET /api/products returns { products: [...] } with the live field names', async () => {
    const r = await get('/api/products');
    expect(r.statusCode).toBe(200);
    const p = r.json().products[0];
    for (const k of ['id', 'code', 'name', 'price', 'stock', 'image_url', 'variants', 'short_description']) expect(p).toHaveProperty(k);
  });

  it('products carry the English name and description next to the Arabic ones', async () => {
    const p = (await get('/api/products')).json().products[0];
    expect(p).toHaveProperty('name_en');
    expect(p).toHaveProperty('desc_en');
    expect(typeof p.name_en).toBe('string');
    expect(String(p.name_en).trim().length).toBeGreaterThan(0);
  });

  it('GET /api/settings and /api/shipping have the live keys', async () => {
    const s = (await get('/api/settings')).json();
    for (const k of ['announcement', 'contact_phone', 'free_shipping_over']) expect(s).toHaveProperty(k);
    const sh = (await get('/api/shipping')).json();
    expect(Array.isArray(sh.fees) || typeof sh.fees === 'object').toBe(true);
  });

  it('blocks scraper user agents on catalogue reads', async () => {
    const r = await get('/api/products', { 'user-agent': 'python-requests/2.31' });
    expect(r.statusCode).toBe(403);
  });

  it('unknown API paths return the bare 404', async () => {
    const r = await get('/api/nope');
    expect(r.statusCode).toBe(404);
    expect(r.body).toBe('Not Found');
  });
});

describe('checkout', () => {
  const order = (over: Record<string, unknown> = {}) => ctx.app.inject({
    method: 'POST', url: '/api/orders', headers: { 'user-agent': UA, 'content-type': 'application/json' },
    payload: { customer_name: 'عميل تجريبي', phone: '01000000009', governorate: 'القاهرة', address: 'شارع تجريبي 1', items: [{ product_id: 1, qty: 2 }], payment_method: 'cod', t: 99999, ...over },
  });

  it('creates a COD order with code P-YYYYMMDD-XXXX and a 22-char track token', async () => {
    const r = await order();
    expect(r.statusCode).toBe(201);
    const d = r.json();
    expect(d.code).toMatch(/^P-\d{8}-\d{4}$/);
    expect(d.track_token).toHaveLength(22);
    expect(d.total).toBe(250);
    expect(d.shipping_fee).toBe(50);
    expect(d.payment.method).toBe('cod');
  });

  it('tracks the order by token', async () => {
    const d = (await order({ phone: '01000000010' })).json();
    const t = await get('/api/track?t=' + d.track_token);
    expect(t.statusCode).toBe(200);
    expect(JSON.stringify(t.json())).toContain(d.code);
  });

  it('rejects bad phone, missing items and unknown products', async () => {
    expect((await order({ phone: '123' })).statusCode).toBe(400);
    expect((await order({ items: [] })).statusCode).toBe(400);
    expect((await order({ items: [{ product_id: 999, qty: 1 }] })).statusCode).toBe(400);
    for (const q of [-3, 0, 2.5, 21, 'x', null]) expect((await order({ phone: '01000000012', items: [{ product_id: 1, qty: q }] })).json().error).toBe('bad_quantity');
  });

  it('refuses more than the available stock', async () => {
    const r = await order({ phone: '01000000011', items: [{ product_id: 1, qty: 20 }] });
    expect(r.statusCode).toBe(400);
  });
});

describe('admin', () => {
  it('rejects unauthenticated admin calls', async () => {
    const r = await ctx.app.inject({ method: 'GET', url: '/api/admin/orders', headers: { 'user-agent': UA } });
    expect([401, 403]).toContain(r.statusCode);
  });
});
