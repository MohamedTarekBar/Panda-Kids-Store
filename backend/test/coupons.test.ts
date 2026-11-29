import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import mongoose from 'mongoose';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { Coupon } from '../src/models/Coupon.js';
import { Order } from '../src/models/Order.js';
import { CouponRedemption } from '../src/models/CouponRedemption.js';
import { validateCoupon, recordRedemption, releaseRedemption, addrHash, cairoToday } from '../src/services/coupons.js';

let mongod: MongoMemoryServer;
beforeAll(async () => {
  mongod = await MongoMemoryServer.create();
  await mongoose.connect(mongod.getUri('coupons-test'));
});
afterAll(async () => {
  await mongoose.disconnect();
  await mongod.stop();
});

describe('shared coupon eligibility rules', () => {
  it('validates window, min order, caps percent at maxDiscount', async () => {
    await Coupon.create({ code: 'BIG', kind: 'percent', value: 20, maxDiscount: 30, minOrder: 200, active: true });
    expect((await validateCoupon('big', 100, {})).reason).toBe('min_order');
    const ok = await validateCoupon('BIG', 500, {});
    expect(ok.ok).toBe(true);
    expect(ok.discount).toBe(30); // 20% of 500 = 100, capped at 30

    await Coupon.create({ code: 'OLD', kind: 'fixed', value: 10, expiresAt: new Date('2020-01-01'), active: true });
    expect((await validateCoupon('OLD', 500, {})).reason).toBe('expired');
    expect((await validateCoupon('NOPE', 500, {})).reason).toBe('invalid');
  });

  it('audience new vs returning by phone history', async () => {
    await Coupon.create({ code: 'FIRST', kind: 'fixed', value: 20, audience: 'new', perCustomer: 0, active: true });
    await Coupon.create({ code: 'BACK', kind: 'fixed', value: 20, audience: 'returning', perCustomer: 0, active: true });
    await Order.create({
      number: 'P-20000101-0002', guest: { name: 'x', phone: '01099999999' }, items: [], subtotal: 1, shippingFee: 0, total: 1,
      address: {}, payment: { method: 'cod', status: 'cod' },
    });
    expect((await validateCoupon('FIRST', 500, { phone: '01099999999' })).reason).toBe('not_eligible');
    expect((await validateCoupon('BACK', 500, { phone: '01099999999' })).ok).toBe(true);
    expect((await validateCoupon('FIRST', 500, { phone: '01088888888' })).ok).toBe(true);
    expect((await validateCoupon('BACK', 500, { phone: '01088888888' })).reason).toBe('not_eligible');
  });

  it('per-customer cap keyed to phone and address fingerprint; canceled order frees the code', async () => {
    await Coupon.create({ code: 'ONCE', kind: 'fixed', value: 10, perCustomer: 1, active: true });
    const order = await Order.create({
      number: 'P-20000101-0003', guest: { name: 'x', phone: '01077700077' }, items: [], subtotal: 1, shippingFee: 0, total: 1,
      address: {}, payment: { method: 'cod', status: 'cod' }, couponCode: 'ONCE',
    });
    const ah = addrHash('القاهرة', '١٥ شارع مصطفى النحاس');
    await recordRedemption({ code: 'ONCE', orderId: String(order._id), orderNumber: order.number, phone: '01077700077', addrHash: ah, discount: 10 });

    // Same phone OR same address fingerprint counts as the same customer.
    expect((await validateCoupon('ONCE', 500, { phone: '01077700077' })).reason).toBe('used');
    expect((await validateCoupon('ONCE', 500, { phone: '01012345678', addrHash: ah })).reason).toBe('used');
    // Arabic-Indic digits and punctuation normalize to the same fingerprint.
    expect(addrHash('القاهرة', '15 شارع مصطفى النحاس،')).toBe(ah);
    expect((await validateCoupon('ONCE', 500, { phone: '01012345678' })).ok).toBe(true);

    // Canceling the order frees the code.
    order.status = 'canceled';
    await order.save();
    await releaseRedemption(String(order._id));
    expect((await validateCoupon('ONCE', 500, { phone: '01077700077' })).ok).toBe(true);
  });

  it('maxUses exhausts across all customers', async () => {
    await Coupon.create({ code: 'TWOMAX', kind: 'fixed', value: 5, perCustomer: 0, maxUses: 1, active: true });
    const order = await Order.create({
      number: 'P-20000101-0004', guest: { name: 'x', phone: '01055500055' }, items: [], subtotal: 1, shippingFee: 0, total: 1,
      address: {}, payment: { method: 'cod', status: 'cod' },
    });
    await recordRedemption({ code: 'TWOMAX', orderId: String(order._id), orderNumber: order.number, phone: '01055500055', discount: 5 });
    expect((await validateCoupon('TWOMAX', 500, { phone: '01066600066' })).reason).toBe('exhausted');
  });

  it('cairoToday returns a YYYY-MM-DD Cairo date', () => {
    expect(cairoToday(new Date('2026-06-01T23:30:00Z'))).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // 23:30 UTC is after midnight in Cairo (UTC+3 in June)
    expect(cairoToday(new Date('2026-06-01T23:30:00Z'))).toBe('2026-06-02');
  });

  it('redemption rows are the audit trail for usage', async () => {
    const rows = await CouponRedemption.find({ code: 'ONCE' });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].status).toBe('canceled');
  });
});
