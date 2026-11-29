import { createHash } from 'node:crypto';
import { Coupon, type CouponDoc } from '../models/Coupon.js';
import { CouponRedemption } from '../models/CouponRedemption.js';
import { Order } from '../models/Order.js';

/**
 * Shared server-side coupon validation - the ONLY place a discount is
 * computed. Cart preview and order placement both call validateCoupon, so a
 * code can never apply on one path and be rejected on another.
 *
 * "Same customer" = same account, same phone, or same delivery-address
 * fingerprint. Canceled orders do not count: a canceled order frees the code.
 */

export interface CouponCustomer {
  userId?: string | null;
  phone?: string | null;
  addrHash?: string | null;
}

export type CouponRejectReason = 'invalid' | 'expired' | 'not_eligible' | 'used' | 'exhausted' | 'min_order';

export interface CouponResult {
  ok: boolean;
  reason?: CouponRejectReason;
  coupon?: CouponDoc;
  discount: number;
}

export function normalizePhone(p: string | null | undefined): string {
  return String(p ?? '').replace(/[\s-]/g, '');
}

/** Normalized address fingerprint: same flat typed twice matches, trivial rewording mostly matches. */
export function addrHash(governorate: string | null | undefined, address: string | null | undefined): string {
  const norm = `${governorate ?? ''}|${address ?? ''}`
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .toLowerCase();
  return createHash('sha256').update(norm).digest('hex');
}

/** Cairo calendar date (Africa/Cairo), YYYY-MM-DD. */
export function cairoToday(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}

function identityFilter(customer: CouponCustomer) {
  const or: Record<string, unknown>[] = [];
  if (customer.userId) or.push({ user: customer.userId });
  const phone = normalizePhone(customer.phone);
  if (phone) or.push({ 'guest.phone': phone });
  return or.length ? or : null;
}

function redemptionIdentityFilter(customer: CouponCustomer) {
  const or: Record<string, unknown>[] = [];
  if (customer.userId) or.push({ user: customer.userId });
  const phone = normalizePhone(customer.phone);
  if (phone) or.push({ phone });
  if (customer.addrHash) or.push({ addrHash: customer.addrHash });
  return or.length ? or : null;
}

/**
 * One shared eligibility rule for every coupon (audience + per-customer cap).
 * Returns null when eligible, else the rejection reason.
 */
async function couponEligibility(c: CouponDoc, customer: CouponCustomer): Promise<'not_eligible' | 'used' | null> {
  const orderIdentity = identityFilter(customer);
  if (c.audience === 'new' || c.audience === 'returning') {
    const prior = orderIdentity
      ? await Order.countDocuments({ status: { $ne: 'canceled' }, $or: orderIdentity })
      : 0;
    if (c.audience === 'new' && prior > 0) return 'not_eligible';
    if (c.audience === 'returning' && prior === 0) return 'not_eligible';
  }

  const per = c.perCustomer == null ? 1 : Number(c.perCustomer);
  if (per > 0) {
    const redemptionIdentity = redemptionIdentityFilter(customer);
    if (redemptionIdentity) {
      const red = await CouponRedemption.countDocuments({
        code: c.code,
        status: 'applied',
        $or: redemptionIdentity,
      });
      if (red >= per) return 'used';
    }
    if (orderIdentity) {
      const ord = await Order.countDocuments({
        couponCode: c.code,
        status: { $ne: 'canceled' },
        $or: orderIdentity,
      });
      if (ord >= per) return 'used';
    }
  }
  return null;
}

export async function validateCoupon(
  code: string,
  subtotal: number,
  customer: CouponCustomer,
): Promise<CouponResult> {
  const coupon = await Coupon.findOne({ code: code.trim().toUpperCase(), active: true });
  if (!coupon) return { ok: false, reason: 'invalid', discount: 0 };

  // Expiry is a Cairo calendar date; the code is valid through that day.
  if (coupon.expiresAt && cairoToday(new Date(coupon.expiresAt)) < cairoToday()) {
    return { ok: false, reason: 'expired', coupon, discount: 0 };
  }

  const why = await couponEligibility(coupon, customer);
  if (why) return { ok: false, reason: why, coupon, discount: 0 };

  if (coupon.maxUses != null) {
    const total = await CouponRedemption.countDocuments({ code: coupon.code, status: 'applied' });
    if (total >= coupon.maxUses) return { ok: false, reason: 'exhausted', coupon, discount: 0 };
  }

  if (coupon.minOrder > 0 && subtotal < coupon.minOrder) {
    return { ok: false, reason: 'min_order', coupon, discount: 0 };
  }

  // Percent or fixed, capped by maxDiscount, never more than the subtotal
  // itself (the discount never eats the shipping fee).
  let discount =
    coupon.kind === 'percent' ? Math.round((subtotal * Math.min(100, coupon.value)) / 100) : Number(coupon.value);
  if (coupon.maxDiscount != null) discount = Math.min(discount, coupon.maxDiscount);
  discount = Math.max(0, Math.min(discount, subtotal));
  return { ok: true, coupon, discount };
}

export async function recordRedemption(input: {
  code: string;
  orderId: string;
  orderNumber: string;
  userId?: string | null;
  phone?: string | null;
  addrHash?: string | null;
  discount: number;
}): Promise<void> {
  await CouponRedemption.create({
    code: input.code.toUpperCase(),
    order: input.orderId,
    orderNumber: input.orderNumber,
    user: input.userId ?? null,
    phone: normalizePhone(input.phone),
    addrHash: input.addrHash ?? '',
    discount: input.discount,
    status: 'applied',
  });
}

/** Called when an order is canceled: its redemption stops counting. */
export async function releaseRedemption(orderId: string): Promise<void> {
  await CouponRedemption.updateMany({ order: orderId }, { $set: { status: 'canceled' } });
}
