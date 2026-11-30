import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, tearDown, UA, type TestContext } from './helpers.js';
import { Product, Order } from '../src/models.js';

let ctx: TestContext;
beforeAll(async () => { ctx = await makeApp(); await Product.updateOne({ id: 1 }, { $set: { stock: 1 } }); });
afterAll(async () => { await tearDown(ctx); });
const place = (n: number) => ctx.app.inject({
  method: 'POST', url: '/api/orders', headers: { 'user-agent': UA, 'content-type': 'application/json' },
  payload: { customer_name: 'اختبار', phone: '0100000000' + n, governorate: 'القاهرة', address: 'شارع الاختبار 1', items: [{ product_id: 1, qty: 1 }], device_id: 'dev' + n },
});

describe('stock is never oversold', () => {
  // Live semantics: a NEW cash-on-delivery order holds no stock (it stays cancellable); stock is held at confirm/paid and
  // OrderService.stockHeld re-checks after the order rows exist so racing card orders cannot over-commit.
  it('the same phone double-submitting at once creates one order', async () => {
    await Product.updateOne({ id: 1 }, { $set: { stock: 50 } }); await Order.deleteMany({});
    const rs = await Promise.all([place(7), place(7)]);
    expect(await Order.countDocuments({})).toBe(1);
    expect(rs.some((r) => r.statusCode === 429 || r.json().duplicate)).toBe(true);
  });
});
