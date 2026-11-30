import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import {
  RateLog, Customer, Order, OrderItem, Coupon, CouponRedemption, SocialUser, Staff,
  CustomerAddress, Product, ProductVariant, Coupon as CouponModel, nextId, nowUtc,
  BlockedCustomer, DeliveryZone, Affiliate, AffOrder, Setting, settingGet, settingSet,
  ActivityLog, Review,
} from '../models.js';

export function normPhone(s: unknown): string {
  let p = String(s ?? '').trim();
  p = p.replace(/[٠-٩]/g, (c) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(c)));
  p = p.replace(/[۰-۹]/g, (c) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(c)));
  p = p.replace(/[\s\-()]/g, '');
  if (p.startsWith('+20')) p = '0' + p.slice(3);
  else if (p.startsWith('0020')) p = '0' + p.slice(4);
  else if (p.startsWith('20') && p.length === 12) p = '0' + p.slice(2);
  return p;
}
export const digits = (p: unknown) => String(p || '').replace(/[\s-]/g, '');

// --- D1-style rate limiter on rate_log (fails closed on DB error) ---
export async function tooMany(kind: string, key: unknown, limit: number, windowSec: number): Promise<boolean> {
  const k = String(key || 'unknown').slice(0, 80);
  const since = new Date(Date.now() - windowSec * 1000).toISOString().slice(0, 19).replace('T', ' ');
  try {
    await RateLog.create({ id: await nextId('rate_log'), kind, key: k, ts: nowUtc() });
    const n = await RateLog.countDocuments({ kind, key: k, ts: { $gte: since } });
    if (Math.random() < 0.01) await RateLog.deleteMany({ ts: { $lt: new Date(Date.now() - 86400000).toISOString().slice(0, 19).replace('T', ' ') } });
    return n > limit;
  } catch { return true; } // fail closed: if the limiter cannot count, refuse rather than allow unlimited attempts
}
/** Client address as resolved by Fastify from the trusted proxy hops (TRUST_PROXY_HOPS). Forwarding headers a caller sets itself are never read, so a rotating X-Forwarded-For cannot dodge the rate limits. */
export const clientIp = (request: FastifyRequest) => request.ip || 'unknown';
export async function retryAfter(kind: string, key: unknown, windowSec: number): Promise<number> {
  try {
    const since = new Date(Date.now() - windowSec * 1000).toISOString().slice(0, 19).replace('T', ' ');
    const r = await RateLog.findOne({ kind, key: String(key || 'unknown').slice(0, 80), ts: { $gte: since } }).sort({ ts: 1 }).lean();
    if (!r || !(r as any).ts) return 0;
    const first = Date.parse(String((r as any).ts).replace(' ', 'T') + 'Z');
    return Math.max(30, Math.ceil(windowSec - (Date.now() - first) / 1000));
  } catch { return 0; }
}

