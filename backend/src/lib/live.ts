// Shared helpers ported 1:1 from the live store's functions/api/_*.js (Cloudflare D1 -> Mongoose).
import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import {
  RateLog, Customer, Order, OrderItem, Coupon, CouponRedemption, SocialUser, Staff,
  CustomerAddress, Product, ProductVariant, Coupon as CouponModel, nextId, nowUtc,
  BlockedCustomer, DeliveryZone, Affiliate, AffOrder, Setting, settingGet, settingSet,
  ActivityLog, Review,
} from '../models.js';

const te = new TextEncoder();
export const b64u = (buf: ArrayBuffer | Uint8Array) =>
  Buffer.from(buf instanceof Uint8Array ? buf : new Uint8Array(buf)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uDecode = (s: string) => Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');

export async function sha(s: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', te.encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
export async function hmac(secret: string, msg: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', te.encode(String(secret)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(await crypto.subtle.sign('HMAC', key, te.encode(String(msg))));
}

/** Constant-time string compare (token signatures, one-time codes). */
export function safeEq(a: string, b: string): boolean {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
/** Domain-separated MAC: one master secret, a different derived key per purpose (staff, customer, otp ...), so a value made for one purpose never verifies for another. */
export async function mac(secret: string, purpose: string, msg: string): Promise<string> {
  const derived = await hmac(String(secret), 'panda:key:' + purpose);
  return hmac(derived, msg);
}

// --- staff token: b64u(exp).b64u(user|role).hmac(exp|user|role) ---
const ROLE_RANK: Record<string, number> = { owner: 3, products: 2, orders: 2, vendor: 1 };

export async function makeStaffToken(secret: string, user: string, role: string, ttlSec = 60 * 60 * 24) {
  const exp = Math.floor(Date.now() / 1000) + ttlSec;
  return `${b64u(te.encode(String(exp)))}.${b64u(te.encode(`${user}|${role}`))}.${await mac(secret, 'staff', `${exp}|${user}|${role}`)}`;
}
export interface StaffAuth { user: string; role: string }
export async function authRole(request: FastifyRequest, secret: string): Promise<StaffAuth | null> {
  const h = request.headers.authorization || '';
  const token = h.startsWith('Bearer ') ? h.slice(7) : '';
  const parts = token.split('.');
  if (parts.length !== 3 || !secret) return null;
  let exp: number, payload: string;
  try { exp = Number(b64uDecode(parts[0])); payload = b64uDecode(parts[1]); } catch { return null; }
  if (!Number.isFinite(exp) || exp < Date.now() / 1000) return null;
  const [user, role] = payload.split('|');
  if (!user || !ROLE_RANK[role]) return null;
  const want = await mac(secret, 'staff', `${exp}|${user}|${role}`);
  if (!safeEq(parts[2], want)) return null;
  const s = await Staff.findOne({ username: new RegExp('^' + escRe(user) + '$', 'i') }).lean();
  if (!s || !(s as any).active) return null;
  return { user, role: (s as any).role };
}
const escRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const can = (auth: StaffAuth | null, area: string) =>
  !!auth && (auth.role === 'owner' || (area === 'products' && (auth.role === 'products' || auth.role === 'vendor')) || (area === 'orders' && auth.role === 'orders') || (area === 'any' && auth.role !== 'vendor'));

// --- customer (social account) token: `${id}.${exp}.${mac(secret, 'customer', id|exp)}` ---
export interface SocUser { id: number; provider: string; email: string; name: string }
export async function makeSocToken(secret: string, id: number, ttl = 60 * 60 * 24 * 90) {
  const exp = Math.floor(Date.now() / 1000) + ttl;
  return `${id}.${exp}.${await mac(secret, 'customer', `${id}|${exp}`)}`;
}
export async function authSoc(request: FastifyRequest, secret: string): Promise<SocUser | null> {
  const h = request.headers.authorization || '';
  const [id, exp, sig] = (h.startsWith('Bearer ') ? h.slice(7) : '').split('.');
  if (!id || !exp || !sig || Number(exp) < Date.now() / 1000) return null;
  if (!/^\d+$/.test(id) || !safeEq(sig, await mac(secret, 'customer', `${id}|${exp}`))) return null;
  const u = await SocialUser.findOne({ id: Number(id) }).lean();
  if (!u) return null;
  const a = u as any;
  return { id: a.id, provider: a.provider, email: a.email, name: a.name };
}
export async function upsertUser(provider: string, sub: string, email: string, name: string) {
  const ex = await SocialUser.findOne({ provider, sub }).lean();
  if (ex) {
    await SocialUser.updateOne({ id: (ex as any).id }, { $set: { email: email || '', name: name || '', last_login: nowUtc() } });
    return ex as any;
  }
  const id = await nextId('social_users');
  await SocialUser.create({ id, provider, sub, email: email || '', name: name || '', created: nowUtc(), last_login: nowUtc() });
  return { id, provider, email: email || '', name: name || '' };
}
export async function saveGoogleProfile(id: number, t: any) {
  const keep: any = {};
  for (const k of ['sub', 'email', 'email_verified', 'name', 'given_name', 'family_name', 'picture', 'locale', 'hd']) if (t[k] !== undefined && t[k] !== '') keep[k] = t[k];
  await SocialUser.updateOne({ id }, {
    $set: {
      picture: String(t.picture || '').slice(0, 500) || null,
      given_name: String(t.given_name || '').slice(0, 100) || null,
      family_name: String(t.family_name || '').slice(0, 100) || null,
      locale: String(t.locale || '').slice(0, 20) || null,
      email_verified: t.email_verified === 'true' || t.email_verified === true ? 1 : 0,
      profile_json: JSON.stringify(keep).slice(0, 2000),
    },
    $inc: { login_count: 1 },
  });
}

// Normalize Egyptian mobile input: Arabic-Indic digits, +20/0020 prefixes, spaces/dashes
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

// --- D1-style rate limiter on rate_log (fail-open, same semantics as live) ---
export async function tooMany(kind: string, key: unknown, limit: number, windowSec: number): Promise<boolean> {
  const k = String(key || 'unknown').slice(0, 80);
  const since = new Date(Date.now() - windowSec * 1000).toISOString().slice(0, 19).replace('T', ' ');
  try {
    await RateLog.create({ id: await nextId('rate_log'), kind, key: k, ts: nowUtc() });
    const n = await RateLog.countDocuments({ kind, key: k, ts: { $gte: since } });
    if (Math.random() < 0.01) await RateLog.deleteMany({ ts: { $lt: new Date(Date.now() - 86400000).toISOString().slice(0, 19).replace('T', ' ') } });
    return n > limit;
  } catch { return false; }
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

// --- coupons (from _coupons.js) ---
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

// --- private per-order tracking token (from _tok.js): 128 random bits, base64url ---
export const newTok = () => b64u(crypto.getRandomValues(new Uint8Array(16)));
export async function tokOf(orderId: number): Promise<string> {
  const r: any = await Order.findOne({ id: orderId }).lean();
  if (r && r.track_token) return r.track_token;
  const t = newTok();
  await Order.updateOne({ id: orderId, $or: [{ track_token: null }, { track_token: { $exists: false } }] }, { $set: { track_token: t } });
  const r2: any = await Order.findOne({ id: orderId }).lean();
  return r2 && r2.track_token ? r2.track_token : t;
}

// --- stock holds (from _hold.js). Deduct happens at ship/paid; open orders HOLD stock. ---
export const CARD_HOLD_MIN = 30;
export const FAWRY_HOLD_H = 25;
const DONE_STATUSES = ['canceled', 'returned', 'returned_shipment', 'returned_customer'];
// Mongo translation of the live HOLD_SQL
function holdFilter(now = new Date()): any {
  const cardCutoff = new Date(now.getTime() - CARD_HOLD_MIN * 60000);
  const cardCutoffStr = cardCutoff.toISOString().slice(0, 19).replace('T', ' ');
  const fawryCutoffStr = new Date(now.getTime() - FAWRY_HOLD_H * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  const nowIso = now.toISOString();
  return {
    status: { $in: ['new', 'confirmed'] },
    $or: [{ stock_deducted: 0 }, { stock_deducted: null }, { stock_deducted: { $exists: false } }],
    $and: [{
      $or: [
        // COD holds only once the team confirmed it (a new COD order stays cancellable and holds nothing)
        { status: 'confirmed', $or: [{ payment_method: null }, { payment_method: 'cod' }, { payment_method: { $exists: false } }] },
        { payment_status: 'paid' },
        // fawry pending: until pay_expires_at, else 25h from creation
        { payment_status: 'pending_fawry', $or: [{ pay_expires_at: { $gt: nowIso } }, { pay_expires_at: null, created_at: { $gt: fawryCutoffStr } }] },
        // card awaiting: 30 min window (pay_expires_at overrides when set)
        { $or: [{ payment_status: 'awaiting' }, { payment_status: null }], payment_method: { $nin: [null, 'cod'] }, created_at: { $gt: cardCutoffStr } },
        { $or: [{ payment_status: 'awaiting' }, { payment_status: null }], payment_method: { $nin: [null, 'cod'] }, pay_expires_at: { $gt: nowIso } },
      ],
    }],
  };
}
export async function heldQty(productId: number, variantId: number | null, excludeOrderId?: number): Promise<number> {
  try {
    const orders = await Order.find(holdFilter()).select({ id: 1 }).lean();
    const ids = orders.map((o: any) => o.id).filter((x: number) => x !== (excludeOrderId || -1));
    const match: any = { product_id: productId, order_id: { $in: ids } };
    if (variantId == null) match.$or = [{ variant_id: null }, { variant_id: { $exists: false } }];
    else match.variant_id = variantId;
    const rows = await OrderItem.aggregate([{ $match: match }, { $group: { _id: null, n: { $sum: '$qty' } } }]);
    return rows.length ? Number(rows[0].n) || 0 : 0;
  } catch { return 0; }
}
export async function heldMap(): Promise<{ p: Record<number, number>; v: Record<number, number> }> {
  const out: { p: Record<number, number>; v: Record<number, number> } = { p: {}, v: {} };
  try {
    const orders = await Order.find(holdFilter()).select({ id: 1 }).lean();
    const ids = orders.map((o: any) => o.id);
    const rows = await OrderItem.aggregate([
      { $match: { order_id: { $in: ids } } },
      { $group: { _id: { pid: '$product_id', vid: '$variant_id' }, n: { $sum: '$qty' } } },
    ]);
    for (const r of rows) {
      if (r._id.vid == null) out.p[r._id.pid] = (out.p[r._id.pid] || 0) + Number(r.n);
      else out.v[r._id.vid] = (out.v[r._id.vid] || 0) + Number(r.n);
    }
  } catch { /* ignore */ }
  return out;
}
// mark unpaid online orders whose window is over as expired (releases their hold)
export async function sweepHolds(): Promise<void> {
  try {
    const cands: any[] = await Order.find({
      payment_method: { $nin: [null, 'cod'] }, status: { $in: ['new', 'confirmed'] },
      $or: [{ payment_status: 'awaiting' }, { payment_status: 'pending_fawry' }, { payment_status: null }],
    }).select({ id: 1, payment_status: 1, pay_expires_at: 1, created_at: 1, payment_method: 1, pay_note: 1 }).limit(50).lean();
    const now = new Date();
    for (const r of cands) {
      const exp = r.pay_expires_at ? Date.parse(r.pay_expires_at) : NaN;
      let stale = false;
      if (r.payment_status === 'pending_fawry') stale = Number.isFinite(exp) ? exp < now.getTime() : (now.getTime() - Date.parse(String(r.created_at).replace(' ', 'T') + 'Z')) > FAWRY_HOLD_H * 3600000;
      else stale = Number.isFinite(exp) ? exp < now.getTime() : (now.getTime() - Date.parse(String(r.created_at).replace(' ', 'T') + 'Z')) > CARD_HOLD_MIN * 60000;
      if (!stale) continue;
      const note = 'انتهت مهلة الدفع وتم تحرير المخزون المحجوز لهذا الطلب';
      await Order.updateOne({ id: r.id, payment_status: { $ne: 'paid' } }, { $set: { payment_status: 'expired', pay_note: (r.pay_note ? r.pay_note + ' | ' : '') + note } });
      const { OrderEvent } = await import('../models.js');
      await OrderEvent.create({ id: await nextId('order_events'), order_id: r.id, kind: 'stock_release', value: note, by: 'system', created_at: nowUtc() });
    }
  } catch { /* best effort */ }
}
export async function orderStillFits(orderId: number): Promise<boolean> {
  const rows = await OrderItem.aggregate([{ $match: { order_id: orderId } }, { $group: { _id: { pid: '$product_id', vid: '$variant_id' }, n: { $sum: '$qty' } } }]);
  for (const r of rows) {
    let stock: number | null = null;
    if (r._id.vid != null) { const v: any = await ProductVariant.findOne({ id: r._id.vid }).lean(); stock = v ? v.stock : 0; }
    else { const p: any = await Product.findOne({ id: r._id.pid }).lean(); stock = p ? p.stock : 0; }
    if (stock == null) continue;
    const held = await heldQty(r._id.pid, r._id.vid == null ? null : r._id.vid, orderId);
    if (Number(stock) - held < Number(r.n)) return false;
  }
  return true;
}

// --- single stock authority (from _stock.js). stock_v2 setting OFF => legacy deduct-at-delivered (admin handles it). ---
export async function stockV2(): Promise<boolean> {
  try { return String(await settingGet('stock_v2')) === '1'; } catch { return false; }
}
const isCod = (o: any) => !o.payment_method || o.payment_method === 'cod';
export function wantsDeduct(o: any): boolean {
  if (DONE_STATUSES.includes(o.status)) return false;
  return isCod(o) ? ['shipped', 'delivered'].includes(o.status) : o.payment_status === 'paid';
}
export function wantsRestock(o: any): boolean {
  if (['canceled', 'returned_shipment'].includes(o.status)) return true;
  return isCod(o) && ['new', 'confirmed'].includes(o.status);
}
async function movement(pid: number, delta: number, reason: string, oid: number, note: string, by: string) {
  const { InventoryMovement } = await import('../models.js');
  await InventoryMovement.create({ id: await nextId('inventory_movements'), product_id: pid, delta, reason, order_id: oid, note, by, created_at: nowUtc() });
}
export async function deductOrder(oid: number, by: string): Promise<{ done: boolean; short?: boolean }> {
  const o: any = await Order.findOne({ id: oid }).lean();
  if (!o || o.stock_deducted) return { done: false };
  const claim = await Order.updateOne({ id: oid, $or: [{ stock_deducted: 0 }, { stock_deducted: null }, { stock_deducted: { $exists: false } }] }, { $set: { stock_deducted: 1 } });
  if (!claim.modifiedCount) return { done: false };
  const items: any[] = await OrderItem.find({ order_id: oid }).lean();
  const lines: any[] = []; let short = false;
  for (const it of items) {
    if (it.product_id == null) continue;
    const row: any = it.variant_id != null
      ? await ProductVariant.findOne({ id: it.variant_id }).lean()
      : await Product.findOne({ id: it.product_id }).lean();
    if (!row || row.stock == null) continue;
    const take = Math.min(Number(row.stock), Number(it.qty));
    const upd = [{ $set: { stock: { $max: [{ $subtract: ['$stock', take] }, 0] } } }] as any;
    if (it.variant_id != null) await ProductVariant.updateOne({ id: it.variant_id, stock: { $ne: null } }, upd);
    else await Product.updateOne({ id: it.product_id, stock: { $ne: null } }, upd);
    if (take < it.qty) short = true;
    lines.push({ p: it.product_id, v: it.variant_id ?? null, n: take });
    await movement(it.product_id, -take, 'paid_or_shipped', oid, it.variant_id != null ? 'v#' + it.variant_id : '', by);
  }
  await Order.updateOne({ id: oid }, { $set: { stock_lines: JSON.stringify(lines) } });
  if (short) {
    const msg = 'مراجعة عاجلة: المخزون لا يكفي لهذا الطلب بعد الدفع/الشحن';
    const { OrderEvent } = await import('../models.js');
    await Order.updateOne({ id: oid }, { $set: { flag: msg } });
    await OrderEvent.create({ id: await nextId('order_events'), order_id: oid, kind: 'stock_short', value: msg, by, created_at: nowUtc() });
    await tgNotify('⚠️ ' + msg + ' (طلب #' + oid + ')');
  }
  return { done: true, short };
}
export async function restockOrder(oid: number, by: string, reason?: string): Promise<{ done: boolean }> {
  const claim = await Order.updateOne({ id: oid, stock_deducted: 1 }, { $set: { stock_deducted: 0 } });
  if (!claim.modifiedCount) return { done: false };
  const o: any = await Order.findOne({ id: oid }).lean();
  let lines: any[] | null = null;
  try { lines = o && o.stock_lines ? JSON.parse(o.stock_lines) : null; } catch { lines = null; }
  if (!lines) lines = (await OrderItem.find({ order_id: oid }).lean()).map((r: any) => ({ p: r.product_id, v: r.variant_id ?? null, n: r.qty }));
  for (const l of lines) {
    if (l.p == null || !(l.n > 0)) continue;
    if (l.v != null) await ProductVariant.updateOne({ id: l.v, stock: { $ne: null } }, { $inc: { stock: l.n } });
    else await Product.updateOne({ id: l.p, stock: { $ne: null } }, { $inc: { stock: l.n } });
    await movement(l.p, l.n, reason || 'restock', oid, l.v != null ? 'v#' + l.v : '', by);
  }
  await Order.updateOne({ id: oid }, { $set: { stock_lines: null } });
  return { done: true };
}
export async function syncStock(oid: number, by: string): Promise<unknown> {
  if (!(await stockV2())) return null; // legacy mode: admin deducts at delivered (see admin routes)
  const o: any = await Order.findOne({ id: oid }).lean();
  if (!o) return null;
  if (wantsRestock(o)) return restockOrder(oid, by, 'restock_' + o.status);
  if (wantsDeduct(o)) return deductOrder(oid, by);
  return null;
}

// --- Telegram notifications (fail-safe, never blocks). Disabled without bot settings. ---
export async function tgNotify(text: string): Promise<void> {
  try {
    const token = await settingGet('telegram_bot_token');
    const chat = await settingGet('telegram_orders_chat_id');
    if (!token || !chat) return;
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: chat, text }), signal: AbortSignal.timeout(3500),
    });
  } catch { /* never break the request */ }
}
export async function payEvent(orderId: number, text: string): Promise<void> {
  try {
    const t = String(text);
    const k = /تم استلام الدفع/.test(t) ? 'paid' : /فشلت|انتهت مهلة/.test(t) ? 'failed' : '';
    if (k) await tgNotify(k === 'paid' ? 'تم استلام الدفع' : t);
    const { OrderEvent } = await import('../models.js');
    await OrderEvent.create({ id: await nextId('order_events'), order_id: orderId, kind: 'payment', value: String(text).slice(0, 200), by: 'xpay', created_at: nowUtc() });
  } catch { /* ignore */ }
}

// --- activity log (from _audit.js): who did what, never secrets ---
const clip = (v: unknown, n = 120) => String(v ?? '').replace(/[\r\n]+/g, ' ').slice(0, n);
export async function logActivity(actor: unknown, role: unknown, kind: string, action: string, target: unknown, summary: unknown): Promise<void> {
  try {
    await ActivityLog.create({ id: await nextId('activity_log'), ts: nowUtc(), actor: clip(actor, 60), role: clip(role, 20), kind, action, target: clip(target, 80), summary: clip(summary, 300) });
    if (Math.random() < 0.01) {
      const max = await ActivityLog.findOne().sort({ id: -1 }).lean();
      if (max) await ActivityLog.deleteMany({ id: { $lt: (max as any).id - 50000 } });
    }
  } catch { /* logging must never break the request */ }
}

// --- guard: blocked customers + delivery zones (from _guard.js) ---
export const normAr = (s: unknown) => String(s || '').toLowerCase().replace(/[ً-ٰٟـ]/g, '').replace(/[أإآ]/g, 'ا').replace(/ة/g, 'ه').replace(/ى/g, 'ي').replace(/\s+/g, ' ').trim();
export function km(lat1: number, lng1: number, lat2: number, lng2: number): number {
  const R = 6371, r = (d: number) => (d * Math.PI) / 180;
  const a = Math.sin(r(lat2 - lat1) / 2) ** 2 + Math.cos(r(lat1)) * Math.cos(r(lat2)) * Math.sin(r(lng2 - lng1) / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(a));
}
export async function checkGuard(x: { phone: string; dev: string; gov: string; addr: string; lat: number; lng: number; hasLoc: boolean; socId: number | null; method: string }): Promise<{ block?: string; zone?: string; method?: string; flag?: string }> {
  const p = normPhone(x.phone);
  const bl: any[] = await BlockedCustomer.find({ active: 1 }).lean();
  const blockedMethods: string[] = [];
  for (const b of bl) {
    let ds: string[] = []; try { ds = JSON.parse(b.devices || '[]'); } catch { /* */ }
    if (b.device) ds.push(b.device);
    const hit = (b.phone && normPhone(b.phone) === p) || (x.dev && ds.includes(x.dev)) || (x.socId && b.social_id && Number(b.social_id) === Number(x.socId));
    if (!hit) continue;
    let ms: string[] = []; try { ms = JSON.parse(b.methods || '[]'); } catch { /* */ }
    if (!ms.length) return { block: 'unavailable' };
    for (const m of ms) blockedMethods.push(m);
  }
  if (x.method && blockedMethods.includes(x.method)) return { block: 'method_blocked', method: x.method };
  const zs: any[] = await DeliveryZone.find({ active: 1 }).lean();
  const text = normAr(x.gov + ' ' + x.addr);
  const flags: string[] = [];
  for (const z of zs) {
    let hit = false;
    if (x.hasLoc && z.lat != null && z.lng != null && z.radius_km > 0 && km(x.lat, x.lng, z.lat, z.lng) <= z.radius_km) hit = true;
    if (!hit && z.keywords) hit = String(z.keywords).split(/[,،\n]/).map(normAr).filter(Boolean).some((k) => text.includes(k));
    if (!hit) continue;
    if (z.action === 'block') return { block: 'zone_blocked', zone: z.name };
    flags.push(z.name);
  }
  return flags.length ? { flag: 'مراجعة: منطقة ' + flags.join('، ') } : {};
}

// --- saved addresses (from _addr.js) ---
export const LANDMARK = ' — علامة مميزة:';
export const baseAddr = (a: unknown) => String(a || '').split(LANDMARK)[0].trim();
export async function saveAddress(custId: number, x: { gov: string; addr: string; type: string | null; lat: number | null; lng: number | null; win: string | null; at?: string }): Promise<number | null> {
  const full = String(x.addr || '').trim(); const base = baseAddr(full);
  if (!custId || !x.gov || base.length < 5) return null;
  const lm = full.includes(LANDMARK) ? full.split(LANDMARK)[1].trim() : null;
  const h = await addrHash(x.gov, base);
  const hasLoc = Number.isFinite(Number(x.lat)) && Number.isFinite(Number(x.lng)) && !!(Number(x.lat) || Number(x.lng));
  const ex: any = await CustomerAddress.findOne({ customer_id: custId, addr_hash: h }).lean();
  if (ex) {
    const $set: any = { use_count: (ex.use_count || 1) + 1 };
    if (x.at) $set.last_used_at = x.at; else $set.last_used_at = nowUtc();
    if (x.type) $set.address_type = x.type;
    if (x.win) $set.delivery_window = x.win;
    if (lm) $set.landmark = lm;
    if (hasLoc) { $set.lat = Number(x.lat); $set.lng = Number(x.lng); }
    await CustomerAddress.updateOne({ id: ex.id }, { $set });
    return ex.id;
  }
  const n = await CustomerAddress.countDocuments({ customer_id: custId });
  if (n >= 10) {
    const old = await CustomerAddress.findOne({ customer_id: custId, is_default: 0 }).sort({ last_used_at: 1, created_at: 1 }).lean();
    if (old) await CustomerAddress.deleteOne({ id: (old as any).id });
  }
  const id = await nextId('customer_addresses');
  await CustomerAddress.create({
    id, customer_id: custId, governorate: x.gov, address: base, address_type: x.type || null,
    lat: hasLoc ? Number(x.lat) : null, lng: hasLoc ? Number(x.lng) : null, delivery_window: x.win || null,
    is_default: n ? 0 : 1, addr_hash: h, use_count: 1, last_used_at: x.at || nowUtc(), landmark: lm, created_at: nowUtc(),
  });
  return id;
}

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

// --- reviews helpers (from _rev.js) ---
export const REV_STATUS: Record<string, string> = { pending: 'بانتظار الاعتماد', published: 'منشور', hidden: 'مخفي' };
export function shortName(n: unknown): string {
  const p = String(n || '').trim().split(/\s+/).filter(Boolean);
  if (!p.length) return 'عميل';
  return p.length > 1 ? p[0] + ' ' + p[p.length - 1].charAt(0) + '.' : p[0];
}

// --- payment rules (from _payrules.js). Admin-editable JSON in settings.payment_rules. ---
export const METHODS = ['cod', 'card', 'fawry'];
const GOVS: Record<string, [number, number, string?]> = {
  'القاهرة': [30.05, 31.25, 'gc'], 'الجيزة': [30.01, 31.21, 'gc'], 'القليوبية': [30.18, 31.2, 'gc'], 'الإسكندرية': [31.2, 29.92], 'البحيرة': [31.0, 30.45], 'الدقهلية': [31.05, 31.38], 'الشرقية': [30.6, 31.5],
  'الغربية': [30.87, 31.03], 'المنوفية': [30.55, 30.99], 'كفر الشيخ': [31.11, 30.94], 'دمياط': [31.42, 31.81], 'بورسعيد': [31.26, 32.3], 'الإسماعيلية': [30.6, 32.27], 'السويس': [29.97, 32.55],
  'شمال سيناء': [31.13, 33.8], 'جنوب سيناء': [28.24, 33.62], 'الفيوم': [29.31, 30.84], 'بني سويف': [29.07, 31.1], 'المنيا': [28.11, 30.75], 'أسيوط': [27.18, 31.18], 'سوهاج': [26.56, 31.7],
  'قنا': [26.16, 32.72], 'الأقصر': [25.7, 32.64], 'أسوان': [24.09, 32.9], 'البحر الأحمر': [27.26, 33.81], 'الوادي الجديد': [25.44, 30.55], 'مطروح': [31.35, 27.24],
};
const normGov = (s: unknown) => String(s || '').replace(/[أإآ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').replace(/\s+/g, ' ').trim();
const GN: Record<string, [number, number, string?]> = Object.fromEntries(Object.entries(GOVS).map(([k, v]) => [normGov(k), v]));
const kmH = (a: number, b: number, c: number, d: number) => { const r = Math.PI / 180, x = (c - a) * r, y = (d - b) * r; const h = Math.sin(x / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin(y / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
export function pinMismatch(gov: string, lat: number, lng: number): boolean {
  const g = GN[normGov(gov)]; if (!g || !Number.isFinite(lat) || !Number.isFinite(lng) || (!lat && !lng)) return false;
  let best: [number, number, string?] | null = null, bd = 1e9;
  for (const v of Object.values(GN)) { const d = kmH(lat, lng, v[0], v[1]); if (d < bd) { bd = d; best = v; } }
  const own = kmH(lat, lng, g[0], g[1]);
  if (best === g || (g[2] && best && best[2] === g[2])) return false;
  return own > 60;
}
export async function loadRules(): Promise<any[]> {
  try { const v = await settingGet('payment_rules'); const a = JSON.parse(v || '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
}
export function evalRules(rules: any[], ctx: any): { allowed: string[]; reasons: string[]; hit: string[] } {
  let allowed = new Set(METHODS); const reasons: string[] = [], hit: string[] = [];
  for (const r of rules || []) {
    if (!r.on) continue; const c = r.if || {};
    if (c.total_min != null && !(ctx.total >= c.total_min)) continue;
    if (c.total_max != null && !(ctx.total <= c.total_max)) continue;
    if (c.govs && c.govs.length && !c.govs.some((g: string) => normGov(g) === normGov(ctx.gov))) continue;
    if (c.tag && !(ctx.tags || []).includes(c.tag)) continue;
    if (c.customer === 'new' && ctx.returning) continue;
    if (c.customer === 'returning' && !ctx.returning) continue;
    if (c.pin_mismatch && !pinMismatch(ctx.gov, ctx.lat, ctx.lng)) continue;
    const before = allowed.size; allowed = new Set([...allowed].filter((m) => (r.allow || []).includes(m)));
    hit.push(r.id); if (allowed.size < before || before === 0) reasons.push(r.msg || 'بعض طرق الدفع غير متاحة لهذا الطلب');
  }
  return { allowed: [...allowed], reasons: [...new Set(reasons)], hit };
}
export const onlineTypes = (allowed: string[]) => (METHODS.every((m) => allowed.includes(m)) ? null : ['card', 'fawry'].filter((m) => allowed.includes(m)));
export async function buildCtx(x: { total: number; gov: string; productIds: number[]; phone: string; lat: number; lng: number }) {
  const tags = new Set<string>();
  for (const id of (x.productIds || []).slice(0, 50)) {
    try {
      const p: any = await Product.findOne({ id: Number(id) }).lean();
      String((p && p.tags) || '').toLowerCase().replace(/[\[\]"']/g, '').split(/[,،|;\n]+/).forEach((t) => { const tt = t.trim(); if (tt) tags.add(tt); });
    } catch { /* ignore */ }
  }
  let returning = false; const d = digits(x.phone);
  if (d) { try { returning = !!(await Order.findOne({ phone: d, status: { $nin: ['cancelled', 'canceled'] } }).lean()); } catch { /* */ } }
  return { total: Number(x.total) || 0, gov: x.gov, tags: [...tags], returning, lat: Number(x.lat), lng: Number(x.lng) };
}

// --- OTP helpers (from otp/_otp.js). Inert without secrets; a DEV_OTP_CODE env enables a local sign-in. ---
export const waConfigured = (env: any) => !!(env.WA_PHONE_NUMBER_ID && env.WA_ACCESS_TOKEN && env.WA_TEMPLATE_NAME);
export const mailConfigured = (env: any) => !!(env.RESEND_API_KEY && env.OTP_EMAIL_FROM);
export const codeHash = (secret: string, phone: string, code: string) => mac(secret, 'otp', `${phone}|${code}`);
export const newCode = () => String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0');
export async function sendWhatsApp(env: any, phone: string, code: string): Promise<boolean> {
  const to = '2' + phone;
  const r = await fetch(`https://graph.facebook.com/v21.0/${env.WA_PHONE_NUMBER_ID}/messages`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.WA_ACCESS_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messaging_product: 'whatsapp', to, type: 'template',
      template: {
        name: env.WA_TEMPLATE_NAME, language: { code: env.WA_TEMPLATE_LANG || 'ar' },
        components: [
          { type: 'body', parameters: [{ type: 'text', text: code }] },
          { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] },
        ],
      },
    }),
  });
  return r.ok;
}
export async function sendEmail(env: any, email: string, code: string): Promise<boolean> {
  const r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: env.OTP_EMAIL_FROM, to: [email], subject: 'رمز التحقق من باندا كيدز',
      html: `<div dir="rtl" style="font-family:sans-serif"><p>رمز التحقق الخاص بكم:</p><h2 style="letter-spacing:4px">${code}</h2><p>صالح لمدة 5 دقائق. لا تشاركوه مع أي شخص.</p></div>`,
    }),
  });
  return r.ok;
}

// --- theme overrides (from _theme.js + theme.css.js) ---
import themeJson from '../theme.json' with { type: 'json' };
const theme: any = themeJson;
const NUM = '-?\\d{1,4}(?:\\.\\d{1,3})?';
const RE = {
  color: new RegExp('^(?:#[0-9a-fA-F]{3,8}|rgba?\\(\\s*\\d{1,3}\\s*,\\s*\\d{1,3}\\s*,\\s*\\d{1,3}\\s*(?:,\\s*(?:0|1|0?\\.\\d{1,3}|1\\.0)\\s*)?\\))$'),
  len: new RegExp('^' + NUM + '(?:px|rem|em)?$'),
  weight: /^[1-9]00$/,
  time: /^\d{1,4}ms$/,
  family: /^[\w؀-ۿ '",-]{1,120}$/,
  shadow: new RegExp('^(?:inset )?(?:' + NUM + '(?:px)? ){2,4}(?:#[0-9a-fA-F]{3,8}|rgba?\\([\\d.,\\s]{5,40}\\))(?:, ?(?:inset )?(?:' + NUM + '(?:px)? ){2,4}(?:#[0-9a-fA-F]{3,8}|rgba?\\([\\d.,\\s]{5,40}\\))){0,2}$'),
  num: /^-?\d{1,4}(?:\.\d{1,2})?$/,
};
export const THEME_GROUPS: Record<string, { src: () => any; prefix: string; re: RegExp; dark?: boolean }> = {
  'color.light': { src: () => theme.color.light, prefix: '', re: RE.color, dark: false },
  'color.dark': { src: () => theme.color.dark, prefix: '', re: RE.color, dark: true },
  'color.palette': { src: () => theme.color.palette, prefix: 'color-', re: RE.color },
  'font.family': { src: () => theme.font.family, prefix: 'font-', re: RE.family },
  'font.size': { src: () => theme.font.size, prefix: 'fs-', re: RE.len },
  'font.weight': { src: () => theme.font.weight, prefix: 'fw-', re: RE.weight },
  'space.px': { src: () => theme.space.px, prefix: 'sp-', re: RE.len },
  'size': { src: () => theme.size, prefix: 'size-', re: RE.len },
  'radius': { src: () => theme.radius, prefix: 'r-', re: RE.len },
  'shadow': { src: () => theme.shadow, prefix: 'shadow-', re: RE.shadow },
  'motion': { src: () => theme.motion, prefix: 'dur-', re: RE.time },
};
const SAFE = /^[^<>"\\\u0000-\u001f]+$/;
export const BRAND: Record<string, (v: string) => boolean> = {
  name: (v) => SAFE.test(v) && v.length <= 80,
  homeTitle: (v) => SAFE.test(v) && v.length <= 120,
  homeDescription: (v) => SAFE.test(v) && v.length <= 300,
  ogImage: (v) => SAFE.test(v) && v.length <= 300 && /^(\/[\w\-./%]+|https:\/\/[^\s]+)$/.test(v),
  themeColor: (v) => /^#[0-9a-fA-F]{6}$/.test(v),
};
export function themeValidate(input: any): any {
  const out: any = {};
  if (!input || typeof input !== 'object') return out;
  for (const [g, vals] of Object.entries(input)) {
    if (g === 'brand') {
      if (!vals || typeof vals !== 'object') continue;
      for (const [k, v] of Object.entries(vals as any)) {
        if (!Object.prototype.hasOwnProperty.call(BRAND, k) || typeof v !== 'string') continue;
        const x = v.trim(); if (!x) continue;
        if (!BRAND[k](x)) throw new Error('bad value for brand.' + k);
        if (x === String(theme.brand[k])) continue;
        (out.brand = out.brand || {})[k] = x;
      }
      continue;
    }
    const def = THEME_GROUPS[g];
    if (!def || !vals || typeof vals !== 'object') continue;
    const allowed = def.src();
    for (const [k, v] of Object.entries(vals as any)) {
      if (!Object.prototype.hasOwnProperty.call(allowed, k) || typeof v !== 'string') continue;
      const s = v.trim();
      if (!def.re.test(s)) throw new Error('bad value for ' + g + '.' + k);
      if (s === String(allowed[k])) continue;
      (out[g] = out[g] || {})[k] = s;
    }
  }
  return out;
}
export function themeToCss(ov: any): string {
  let light = '', dark = '';
  for (const [g, vals] of Object.entries(ov || {})) {
    const def = THEME_GROUPS[g]; if (!def) continue;
    for (const [k, v] of Object.entries(vals as any)) {
      if (!def.re.test(v as string) || !/^[a-z0-9-]+$/i.test(k)) continue;
      const line = `--${def.prefix}${k}:${v};`;
      if (def.dark) dark += line; else light += line;
    }
  }
  return (light ? `:root{${light}}` : '') + (dark ? `html[data-theme="dark"]{${dark}}` : '');
}
export async function loadOverrides(): Promise<any> {
  try { const v = await settingGet('theme_overrides'); return v ? JSON.parse(v) : {}; } catch { return {}; }
}
export async function loadOverrideText(): Promise<string> {
  try { const t = (await settingGet('theme_overrides')) || ''; return t === '{}' ? '' : t; } catch { return ''; }
}
export function themeVersion(text: string): string { let h = 2166136261; for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); }
export function applyBrandOverrides(head: string, ov: any): string {
  // used by the HTML renderer: brand overrides patch meta values in the built index.html
  const b = (ov && ov.brand) || {};
  let out = head;
  if (b.name) out = out.split('Panda Kids Store').join(b.name);
  if (b.homeTitle) out = out.replace(/<title>[^<]*<\/title>/, '<title>' + b.homeTitle + '</title>');
  if (b.themeColor) out = out.replace(/<meta name="theme-color" content="#[0-9a-fA-F]{6}"/, '<meta name="theme-color" content="' + b.themeColor + '"');
  return out;
}

// --- staff passwords: SHA-256(salt:password) hex, same as the live store ---
const tePw = new TextEncoder();
/** Password hash: scrypt (memory-hard) in the `s1$` format. Old single-pass SHA-256 hashes still verify and are upgraded at the next sign-in. */
const scryptAsync = (pw: string, salt: string) => new Promise<string>((res, rej) => crypto.scrypt(pw.normalize('NFKC'), salt, 32, { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 }, (e, k) => (e ? rej(e) : res(k.toString('hex')))));
export async function hashPassword(salt: string, password: string): Promise<string> {
  return 's1$' + (await scryptAsync(String(password), String(salt)));
}
async function legacyHash(salt: string, password: string): Promise<string> {
  const d = await crypto.subtle.digest('SHA-256', tePw.encode(`${salt}:${password}`));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
/** True when `password` matches the stored hash (either format). Always does the same work for a missing account. */
export async function verifyPassword(stored: string | undefined, salt: string | undefined, password: string): Promise<boolean> {
  const st = String(stored || ''), sl = String(salt || 'x'.repeat(24));
  if (st.startsWith('s1$')) return safeEq(await hashPassword(sl, password), st);
  const ok = safeEq(await legacyHash(sl, password), st);
  await hashPassword(sl, password); // keep timing similar for unknown users
  return ok && st !== '';
}
export const needsUpgrade = (stored: string | undefined) => !String(stored || '').startsWith('s1$');
export function newSalt(): string {
  const b = new Uint8Array(12);
  crypto.getRandomValues(b);
  return [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
}
