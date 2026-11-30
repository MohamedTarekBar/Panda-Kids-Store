// Order placement use case. Extracted from the POST /api/orders route handler: same rules, same order of checks,
// same responses. Early exits return { status, body } instead of writing to the reply.
import type { FastifyRequest } from 'fastify';
import { consumeProof } from '../lib/phoneproof.js';
import {
  Product, ProductVariant, Shipping, Customer, Order, OrderItem, CartLead, Event, nextId, nowUtc, settingGet,
} from '../models.js';
import {
  waConfigured, mailConfigured,
  normPhone, digits, tooMany, clientIp, retryAfter, addrHash, ipFingerprint, validateCoupon, recordRedemption, tokOf,
  heldQty, sweepHolds, checkGuard, saveAddress, affByCode, cookieRef, recordAffOrder, buildCtx, evalRules, loadRules,
  onlineTypes, pinMismatch, authSoc, authRole, logActivity, tgNotify,
} from '../lib/live.js';
import { loginRequired } from '../routes/authcust.js';

/** QA preview key from env; empty = off. */
export const isTestKey = (env: { TEST_PREVIEW_KEY?: string }, v: unknown) => !!env.TEST_PREVIEW_KEY && typeof v === 'string' && v === env.TEST_PREVIEW_KEY;
export interface OrderResult { status: number; body: unknown }
const out = (body: unknown, status = 200): OrderResult => ({ status, body });
/** Text field: only strings and numbers count; objects/arrays become empty so '[object Object]' is never stored. */
const clean = (s: unknown, n = 200) => (typeof s === 'string' || typeof s === 'number' ? String(s).trim().slice(0, n) : '');

export class OrderService {
  constructor(private readonly env: any) {}

  /** Phones with an order being placed right now. Closes the read-then-write gap in the duplicate guard (one API process). */
  private readonly inflight = new Set<string>();

  async place(req: FastifyRequest): Promise<OrderResult> {
    const raw: any = req.body && typeof req.body === 'object' ? req.body : {};
    const key = normPhone(raw.phone);
    if (/^01\d{9}$/.test(key)) {
      if (this.inflight.has(key)) return out({ error: 'rate_limited', retry_after: 5 }, 429);
      this.inflight.add(key);
      try { return await this.placeInner(req); } finally { this.inflight.delete(key); }
    }
    return this.placeInner(req);
  }

  /** After the order rows exist, confirm no line is over-committed (two buyers racing for the last unit). If it is, undo this order. */
  private async stockHeld(oid: number, lines: any[]): Promise<{ product: string } | null> {
    for (const l of lines) {
      const p: any = l.variant_id == null ? await Product.findOne({ id: l.product_id }).lean() : null;
      const v: any = l.variant_id != null ? await ProductVariant.findOne({ id: l.variant_id }).lean() : null;
      const stock = l.variant_id != null ? v?.stock : p?.stock;
      if (stock == null) continue;
      if ((await heldQty(l.product_id, l.variant_id ?? null)) > Number(stock)) return { product: l.name };
    }
    return null;
  }

