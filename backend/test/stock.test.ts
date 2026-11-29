import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, tearDown, createProduct, placeOrder, createStaff, staffToken, TEST_ADDRESS, type TestContext } from './helpers.js';
import { Order } from '../src/models/Order.js';
import { Product } from '../src/models/Product.js';
import { StockAudit } from '../src/models/StockAudit.js';

let ctx: TestContext;
let token: string;
beforeAll(async () => {
  ctx = await makeApp();
  token = await staffToken(await createStaff(), ctx.config);
});
afterAll(async () => {
  await tearDown(ctx);
});

const auth = () => ({ authorization: `Bearer ${token}` });

async function setStatus(id: string, status: string) {
  return ctx.app.inject({ method: 'PATCH', url: `/api/v1/admin/orders/${id}/status`, headers: auth(), payload: { status } });
}

describe('stock rules (single backend authority)', () => {
  it('COD: nothing deducted at creation or confirmation; deducted at shipped; idempotent', async () => {
    const { res, product } = await placeOrder(ctx.app);
    const order = res.json().order;

    await setStatus(order.id, 'confirmed');
    expect((await Product.findById(product._id))!.stock).toBe(10);

    // COD cannot ship before a contact is logged
    const blocked = await setStatus(order.id, 'shipped');
    expect(blocked.statusCode).toBe(400);
    expect(blocked.json().error).toBe('contact_required');

    await ctx.app.inject({
      method: 'POST',
      url: `/api/v1/admin/orders/${order.id}/contact-log`,
      headers: auth(),
      payload: { channel: 'call', note: 'تم تأكيد الطلب' },
    });
    const shipped = await setStatus(order.id, 'shipped');
    expect(shipped.statusCode).toBe(200);
    expect(shipped.json().stock.action).toBe('deducted');
    expect((await Product.findById(product._id))!.stock).toBe(8);

    // Re-applying shipped (or a repeated sync) never double-deducts
    await setStatus(order.id, 'delivered');
    expect((await Product.findById(product._id))!.stock).toBe(8);

    const audit = await StockAudit.find({ order: order.id });
    expect(audit).toHaveLength(1);
    expect(audit[0].delta).toBe(-2);
    expect(audit[0].after).toBe(8);
  });

  it('cancel before deduction restocks nothing; cancel after shipped restocks exactly', async () => {
    const { res, product } = await placeOrder(ctx.app);
    const order = res.json().order;
    await setStatus(order.id, 'canceled');
    expect((await Product.findById(product._id))!.stock).toBe(10);
    expect(await StockAudit.countDocuments({ order: order.id })).toBe(0);

    const second = await placeOrder(ctx.app, { items: [{ productId: String(product._id), qty: 3 }], phone: '01024239396' });
    const order2 = second.res.json().order;
    await ctx.app.inject({ method: 'POST', url: `/api/v1/admin/orders/${order2.id}/contact-log`, headers: auth(), payload: { channel: 'whatsapp' } });
    await setStatus(order2.id, 'shipped');
    expect((await Product.findById(product._id))!.stock).toBe(7);
    await setStatus(order2.id, 'canceled');
    expect((await Product.findById(product._id))!.stock).toBe(10);
    // a second cancel is a no-op (idempotent)
    const again = await ctx.app.inject({ method: 'POST', url: `/api/v1/admin/orders/${order2.id}/retry-stock`, headers: auth() });
    expect(again.statusCode).toBe(200);
    expect((await Product.findById(product._id))!.stock).toBe(10);
  });

  it('online: deducted when the payment webhook reports paid; repeated webhook never double-deducts', async () => {
    const product = await createProduct(ctx.app, { price: 300 });
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      payload: {
        items: [{ productId: String(product._id), qty: 2 }],
        customerName: 'عميل فوري',
        phone: '01066666666',
        address: TEST_ADDRESS,
        paymentMethod: 'fawry',
      },
    });
    const order = res.json().order;
    expect((await Product.findById(product._id))!.stock).toBe(10); // pending: no deduction

    const pay = () =>
      ctx.app.inject({
        method: 'POST',
        url: '/api/v1/webhooks/payments/fawry',
        headers: { 'x-signature': ctx.config.paymentWebhookSecret },
        payload: { orderNumber: order.number, status: 'paid', providerRef: 'fw-1' },
      });

    const first = await pay();
    expect(first.statusCode).toBe(200);
    expect((await Product.findById(product._id))!.stock).toBe(8);

    const dup = await pay();
    expect(dup.statusCode).toBe(200);
    expect(dup.json().already).toBe(true);
    expect((await Product.findById(product._id))!.stock).toBe(8);

    // bad signature rejected
    const bad = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/payments/fawry',
      headers: { 'x-signature': 'wrong' },
      payload: { orderNumber: order.number, status: 'paid' },
    });
    expect(bad.statusCode).toBe(401);
  });

  it('oversell: floors at 0, flags the order for review, keeps an audit trail', async () => {
    const product = await createProduct(ctx.app, { price: 100, stock: 5 });
    // Order A holds 4 via open COD order (not yet shipped).
    const a = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      payload: { items: [{ productId: String(product._id), qty: 4 }], customerName: 'عميل أ', phone: '01011111111', address: TEST_ADDRESS, paymentMethod: 'cod' },
    });
    expect(a.statusCode).toBe(201);
    // Availability is net of A's hold: only 1 left.
    const b = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      payload: { items: [{ productId: String(product._id), qty: 2 }], customerName: 'عميل ب', phone: '01022222222', address: TEST_ADDRESS, paymentMethod: 'fawry' },
    });
    expect(b.statusCode).toBe(400);
    expect(b.json().error).toBe('out_of_stock');
    expect(b.json().left).toBe(1);

    // Cancel A, then B fits. Pay B, then create C for the remainder and pay it:
    // the second payer hits a shortage -> floored at 0 + flagged, never negative.
    await setStatus(a.json().order.id, 'canceled');
    const b2 = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      payload: { items: [{ productId: String(product._id), qty: 2 }], customerName: 'عميل ب', phone: '01022222222', address: TEST_ADDRESS, paymentMethod: 'fawry' },
    });
    expect(b2.statusCode).toBe(201);
    await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/payments/fawry',
      headers: { 'x-signature': ctx.config.paymentWebhookSecret },
      payload: { orderNumber: b2.json().order.number, status: 'paid' },
    });
    expect((await Product.findById(product._id))!.stock).toBe(3);

    // Admin manually sets stock to 1, then a 3-qty paid order comes in.
    await Product.findByIdAndUpdate(product._id, { stock: 1 });
    const c = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      payload: { items: [{ productId: String(product._id), qty: 1 }], customerName: 'عميل ج', phone: '01033333333', address: TEST_ADDRESS, paymentMethod: 'fawry' },
    });
    // direct stock manipulation race: force the order to need more than exists
    await Order.findByIdAndUpdate(c.json().order.id, { 'items.0.qty': 3 });
    await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/webhooks/payments/fawry',
      headers: { 'x-signature': ctx.config.paymentWebhookSecret },
      payload: { orderNumber: c.json().order.number, status: 'paid' },
    });
    const pAfter = await Product.findById(product._id);
    expect(pAfter!.stock).toBe(0); // floored, never negative
    const flagged = await Order.findById(c.json().order.id);
    expect(flagged!.stockIssue).toBe(true);
    expect(flagged!.timeline.some((t) => t.status === 'stock_short')).toBe(true);
    const audit = await StockAudit.find({ order: c.json().order.id, delta: -1 });
    expect(audit).toHaveLength(1); // took the 1 that existed
  });

  it('unpaid online order stops holding stock after its payment window', async () => {
    const product = await createProduct(ctx.app, { price: 100, stock: 2 });
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      payload: { items: [{ productId: String(product._id), qty: 2 }], customerName: 'عميل د', phone: '01044444444', address: TEST_ADDRESS, paymentMethod: 'card' },
    });
    const order = res.json().order;
    expect(order.payment.status).toBe('awaiting');
    // While awaiting: everything held.
    const { heldQty, sweepHolds } = await import('../src/services/holds.js');
    expect(await heldQty(String(product._id))).toBe(2);
    // Push the window into the past and sweep.
    await Order.findByIdAndUpdate(order.id, { payExpiresAt: new Date(Date.now() - 1000) });
    const swept = await sweepHolds();
    expect(swept).toBeGreaterThanOrEqual(1);
    expect(await heldQty(String(product._id))).toBe(0);
    const expired = await Order.findById(order.id);
    expect(expired!.payment.status).toBe('expired');
  });
});
