import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { makeApp, tearDown, UA, type TestContext } from './helpers.js';
import { Order, OrderItem, Product, SocialUser, Shipping, Setting } from '../src/models.js';
import { makeSocToken } from '../src/lib/auth.js';
import { safeNext } from '../../frontend/src/app/lib/next.js';

let ctx: TestContext; let n = 0;
beforeAll(async () => { ctx = await makeApp(); await Product.updateOne({ id: 1 }, { $set: { stock: null } }); });
afterAll(async () => { await tearDown(ctx); });
const H = { 'user-agent': UA, 'content-type': 'application/json' };
const order = (over: any = {}, items: any[] = [{ product_id: 1, qty: 1 }]) => {
  n++; return ctx.app.inject({ method: 'POST', url: '/api/orders', headers: H, payload: { customer_name: 'اختبار', phone: '0111000' + String(1000 + n), governorate: 'القاهرة', address: 'شارع الاختبار 1', items, device_id: 'dv' + n, ...over } });
};

describe('boundary values and equivalence classes', () => {
  it('quantity: 0 and 21 rejected, 1 and 20 accepted', async () => {
    expect((await order({}, [{ product_id: 1, qty: 0 }])).statusCode).toBe(400);
    expect((await order({}, [{ product_id: 1, qty: 21 }])).statusCode).toBe(400);
    expect((await order({}, [{ product_id: 1, qty: 1.5 }])).statusCode).toBe(400);
    expect((await order({}, [{ product_id: 1, qty: 1 }])).statusCode).toBe(201);
    expect((await order({}, [{ product_id: 1, qty: 20 }])).statusCode).toBe(201);
  });
  it('phone: Arabic and Persian digits and +20 accepted; short, long, wrong prefix rejected', async () => {
    expect((await order({ phone: '٠١١١٠٠٠٢٠٠١' })).statusCode).toBe(201);
    expect((await order({ phone: '۰۱۱۱۰۰۰۲۰۰۲' })).statusCode).toBe(201);
    expect((await order({ phone: '+201110002003' })).statusCode).toBe(201);
    for (const bad of ['0111000', '01110002004999', '0211000200', 'abcdefghijk', '']) expect((await order({ phone: bad })).statusCode).toBe(400);
  });
  it('required fields and wrong types', async () => {
    expect((await order({ customer_name: '' })).statusCode).toBe(400);
    expect((await order({ governorate: '' })).statusCode).toBe(400);
    expect((await order({ address: '' })).statusCode).toBe(400);
    expect((await order({}, [])).statusCode).toBe(400);
    expect((await order({ customer_name: { $ne: 1 } })).statusCode).toBeGreaterThanOrEqual(400);
    expect((await order({}, [{ product_id: 'x', qty: 1 }])).statusCode).toBe(400);
  });
  it('very long inputs are cut, not stored whole', async () => {
    const r = await order({ customer_name: 'ا'.repeat(500), address: 'ب'.repeat(2000), notes: 'ج'.repeat(5000) });
    expect(r.statusCode).toBe(201);
    const o: any = await Order.findOne({ code: r.json().code }).lean();
    expect(o.customer_name.length).toBeLessThanOrEqual(100); expect(o.address.length).toBeLessThanOrEqual(300); expect((o.notes || '').length).toBeLessThanOrEqual(500);
  });
  it('malformed JSON gets a clean 400', async () => {
    const r = await ctx.app.inject({ method: 'POST', url: '/api/orders', headers: H, payload: '{bad' });
    expect(r.statusCode).toBe(400);
  });
});

describe('price and shipping calculation', () => {
  it('server prices the order; a client-sent total or price cannot change it', async () => {
    const r = await order({ expected_total: 1, price: 1, total: 1 }, [{ product_id: 1, qty: 2, price: 1 }]);
    expect(r.statusCode).toBe(409); expect(r.json().error).toBe('total_changed');
    const ok = await order({}, [{ product_id: 1, qty: 2, price: 1 }]);
    expect(ok.json().total).toBe(2 * 100 + 50); expect(ok.json().shipping_fee).toBe(50);
  });
});

