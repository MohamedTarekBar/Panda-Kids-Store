import crypto from 'node:crypto';
import type { Request } from 'express';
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
/**
 * Client address for the rate limiters.
 *
 * `X-Forwarded-For` is only honoured when the connection itself comes from the
 * platform's private network (the hosting proxy) and TRUST_PROXY_HOPS is set: the
 * address that proxy appended is `chain[length - hops]`, and anything the caller
 * prepended sits to its left, so a rotating spoofed header cannot dodge a limit.
 * A direct connection, a loopback peer, or an unset hop count ignores the header
 * entirely and uses the socket address.
 */
const LOOPBACK_PEER = /^(::1$|::ffff:127\.|127\.)/i;
const PRIVATE_PEER = /^(::1$|::ffff:127\.|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|f[cd][0-9a-f]{2}:|fe80:)/i;
export const clientIp = (request: Request) => {
  const peer = request.socket?.remoteAddress || '';
  const hops = Number(process.env.TRUST_PROXY_HOPS || 0);
  const chain = String(request.headers['x-forwarded-for'] || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (hops > 0 && chain.length >= hops && peer && !LOOPBACK_PEER.test(peer) && PRIVATE_PEER.test(peer)) {
    return chain[chain.length - hops] || peer;
  }
  return peer || 'unknown';
};
export async function retryAfter(kind: string, key: unknown, windowSec: number): Promise<number> {
  try {
    const since = new Date(Date.now() - windowSec * 1000).toISOString().slice(0, 19).replace('T', ' ');
    const r = await RateLog.findOne({ kind, key: String(key || 'unknown').slice(0, 80), ts: { $gte: since } }).sort({ ts: 1 }).lean();
    if (!r || !(r as any).ts) return 0;
    const first = Date.parse(String((r as any).ts).replace(' ', 'T') + 'Z');
    return Math.max(30, Math.ceil(windowSec - (Date.now() - first) / 1000));
  } catch { return 0; }
}

