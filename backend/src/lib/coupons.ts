import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import {
  RateLog, Customer, Order, OrderItem, Coupon, CouponRedemption, SocialUser, Staff,
  CustomerAddress, Product, ProductVariant, Coupon as CouponModel, nextId, nowUtc,
  BlockedCustomer, DeliveryZone, Affiliate, AffOrder, Setting, settingGet, settingSet,
  ActivityLog, Review,
} from '../models.js';
import { digits } from './request.js';

// --- coupons (from _coupons.js) ---
const te = new TextEncoder();
export async function addrHash(gov: unknown, addr: unknown): Promise<string> {
  const norm = (String(gov || '') + '|' + String(addr || ''))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[\s\p{P}\p{S}]+/gu, '')
    .toLowerCase();
  const buf = await crypto.subtle.digest('SHA-256', te.encode(norm));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export async function ipFingerprint(ip: string): Promise<string> {
  if (!ip) return '';
  const buf = await crypto.subtle.digest('SHA-256', te.encode('pk-ip|' + ip));
  return [...new Uint8Array(buf)].slice(0, 8).map((x) => x.toString(16).padStart(2, '0')).join('');
}
export async function recordRedemption(x: { code: string; orderId: number; orderCode: string; customerId: number | null; phone: string; addrHash: string; discount: number; socId: number | null; device: string; ipHash: string }) {
  await CouponRedemption.create({
    id: await nextId('coupon_redemptions'), code: x.code, order_id: x.orderId, order_code: x.orderCode,
    customer_id: x.customerId || null, phone: digits(x.phone), addr_hash: x.addrHash || '', discount: x.discount,
    status: 'applied', soc_id: x.socId || null, device: x.device || '', ip_hash: x.ipHash || '', created_at: nowUtc(),
  });
}

interface CouponWho { customerId: number | null; phone: string; addrHash: string; device: string; socId: number | null; ipHash: string }
// ONE shared eligibility rule for every coupon. Returns null when eligible, else a reason.
export async function couponEligibility(c: any, who: CouponWho): Promise<string | null> {
  const ph = digits(who.phone);
  const dev = who.device ? String(who.device) : '';
  const notCanceled = { status: { $ne: 'canceled' } };
  const whoOr: any[] = [{ customer_id: who.customerId || -1 }, { phone: { $in: [ph || '-', ph ? ph.replace(/(\d{2})(\d{4})(\d{4})/, '$1 $2 $3') : '-'] } }, { social_user_id: who.socId || -1 }];
  if (dev) whoOr.push({ device_id: dev });
  if (c.audience === 'new' || c.audience === 'returning') {
    let prior = await Order.countDocuments({ ...notCanceled, $or: whoOr });
    if (!prior && !dev && who.ipHash) prior = await CouponRedemption.countDocuments({ code: c.code, status: { $ne: 'canceled' }, ip_hash: who.ipHash });
    if (c.audience === 'new' && prior > 0) return 'not_eligible';
    if (c.audience === 'returning' && prior === 0) return 'not_eligible';
  }
  const per = c.per_customer == null ? 1 : Number(c.per_customer);
  if (per > 0) {
    const redOr: any[] = [{ customer_id: who.customerId || -1 }, { phone: ph || '-' }, { soc_id: who.socId || -1 }];
    if (who.addrHash) redOr.push({ addr_hash: who.addrHash });
    if (dev) redOr.push({ device: dev });
    const red = await CouponRedemption.countDocuments({ code: c.code, status: { $ne: 'canceled' }, $or: redOr });
    if (red >= per) return 'used';
    const ord = await Order.countDocuments({ coupon: c.code, ...notCanceled, $or: whoOr });
    if (ord >= per) return 'used';
    if (!dev && who.ipHash) {
      const n = await CouponRedemption.countDocuments({ code: c.code, status: { $ne: 'canceled' }, ip_hash: who.ipHash });
      if (n >= per) return 'used';
    }
  }
  return null;
}
export async function couponOffered(code: string, who: CouponWho): Promise<boolean> {
  const c = await Coupon.findOne({ code, active: 1 }).lean();
  if (!c) return false;
  if ((c as any).expires_at && String((c as any).expires_at).slice(0, 10) < new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10)) return false;
  return (await couponEligibility(c, who)) === null;
}
export async function validateCoupon(x: { code: string; subtotal: number } & CouponWho): Promise<{ ok: true; discount: number } | { ok: false; reason: string; min?: number }> {
  const c: any = await Coupon.findOne({ code: x.code, active: 1 }).lean();
  if (!c) return { ok: false, reason: 'invalid' };
  if (c.expires_at) {
    const todayCairo = new Date(Date.now() + 2 * 3600 * 1000).toISOString().slice(0, 10);
    if (String(c.expires_at).slice(0, 10) < todayCairo) return { ok: false, reason: 'expired' };
  }
  const why = await couponEligibility(c, x);
  if (why) return { ok: false, reason: why };
  if (c.max_uses != null) {
    const n = await CouponRedemption.countDocuments({ code: x.code, status: { $ne: 'canceled' } });
    if (n >= Number(c.max_uses)) return { ok: false, reason: 'exhausted' };
  }
  if (Number(c.min_order) > 0 && x.subtotal < Number(c.min_order)) return { ok: false, reason: 'min_order', min: Number(c.min_order) };
  let discount = c.kind === 'percent' ? Math.round(x.subtotal * Math.min(100, Number(c.value)) / 100) : Number(c.value);
  if (c.max_discount != null) discount = Math.min(discount, Number(c.max_discount));
  discount = Math.max(0, Math.min(discount, x.subtotal));
  return { ok: true, discount };
}