  private async placeInner(req: FastifyRequest): Promise<OrderResult> {
    const env = this.env;
    let b: any;
    try { b = typeof req.body === 'object' ? req.body : JSON.parse(String(req.body)); } catch { return out({ error: 'bad json' }, 400); }
    const soc = await authSoc(req, env.TOKEN_SECRET);
    if (!soc && loginRequired(env)) return out({ error: 'login_required' }, 401);
    const name = clean(b.customer_name, 100);
    const phone = normPhone(b.phone);
    const gov = clean(b.governorate, 60), addr = clean(b.address, 300), notes = clean(b.notes, 500);
    let coupon = clean(b.coupon, 40).toUpperCase();
    const lat = Number(b.lat), lng = Number(b.lng);
    const hasLoc = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !!(lat || lng);
    const addrType = b.address_type === 'work' ? 'work' : (b.address_type === 'home' ? 'home' : null);
    const delWindow = clean(b.delivery_window, 40) || null;
    const recName = clean(b.recipient_name, 80) || null, delNote = clean(b.delivery_note, 200) || null;
    const altRaw = String(b.alt_phone || '').trim(); const altPhone = altRaw ? normPhone(altRaw) : '';
    if (altRaw && !/^01[0125]\d{8}$/.test(altPhone)) return out({ error: 'bad_alt_phone' }, 400);
    const items = Array.isArray(b.items) ? b.items.slice(0, 50) : [];

    // honeypot + too-fast submit: look like success, store nothing
    const fakeCode = 'P-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + String(Math.floor(1000 + Math.random() * 9000));
    if (clean(b.website, 60) || (Number.isFinite(Number(b.t)) && Number(b.t) > 0 && Number(b.t) < 1500)) {
      return out({ ok: true, code: fakeCode, total: 0, shipping_fee: 0, discount: 0, payment: { method: 'cod' } }, 201);
    }
    if (!name || !/^01\d{9}$/.test(phone) || !gov || !addr || !items.length)
      return out({ error: 'missing or invalid fields' }, 400);

    try {
      const dev = clean(b.device_id, 60);
      const guard = await checkGuard({ phone, dev, gov, addr, lat, lng, hasLoc, socId: soc ? soc.id : null, method: b.payment_method === 'xpay' ? 'xpay' : 'cod' });
      if (guard.block) {
        void logActivity('النظام', '', guard.block === 'unavailable' ? 'customer' : 'zone', 'blocked_attempt', phone, guard.block === 'unavailable' ? `طلب مرفوض من عميل محظور (${phone})` : `طلب مرفوض: خارج منطقة التوصيل «${guard.zone}» (${phone})`);
        if (guard.block === 'method_blocked') return out({ error: 'method_blocked', method: guard.method }, 403);
        return out(guard.block === 'unavailable' ? { error: 'unavailable' } : { error: 'zone_blocked', zone: guard.zone }, guard.block === 'unavailable' ? 403 : 400);
      }
      let fee = Number(env.SHIPPING_FEE || 0);
      const shipRow: any = await Shipping.findOne({ governorate: gov }).lean();
      if (shipRow) {
        if (!Number(shipRow.active)) return out({ error: 'gov_closed', governorate: gov }, 400);
        fee = Number(shipRow.fee) || 0;
      }
      await sweepHolds();
      const authz = (req.headers.authorization || '').length > 20 ? await authRole(req, env.TOKEN_SECRET).catch(() => null) : null;
      if (coupon && !soc && !authz) { const afc = await affByCode(coupon); if (!afc) return out({ error: 'coupon', reason: 'login_required' }, 400); }
      const priced = await this.priceItems(items, clean, !!authz);
      if ('status' in priced) return priced;
      const { lines, subtotal, cardOnly } = priced;

      if (soc && soc.provider === 'demo') {
        return out({ ok: true, demo: true, code: 'DEMO-' + String(Math.floor(1000 + Math.random() * 9000)), total: subtotal + fee, shipping_fee: fee, discount: 0, payment: { method: 'cod' } }, 201);
      }

      // duplicate guard: a re-submit inside 3 minutes returns the original order
      {
        const since = new Date(Date.now() - 3 * 60000).toISOString().slice(0, 19).replace('T', ' ');
        const recent: any[] = await Order.find({ phone: digits(phone), created_at: { $gte: since } }).sort({ id: -1 }).lean();
        for (const ro of recent) {
          const its: any[] = await OrderItem.find({ order_id: ro.id }).sort({ product_id: 1, variant_id: 1, qty: 1 }).lean();
          const mine = lines.map((l) => ({ product_id: l.product_id, variant_id: l.variant_id, qty: l.qty })).sort((x, y) => x.product_id - y.product_id || (x.variant_id || 0) - (y.variant_id || 0) || x.qty - y.qty);
          if (JSON.stringify(its.map((i) => ({ product_id: i.product_id, variant_id: i.variant_id ?? null, qty: i.qty }))) === JSON.stringify(mine)) {
            return out({ ok: true, code: ro.code, track_token: await tokOf(ro.id).catch(() => ''), total: ro.total, shipping_fee: ro.shipping_fee, discount: ro.discount, duplicate: true, payment: ro.payment_method === 'instapay' ? { method: 'instapay', status: ro.payment_status, amount: ro.total, reference: ro.code } : (ro.payment_method === 'xpay' ? { method: 'xpay', status: ro.payment_status, amount: ro.total } : { method: 'cod' }) }, 200);
          }
        }
      }

      const ip = clientIp(req);
      const isAdmin = !!authz;
      const isTest = isAdmin || (isTestKey(env, b.tp));
      if (!isTest && await tooMany('order_phone', phone, 3, 600)) return out({ error: 'rate_limited', retry_after: await retryAfter('order_phone', phone, 600) }, 429);
      if (!isTest && dev && await tooMany('order_dev', dev, 8, 3600)) return out({ error: 'rate_limited', retry_after: await retryAfter('order_dev', dev, 3600) }, 429);
      if (!isTest && !dev && await tooMany('order_ip', ip, 30, 3600)) return out({ error: 'rate_limited', retry_after: await retryAfter('order_ip', ip, 3600) }, 429);

      let custId: number | null = null;
      {
        const ex: any = await Customer.findOne({ phone }).lean();
        if (ex) { custId = ex.id; await Customer.updateOne({ id: ex.id }, { $set: { name } }); }
        else { custId = await nextId('customers'); await Customer.create({ id: custId, phone, name, created_at: nowUtc() }); }
      }

      let discount = 0;
      const aHash = await addrHash(gov, addr);
      let affCode = '';
      if (coupon) { const af = await affByCode(coupon); if (af) { affCode = af.code; coupon = ''; } }
      if (!affCode) affCode = cookieRef(req) || clean(b.ref, 40).toUpperCase().replace(/[^A-Z0-9-]/g, '');
      if (coupon) {
        const v = await validateCoupon({ code: coupon, subtotal, customerId: custId as number, phone, addrHash: aHash, device: dev, socId: soc ? soc.id : null, ipHash: await ipFingerprint(ip) });
        if (!v.ok) return out({ error: 'coupon', reason: v.reason, min: (v as any).min }, 400);
        discount = v.discount;
      }

      let freeApplied = false;
      try {
        const over = Number(await settingGet('free_shipping_over')) || 0;
        if (over > 0 && (subtotal - discount) >= over) { fee = 0; freeApplied = true; }
      } catch { /* */ }
      let code = '';
      for (let i = 0; i < 8; i++) {
        code = 'P-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + String(Math.floor(1000 + Math.random() * 9000));
        if (!(await Order.exists({ code }))) break;
      }
      const total = Math.max(0, subtotal - discount) + fee;
      const shippingPending = !shipRow && !freeApplied && !(Number(env.SHIPPING_FEE) > 0);
      if (b.expected_total != null && Number.isFinite(Number(b.expected_total)) && Math.abs(Number(b.expected_total) - total) > 0.001) return out({ error: 'total_changed', total }, 409);

      const MAXV = Number(env.MAX_ORDER_VALUE) || 20000;
      if (total > MAXV) return out({ error: 'order_too_large', max: MAXV }, 400);
      const fraud = await this.fraudFlags({ b, phone, dev, hasLoc, gov, lat, lng, total });
      const flagTxt = [guard.flag, ...fraud].filter(Boolean).join(' | ').slice(0, 300) || null;

      let payTypes: string[] | null = null;
      {
        const rules = await loadRules();
        if (rules.some((r) => r.on)) {
          const pr = evalRules(rules, await buildCtx({ total, gov, productIds: lines.map((l) => l.product_id), phone, lat, lng }));
          const want = b.payment_method === 'xpay' ? ['card', 'fawry'] : ['cod'];
          if (!want.some((m) => pr.allowed.includes(m))) return out({ error: 'payment_not_allowed', allowed: pr.allowed, reasons: pr.reasons }, 409);
          if (b.payment_method === 'xpay') payTypes = onlineTypes(pr.allowed);
        }
      }

      let payMethod = 'cod', payStatus: string | null = null, ipa = '';
      if (b.payment_method === 'instapay' && !shippingPending) {
        if ((await settingGet('instapay_enabled')) === '1') {
          const ip2 = await settingGet('instapay_ipa');
          if (ip2) { payMethod = 'instapay'; payStatus = 'awaiting'; ipa = ip2; }
        }
      }
      if (b.payment_method === 'xpay' && payMethod === 'cod' && env.XPAY_SECRET_KEY && !shippingPending) {
        if ((await settingGet('xpay_enabled')) === '1') { payMethod = 'xpay'; payStatus = 'awaiting'; }
      }
      if (cardOnly && payMethod !== 'xpay') return out({ error: 'card_only_unavailable' }, 409);

      // Risk-based phone check: decided here on the server from config + the order itself; the client cannot opt out.
      let riskFlag = flagTxt;
      {
        const overT = Number(env.OTP_ORDER_OVER) || 0;
        const reason = overT > 0 && total >= overT ? 'large_order' : (env.OTP_ON_FLAGS === '1' && fraud.length ? 'flagged' : '');
        if (reason && !isTest) {
          if (waConfigured(env) || mailConfigured(env)) {
            const okPhone = await consumeProof(env.TOKEN_SECRET, b.phone_proof, 'order', phone);
            if (!okPhone) return out({ error: 'otp_required', reason }, 403);
          } else riskFlag = [flagTxt, 'مراجعة: طلب عالي الخطورة بدون تأكيد الموبايل (التأكيد غير متاح)'].filter(Boolean).join(' | ').slice(0, 300);
        }
      }
      const oid = await nextId('orders');
      await Order.create({
        id: oid, code, customer_name: name, phone, governorate: gov, address: addr, notes,
        subtotal, shipping_fee: fee, discount, coupon: coupon || null, total,
        lat: hasLoc ? lat : null, lng: hasLoc ? lng : null, address_type: addrType, delivery_window: delWindow,
        recipient_name: recName, alt_phone: altPhone || null, delivery_note: delNote,
        customer_id: custId, address_id: null, payment_method: payMethod, payment_status: payStatus,
        device_id: dev || null, flag: riskFlag, shipping_pending: shippingPending ? 1 : 0,
        social_user_id: soc ? soc.id : null, pay_types: payTypes && payMethod === 'xpay' ? payTypes.join(',') : null,
        created_at: nowUtc(),
      });
      if (guard.flag) void logActivity('النظام', '', 'zone', 'flagged', code, `طلب ${code} اتعلّم للمراجعة (${guard.flag})`);
      const trackToken = await tokOf(oid).catch(() => '');
      const em = (soc && soc.email ? String(soc.email).toLowerCase() : '') || clean(b.email, 120).toLowerCase();
      if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) await Order.updateOne({ id: oid }, { $set: { customer_email: em } });
      try {
        const aid = await saveAddress(custId as number, { gov, addr, type: addrType, lat: hasLoc ? lat : null, lng: hasLoc ? lng : null, win: delWindow });
        if (aid) await Order.updateOne({ id: oid }, { $set: { address_id: aid } });
      } catch { /* ignore */ }
      for (const l of lines) {
        await OrderItem.create({ id: await nextId('order_items'), order_id: oid, product_id: l.product_id, code: l.code, name: l.name, size: l.size, color: l.color, variant_id: l.variant_id, qty: l.qty, price: l.price });
      }
      const over = await this.stockHeld(oid, lines);
      if (over) {
        await OrderItem.deleteMany({ order_id: oid });
        await Order.deleteOne({ id: oid });
        return out({ error: 'out_of_stock', product: over.product, left: 0 }, 400);
      }
      try {
        const vendors = [...new Set(lines.map((l) => l.vendor).filter(Boolean))] as string[];
        const { VendorSubOrder } = await import('../models.js');
        for (const v of vendors) {
          const ex = await VendorSubOrder.findOne({ order_id: oid, vendor: v }).lean();
          if (!ex) await VendorSubOrder.create({ id: await nextId('vendor_suborders'), order_id: oid, vendor: v, status: 'new', created_at: nowUtc() });
        }
      } catch { /* */ }
      await CartLead.deleteMany({ phone: digits(phone) });
      await Event.create({ id: await nextId('events'), type: 'order_placed', ref: code, created_at: nowUtc() });
      if (coupon && discount > 0) {
        await recordRedemption({ code: coupon, orderId: oid, orderCode: code, customerId: custId as number, phone, addrHash: aHash, discount, socId: soc ? soc.id : null, device: dev, ipHash: await ipFingerprint(ip) });
      }
      if (affCode) await recordAffOrder({ orderId: oid, code: affCode, phone, base: subtotal - discount });
      void tgNotify(`🛒 طلب جديد ${code}\n${name} | ${phone}\n${gov} - ${addr}\nالإجمالي: ${total} ج.م`).catch(() => {});

      return out({ ok: true, code, track_token: trackToken, total, shipping_pending: shippingPending, shipping_fee: fee, discount, payment: payMethod === 'instapay' ? { method: 'instapay', status: payStatus, ipa, amount: total, reference: code } : (payMethod === 'xpay' ? { method: 'xpay', status: payStatus, amount: total } : { method: 'cod' }) }, 201);
    } catch (e) { (req as any).log?.error?.(e); return out({ error: 'db unavailable' }, 503); }
  }

  /** Soft review flags (never block the order): repeat cancellers, device reuse, pin mismatch, big COD. */
  private async fraudFlags(x: { b: any; phone: string; dev: string; hasLoc: boolean; gov: string; lat: number; lng: number; total: number }): Promise<string[]> {
    const { b, phone, dev, hasLoc, gov, lat, lng, total } = x;
    const env = this.env;
    const fraud: string[] = [];
    try {
      const since90 = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 19).replace('T', ' ');
      const bad = await Order.countDocuments({ phone: digits(phone), status: { $in: ['canceled', 'returned', 'returned_shipment'] }, created_at: { $gte: since90 } });
      if (bad >= 2) fraud.push('مراجعة: العميل لديه ' + bad + ' طلبات ملغاة أو مرتجعة خلال 90 يومًا');
      if (dev) {
        const since7 = new Date(Date.now() - 7 * 86400000).toISOString().slice(0, 19).replace('T', ' ');
        const dv = await Order.distinct('phone', { device_id: dev, created_at: { $gte: since7 } });
        if (dv.length >= 3) fraud.push('مراجعة: نفس الجهاز استخدم ' + dv.length + ' أرقام هواتف خلال 7 أيام');
      }
    } catch { /* flags are best effort */ }
    if (hasLoc && pinMismatch(gov, lat, lng)) fraud.push('مراجعة: موقع الدبوس بعيد عن المحافظة المختارة');
    if (total >= Number(env.REVIEW_ORDER_VALUE || 5000) && (b.payment_method || 'cod') !== 'xpay') fraud.push('مراجعة: طلب كبير الدفع عند الاستلام (' + total + ' ج.م)');
    return fraud;
  }

  /** Validate items against the catalogue, stock holds and variants; returns priced lines or the rejection. */
  private async priceItems(items: any[], clean: (s: unknown, n?: number) => string, authz: boolean): Promise<{ lines: any[]; subtotal: number; cardOnly: boolean } | OrderResult> {
      let subtotal = 0, cardOnly = false;
      const lines: any[] = [];
      for (const it of items) {
        const qty = Number(it.qty);
        if (!Number.isInteger(qty) || qty < 1 || qty > 20) return out({ error: 'bad_quantity', product_id: it.product_id }, 400);
        if (!Number.isInteger(Number(it.product_id)) || it.product_id === '' || it.product_id === null) return out({ error: 'unknown product ' + String(it.product_id).slice(0, 20) }, 400);
        const p: any = await Product.findOne({ id: Number(it.product_id), active: 1, status: 'live' }).lean();
        if (!p) return out({ error: 'unknown product ' + it.product_id }, 400);
        if (/card-only/i.test(String(p.tags || ''))) cardOnly = true;
        if (/^ZZTEST/.test(p.name) && !authz) return out({ error: 'unknown product ' + it.product_id }, 400);
        let variantId: number | null = null, vColor: string | null = null, vSize = clean(it.size, 20), price = p.price;
        if (it.variant_id != null && it.variant_id !== '') {
          const v: any = await ProductVariant.findOne({ id: Number(it.variant_id), product_id: p.id }).lean();
          if (!v || !v.active) return out({ error: 'unknown variant' }, 400);
          if (v.stock != null) {
            const vheld = await heldQty(p.id, v.id);
            const vleft = v.stock - vheld - lines.filter((l) => l.variant_id === v.id).reduce((t, l) => t + l.qty, 0);
            if (vleft < qty) return out({ error: 'out_of_stock', product: p.name, color: v.color, size: v.size, left: Math.max(0, vleft) }, 400);
          }
          variantId = v.id; vColor = v.color; vSize = v.size;
          if (v.price_override != null) price = v.price_override;
        }
        if (variantId == null && p.stock != null) {
          const held = await heldQty(p.id, null);
          const left = Number(p.stock) - held - lines.filter((l) => l.product_id === p.id && l.variant_id == null).reduce((t, l) => t + l.qty, 0);
          if (left < qty) return out({ error: 'out_of_stock', product: p.name, left: Math.max(0, left) }, 400);
        }
        if (!(price > 0)) return out({ error: 'price_unavailable', product: p.name }, 400);
        if (price != null) subtotal += price * qty;
        lines.push({ product_id: p.id, code: p.code || '', name: p.name, size: vSize, color: vColor, variant_id: variantId, qty, price, vendor: p.vendor || null });
      }

    return { lines, subtotal, cardOnly };
  }
}
