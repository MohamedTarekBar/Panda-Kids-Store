import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import {
  RateLog, Customer, Order, OrderItem, Coupon, CouponRedemption, SocialUser, Staff,
  CustomerAddress, Product, ProductVariant, Coupon as CouponModel, nextId, nowUtc,
  BlockedCustomer, DeliveryZone, Affiliate, AffOrder, Setting, settingGet, settingSet,
  ActivityLog, Review,
} from '../models.js';
import { digits } from './request.js';

// --- affiliates (from _aff.js) ---
export const MIN_PAYOUT = 100;
let affCache = { v: false, t: 0 };
export async function affEnabled(): Promise<boolean> {
  if (Date.now() - affCache.t < 60000) return affCache.v;
  let v = false;
  try { v = String(await settingGet('aff_enabled')) === '1'; } catch { v = false; }
  affCache = { v, t: Date.now() };
  return v;
}
export function affCacheReset() { affCache = { v: false, t: 0 }; }
export async function defaultRate(): Promise<number> {
  try { const n = Number(await settingGet('aff_default_rate')); if (Number.isFinite(n) && n >= 0 && n <= 50) return n; } catch { /* default */ }
  return 10;
}
export async function affByCode(code: unknown): Promise<any | null> {
  const c = String(code || '').trim().toUpperCase().slice(0, 40);
  if (!c) return null;
  try { if (!(await affEnabled())) return null; return await Affiliate.findOne({ code: c }).lean(); } catch { return null; }
}
export function cookieRef(request: FastifyRequest): string {
  const m = /(?:^|;\s*)aff_ref=([A-Za-z0-9\-]{3,40})/.exec((request.headers.cookie as string) || '');
  return m ? m[1].toUpperCase() : '';
}
export async function recordAffOrder(x: { orderId: number; code: string; phone: string; base: number }): Promise<null> {
  try {
    const a = await affByCode(x.code);
    if (!a || a.status !== 'active') return null;
    if (digits(a.phone) === digits(x.phone)) return null;
    const b = Math.max(0, Math.round(Number(x.base) || 0)); if (b <= 0) return null;
    const rate = a.rate_override != null ? Number(a.rate_override) : await defaultRate();
    const amount = Math.round(b * rate) / 100;
    await AffOrder.updateOne(
      { order_id: x.orderId },
      { $setOnInsert: { id: await nextId('aff_orders'), order_id: x.orderId, affiliate_id: a.id, base_amount: b, rate, amount, status: 'pending', created_at: nowUtc() } },
      { upsert: true },
    );
  } catch { /* */ }
  return null;
}
export async function settleAff(orderId: number, status: string, retFrac?: number): Promise<void> {
  try {
    if (!(await affEnabled())) return;
    const r: any = await AffOrder.findOne({ order_id: orderId }).lean();
    if (!r || r.status === 'paid') return;
    if (status === 'delivered' && r.status === 'pending') {
      await AffOrder.updateOne({ id: r.id }, { $set: { status: 'approved', approved_at: nowUtc() } });
    } else if (status === 'canceled' || status === 'returned_shipment' || status === 'returned') {
      await AffOrder.updateOne({ id: r.id }, { $set: { status: 'void', amount: 0, void_reason: status === 'canceled' ? 'canceled' : 'returned' } });
    } else if (status === 'returned_customer') {
      const fr = Number(retFrac);
      if (!(fr > 0 && fr < 1)) await AffOrder.updateOne({ id: r.id }, { $set: { status: 'void', amount: 0, void_reason: 'returned' } });
      else { const left = Math.round(r.base_amount * (1 - fr)); await AffOrder.updateOne({ id: r.id }, { $set: { base_amount: left, amount: Math.round(left * r.rate) / 100, void_reason: 'partial return' } }); }
    }
  } catch { /* never block an order status change */ }
}

