import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, tearDown, createProduct, placeOrder, TEST_ADDRESS, type TestContext } from './helpers.js';
import { Coupon } from '../src/models/Coupon.js';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await makeApp();
});
afterAll(async () => {
  await tearDown(ctx);
});

describe('checkout', () => {
  it('quotes a cart server-side and lists available payment methods', async () => {
    const product = await createProduct(ctx.app, { price: 200 });
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/quote',
      payload: { items: [{ productId: String(product._id), qty: 1 }], governorate: 'القاهرة' },
    });
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.subtotal).toBe(200);
    expect(body.shippingFee).toBe(50);
    expect(body.total).toBe(250);
    expect(body.paymentMethods.every((m: { available: boolean }) => m.available)).toBe(true);
  });

  it('places a guest COD order and tracks it by number + phone', async () => {
    const { res } = await placeOrder(ctx.app);
    expect(res.statusCode).toBe(201);
    const order = res.json().order;
    expect(order.number).toMatch(/^P-\d{8}-\d{4}$/);
    expect(order.status).toBe('new');
    expect(order.payment.method).toBe('cod');
    expect(order.payment.status).toBe('cod');
    // COD: no stock moves at creation
    const { Product } = await import('../src/models/Product.js');
    const p = await Product.findById(order.items[0].product);
    expect(p!.stock).toBe(10);

    const track = await ctx.app.inject({ method: 'GET', url: `/api/v1/orders/track/${order.number}?phone=01012345678` });
    expect(track.statusCode).toBe(200);
    const wrongPhone = await ctx.app.inject({ method: 'GET', url: `/api/v1/orders/track/${order.number}?phone=01000000001` });
    expect(wrongPhone.statusCode).toBe(404);
  });

  it('double-submit returns the original order instead of a copy', async () => {
    const product = await createProduct(ctx.app);
    const payload = {
      items: [{ productId: String(product._id), qty: 1 }],
      customerName: 'محمد طارق',
      phone: '01055555555',
      address: TEST_ADDRESS,
      paymentMethod: 'cod',
    };
    const first = await ctx.app.inject({ method: 'POST', url: '/api/v1/orders', payload });
    const second = await ctx.app.inject({ method: 'POST', url: '/api/v1/orders', payload });
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(200);
    expect(second.json().duplicate).toBe(true);
    expect(second.json().order.number).toBe(first.json().order.number);
  });

  it('applies WELCOME10 (10% capped at 50 EGP, first order only)', async () => {
    await Coupon.create({ code: 'WELCOME10', kind: 'percent', value: 10, maxDiscount: 50, audience: 'new', perCustomer: 1, active: true });
    const product = await createProduct(ctx.app, { price: 700 });
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      payload: {
        items: [{ productId: String(product._id), qty: 1 }],
        customerName: 'عميل جديد',
        phone: '01077777777',
        address: TEST_ADDRESS,
        paymentMethod: 'cod',
        couponCode: 'welcome10',
      },
    });
    expect(res.statusCode).toBe(201);
    const order = res.json().order;
    expect(order.discount).toBe(50); // 10% of 700 = 70, capped at 50
    expect(order.total).toBe(700 - 50 + 50);

    // Same phone cannot use it again (per-customer rule)
    const product2 = await createProduct(ctx.app, { price: 100 });
    const again = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      payload: {
        items: [{ productId: String(product2._id), qty: 1 }],
        customerName: 'عميل جديد',
        phone: '01077777777',
        address: TEST_ADDRESS,
        paymentMethod: 'cod',
        couponCode: 'WELCOME10',
      },
    });
    expect(again.statusCode).toBe(400);
    expect(['used', 'not_eligible']).toContain(again.json().reason);
  });

  it('refuses Fawry below the 50 EGP minimum and honors card-only products', async () => {
    // Fawry min: total below 50 impossible here (shipping is 50), so test the
    // rule directly through the methods endpoint logic on a low-price quote
    // with a zero-fee governorate configured.
    const { ShippingZone } = await import('../src/models/ShippingZone.js');
    await ShippingZone.create({ governorate: 'أسوان', fee: 0, active: true });
    const cheap = await createProduct(ctx.app, { price: 30 });
    const quote = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/quote',
      payload: { items: [{ productId: String(cheap._id), qty: 1 }], governorate: 'أسوان' },
    });
    const methods = quote.json().paymentMethods;
    expect(methods.find((m: { method: string }) => m.method === 'fawry').available).toBe(false);
    expect(methods.find((m: { method: string }) => m.method === 'valu').available).toBe(false);
    expect(methods.find((m: { method: string }) => m.method === 'cod').available).toBe(true);

    const cardOnly = await createProduct(ctx.app, { price: 100, allowedPaymentMethods: ['card'] });
    const quote2 = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/checkout/quote',
      payload: { items: [{ productId: String(cardOnly._id), qty: 1 }], governorate: 'القاهرة' },
    });
    const methods2 = quote2.json().paymentMethods;
    expect(methods2.find((m: { method: string }) => m.method === 'card').available).toBe(true);
    expect(methods2.find((m: { method: string }) => m.method === 'cod').available).toBe(false);
  });

  it('places a Fawry order: pending with reference, service code in instructions', async () => {
    const product = await createProduct(ctx.app, { price: 300 });
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/orders',
      payload: {
        items: [{ productId: String(product._id), qty: 1 }],
        customerName: 'عميل فوري',
        phone: '01088888888',
        address: TEST_ADDRESS,
        paymentMethod: 'fawry',
      },
    });
    expect(res.statusCode).toBe(201);
    const order = res.json().order;
    expect(order.payment.status).toBe('pending_fawry');
    expect(order.payment.reference).toMatch(/^9\d{7}$/);
    expect(order.payment.instructions).toContain('كود الخدمة: 788');
  });
});