describe('IDOR / authorization', () => {
  it('guests cannot read an order by code or phone, only by its track token', async () => {
    const r = (await order()).json();
    for (const url of ['/api/track?code=' + r.code, '/api/track?phone=01110001001', '/api/track?t=' + 'x'.repeat(22)]) expect((await ctx.app.inject({ method: 'GET', url, headers: { 'user-agent': UA } })).statusCode).toBe(404);
    expect((await ctx.app.inject({ method: 'GET', url: '/api/track?t=' + r.track_token, headers: { 'user-agent': UA } })).statusCode).toBe(200);
  });
  it('a signed-in customer sees only their own orders', async () => {
    await SocialUser.create({ id: 501, provider: 'email', sub: 'a@x.co', email: 'a@x.co', name: 'A' });
    await SocialUser.create({ id: 502, provider: 'email', sub: 'b@x.co', email: 'b@x.co', name: 'B' });
    const ta = await makeSocToken(process.env.TOKEN_SECRET!, 501), tb = await makeSocToken(process.env.TOKEN_SECRET!, 502);
    const mine = (await ctx.app.inject({ method: 'POST', url: '/api/orders', headers: { ...H, authorization: 'Bearer ' + ta }, payload: { customer_name: 'A', phone: '01110009001', governorate: 'القاهرة', address: 'شارع الاختبار 1', items: [{ product_id: 1, qty: 1 }], device_id: 'dA' } })).json();
    const la = (await ctx.app.inject({ method: 'GET', url: '/api/auth/orders', headers: { ...H, authorization: 'Bearer ' + ta } })).json();
    const lb = (await ctx.app.inject({ method: 'GET', url: '/api/auth/orders', headers: { ...H, authorization: 'Bearer ' + tb } })).json();
    expect(JSON.stringify(la)).toContain(mine.code); expect(JSON.stringify(lb)).not.toContain(mine.code);
  });
  it('customer tokens do not open admin routes; no token gives 401', async () => {
    const t = await makeSocToken(process.env.TOKEN_SECRET!, 501);
    for (const url of ['/api/admin/orders', '/api/admin/customers', '/api/admin/dashboard']) {
      expect([401, 403]).toContain((await ctx.app.inject({ method: 'GET', url, headers: { ...H, authorization: 'Bearer ' + t } })).statusCode);
      expect([401, 403]).toContain((await ctx.app.inject({ method: 'GET', url, headers: H })).statusCode);
    }
  });
});

describe('injection and CORS', () => {
  it('NoSQL operators in query/body do not widen a lookup', async () => {
    const r = await ctx.app.inject({ method: 'GET', url: '/api/track?t[$ne]=x', headers: { 'user-agent': UA } });
    expect(r.statusCode).toBe(404);
    const p = await ctx.app.inject({ method: 'GET', url: '/api/products?category[$ne]=x', headers: { 'user-agent': UA } });
    expect([200, 400]).toContain(p.statusCode);
  });
  it('cross-origin requests get no CORS grant', async () => {
    const r = await ctx.app.inject({ method: 'GET', url: '/api/products', headers: { 'user-agent': UA, origin: 'https://evil.example' } });
    expect(r.headers['access-control-allow-origin']).toBeUndefined();
  });
  it('security headers are present', async () => {
    const r = await ctx.app.inject({ method: 'GET', url: '/api/products', headers: { 'user-agent': UA } });
    expect(r.headers['x-content-type-options']).toBe('nosniff'); expect(r.headers['content-security-policy']).toContain("default-src 'self'"); expect(r.headers['x-frame-options']).toBeTruthy();
  });
});

describe('database: integrity, schema, indexes, backup and restore', () => {
  it('every order item points to an existing order', async () => {
    const ids = new Set((await Order.find({}).select({ id: 1 }).lean()).map((o: any) => o.id));
    for (const it of await OrderItem.find({}).lean()) expect(ids.has((it as any).order_id)).toBe(true);
  });
  it('order codes are unique and indexed', async () => {
    const codes = (await Order.find({}).select({ code: 1 }).lean()).map((o: any) => o.code);
    expect(new Set(codes).size).toBe(codes.length);
    const idx = await Order.collection.indexes(); expect(idx.some((i: any) => i.key && (i.key.code || i.key.track_token))).toBe(true);
  });
  it('backup then restore returns the same data', async () => {
    const db = mongoose.connection.db!; const names = (await db.listCollections().toArray()).map((c) => c.name).filter((x) => !x.startsWith('system.'));
    const dump: Record<string, any[]> = {}; for (const c of names) dump[c] = await db.collection(c).find({}).toArray();
    const before = Object.fromEntries(Object.entries(dump).map(([k, v]) => [k, v.length]));
    for (const c of names) await db.collection(c).deleteMany({});
    expect(await Order.countDocuments({})).toBe(0);
    for (const [c, docs] of Object.entries(dump)) if (docs.length) await db.collection(c).insertMany(docs);
    for (const c of names) expect(await db.collection(c).countDocuments({})).toBe(before[c]);
    expect(await Order.countDocuments({})).toBeGreaterThan(5);
  });
});

describe('safe redirect helper', () => {
  it('only same-site listed paths pass', () => {
    for (const bad of ['https://evil.example', '//evil.example', '/\\evil.example', 'javascript:alert(1)', '/admin', '/login?next=//x', '', null, undefined, '/%0d%0aSet-Cookie:x']) expect(safeNext(bad as any)).toBe('');
    expect(safeNext('/cart')).toBe('/cart'); expect(safeNext('/product?id=3')).toBe('/product?id=3'); expect(safeNext('/account')).toBe('/account');
  });
});
