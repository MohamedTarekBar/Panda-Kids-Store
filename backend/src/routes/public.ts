// Public storefront API, ported 1:1 from the live store's functions/api/*.js (same paths, same shapes).
import { loginRequired } from './authcust.js';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import {
  Product, ProductVariant, Category, Shipping, Banner, Review, Customer, CustomerAddress,
  Order, OrderItem, OrderEvent, CouponRedemption, Coupon, CartLead, Event, Image, nextId, nowUtc, settingGet, settingSet,
} from '../models.js';
import {
  normPhone, digits, tooMany, clientIp, retryAfter, addrHash, ipFingerprint,
  validateCoupon, couponOffered, recordRedemption, tokOf, heldQty, heldMap, sweepHolds,
  checkGuard, saveAddress, affByCode, cookieRef, recordAffOrder, buildCtx, evalRules, loadRules,
  onlineTypes, pinMismatch, authSoc, authRole, loadOverrides, loadOverrideText, themeVersion, themeToCss, themeValidate,
  logActivity, tgNotify, settleAff,
} from '../lib/live.js';

import { OrderService, TP_KEY } from '../application/OrderService.js';
export { TP_KEY };

/** The public product columns, in the live SELECT order (contract: same keys, same order). */
const PROD_COLS = ('id code sku slug name category subcategory description short_description price old_price sizes image_url images color_images cutout_image stock '
  + 'brand gender collection tags material fabric_type gsm fit_type style sleeve_type neckline length pattern season occasion '
  + 'closure_type stretchability transparency care_instructions origin currency weight size_guide '
  + 'is_featured is_best_seller is_new_arrival published_at updated_at seo_title seo_description').split(' ');
const json = (reply: FastifyReply, data: unknown, status = 200, extra: Record<string, string> = {}) => {
  for (const [k, v] of Object.entries(extra)) reply.header(k, v);
  reply.header('Cache-Control', extra['Cache-Control'] || 'no-store');
  return reply.status(status).send(data);
};

export async function publicRoutes(app: FastifyInstance, env: any) {

  // GET /api/products - public catalog (active products only)
  app.get('/api/products', async (req: FastifyRequest, reply) => {
    const preview = (req.query as any).tp === TP_KEY;
    try {
      const q: any = { active: 1, status: 'live', price: { $gt: 0 }, name: { $not: /^ZZTEST/ } };
      if (!preview) q.name = { $not: /^(ZZTEST|تجربة)/ };
      const rows: any[] = await Product.find(q).select(PROD_COLS.join(' ')).sort({ sort: 1, id: 1 }).lean();
      const soldRows = await OrderItem.aggregate([
        { $lookup: { from: 'orders', localField: 'order_id', foreignField: 'id', as: 'o' } },
        { $unwind: '$o' },
        { $match: { 'o.status': 'delivered', $or: [{ 'o.payment_method': null }, { 'o.payment_method': 'cod' }, { 'o.payment_status': 'paid' }] } },
        { $group: { _id: '$product_id', sold: { $sum: '$qty' } } },
      ]);
      const soldMap: Record<number, number> = {};
      for (const s of soldRows) soldMap[s._id] = s.sold;
      const vars: any[] = await ProductVariant.find({ active: 1 }).sort({ product_id: 1, id: 1 }).lean();
      const H = await heldMap();
      for (const v of vars) if (v.stock != null) { v.reserved = H.v[v.id] || 0; v.stock = Math.max(0, Number(v.stock) - v.reserved); }
      const byPid: Record<number, any[]> = {};
      for (const v of vars) (byPid[v.product_id] = byPid[v.product_id] || []).push(v);
      const products = rows.map((r) => {
        // exactly the live column list, in the live order (row() only parses `sizes`)
        const o: any = {};
        for (const key of PROD_COLS) o[key] = r[key] ?? null;
        try { o.sizes = JSON.parse(o.sizes); } catch { o.sizes = []; }
        o.sold = soldMap[o.id] || 0;
        o.variants = byPid[o.id] || [];
        if (o.stock != null && !o.variants.length) { o.reserved = H.p[o.id] || 0; o.stock = Math.max(0, Number(o.stock) - o.reserved); }
        return o;
      });
      return json(reply, { products });
    } catch (e) { (req as any).log?.error?.(e); return json(reply, { error: 'db unavailable' }, 503); }
  });

  // GET /api/categories - public active category tree
  app.get('/api/categories', async (_req, reply) => {
    try {
      const rows: any[] = await Category.find({ active: 1 }).sort({ sort: 1, id: 1 }).lean();
      const cnt = await Product.aggregate([
        { $match: { active: 1, name: { $not: /^(ZZTEST|تجربة)/ }, $or: [{ status: 'live' }, { status: null }, { status: { $exists: false } }] } },
        { $group: { _id: { c: '$category', s: '$subcategory' }, n: { $sum: 1 } } },
      ]);
      const mainN: Record<string, number> = {}, subN: Record<string, number> = {};
      for (const r of cnt) {
        mainN[r._id.c] = (mainN[r._id.c] || 0) + r.n;
        if (r._id.s) subN[r._id.c + '||' + r._id.s] = (subN[r._id.c + '||' + r._id.s] || 0) + r.n;
      }
      const mains: any[] = [], byId: Record<number, any> = {};
      for (const r of rows) if (!r.parent_id) { const c = { id: r.id, name: r.name, icon: r.icon || '', subs: [] as any[] }; mains.push(c); byId[r.id] = c; }
      for (const r of rows) if (r.parent_id && byId[r.parent_id] && subN[byId[r.parent_id].name + '||' + r.name] > 0) byId[r.parent_id].subs.push({ id: r.id, name: r.name, icon: r.icon || '' });
      return json(reply, { categories: mains.filter((c) => mainN[c.name] > 0) }, 200, { 'Cache-Control': 'public, max-age=60' });
    } catch { return json(reply, { categories: [] }); }
  });

  // GET /api/settings - public storefront settings
  app.get('/api/settings', async (_req, reply) => {
    try {
      const keys = ['announcement', 'announcement_link', 'free_shipping_over', 'pixel_meta', 'pixel_tiktok', 'instapay_enabled', 'xpay_enabled', 'contact_address', 'contact_phone', 'contact_email', 'instapay_ipa', 'instapay_link', 'delivery_min_days', 'delivery_max_days', 'logo_light', 'logo_dark', 'logo_favicon'];
      const rows: any[] = await (await import('../models.js')).Setting.find({ key: { $in: keys } }).lean();
      const out: any = { announcement: '', announcement_link: '', free_shipping_over: 0, pixel_meta: '', pixel_tiktok: '', logo_light: '', logo_dark: '', logo_favicon: '', contact_address: '', contact_phone: '', contact_email: '', delivery_min_days: 0, delivery_max_days: 0 };
      for (const r of rows) out[r.key] = r.value;
      if (out.instapay_enabled === '1') out.instapay = { ipa: out.instapay_ipa || '', link: out.instapay_link || '' };
      if (out.xpay_enabled === '1' && env.XPAY_SECRET_KEY) out.xpay = true;
      delete out.xpay_enabled; delete out.instapay_enabled; delete out.instapay_ipa; delete out.instapay_link;
      return json(reply, out, 200, { 'Cache-Control': 'public, max-age=60' });
    } catch { return json(reply, { announcement: '' }); }
  });

  // GET /api/shipping - governorate -> fee map + closed governorates
  app.get('/api/shipping', async (_req, reply) => {
    try {
      const rows: any[] = await Shipping.find().lean();
      const fees: Record<string, number> = {}, closed: string[] = [];
      for (const r of rows) { fees[r.governorate] = r.fee; if (!Number(r.active)) closed.push(r.governorate); }
      return json(reply, { fees, closed }, 200, { 'Cache-Control': 'public, max-age=60' });
    } catch { return json(reply, { fees: {}, closed: [] }); }
  });

  // GET /api/banners - active slides
  app.get('/api/banners', async (_req, reply) => {
    try {
      const rows: any[] = await Banner.find({ active: 1 }).sort({ sort: 1, id: 1 }).lean();
      const banners = rows.map(({ _id, __v, active, ...r }) => r);
      return json(reply, { banners });
    } catch { return json(reply, { banners: [] }); }
  });

  // GET /api/reviews?product_id=N -> published reviews {avg, count, reviews}
  app.get('/api/reviews', async (req: FastifyRequest, reply) => {
    const pid = Number((req.query as any).product_id);
    if (!pid) return json(reply, { error: 'bad id' }, 400);
    const rs: any[] = await Review.find({ product_id: pid, status: 'published' }).sort({ id: -1 }).limit(50).lean();
    const reviews = rs.map((r) => ({ name: r.display_name, rating: r.rating, body: r.body, at: r.created_at, reply: r.staff_reply }));
    const avg = reviews.length ? Math.round(reviews.reduce((t, r) => t + r.rating, 0) / reviews.length * 10) / 10 : 0;
    return json(reply, { avg, count: reviews.length, reviews }, 200, { 'Cache-Control': 'public, max-age=60' });
  });

  // GET /api/my-addresses?phone=&device= - returning customer's saved addresses (device-gated)
  app.get('/api/my-addresses', async (req: FastifyRequest, reply) => {
    const u = req.query as any;
    const phone = normPhone(u.phone); const dev = String(u.device || '').slice(0, 60);
    const none = () => json(reply, { addresses: [] }, 200, { 'Cache-Control': 'no-store' });
    if (!/^01\d{9}$/.test(phone) || dev.length < 6) return none();
    try {
      if (await tooMany('addr_lookup', clientIp(req), 30, 600)) return json(reply, { error: 'rate_limited' }, 429);
      const known: any = await Order.findOne({ device_id: dev, phone, customer_id: { $ne: null } }).lean();
      if (!known) return none();
      const rows: any[] = await CustomerAddress.find({ customer_id: known.customer_id }).sort({ last_used_at: -1, created_at: -1 }).limit(10).lean();
      const addresses = rows.map((r) => ({ id: r.id, governorate: r.governorate, address: r.address, address_type: r.address_type, lat: r.lat, lng: r.lng, delivery_window: r.delivery_window, landmark: r.landmark, is_default: r.is_default }));
      return json(reply, { addresses }, 200, { 'Cache-Control': 'no-store' });
    } catch { return none(); }
  });

  // POST /api/coupon {code, subtotal, phone?, governorate?, address?} - guest coupon preview
  app.post('/api/coupon', async (req: FastifyRequest, reply) => {
    if (await tooMany('coupon_ip', clientIp(req), 15, 600)) return json(reply, { error: 'rate_limited' }, 429);
    const b: any = req.body || {};
    const code = String(b.code || '').trim().toUpperCase().slice(0, 40);
    const subtotal = Math.max(0, Number(b.subtotal) || 0);
    const phone = normPhone(b.phone);
    if (!code) return json(reply, { error: 'no code' }, 400);
    try {
      const af = await affByCode(code);
      if (af && af.status === 'active') return json(reply, { ok: true, discount: 0, affiliate: true });
      const soc = await authSoc(req, env.ADMIN_PASSWORD);
      const staff = soc ? null : await authRole(req, env.ADMIN_PASSWORD).catch(() => null);
      if (!soc && !staff) return json(reply, { ok: false, reason: 'login_required' });
      const cust: any = phone ? await Customer.findOne({ phone }).lean() : null;
      const ah = b.address ? await addrHash(b.governorate, b.address) : '';
      const v = await validateCoupon({ code, subtotal, customerId: cust ? cust.id : null, phone: cust ? cust.phone : phone, addrHash: ah, device: String(b.device_id || '').slice(0, 60), socId: soc ? soc.id : null, ipHash: await ipFingerprint(clientIp(req)) });
      if (!v.ok) return json(reply, { ok: false, reason: v.reason, min: (v as any).min });
      return json(reply, { ok: true, discount: v.discount });
    } catch (e) { (req as any).log?.error?.(e); return json(reply, { error: 'db unavailable' }, 503); }
  });

  // GET /api/coupon?offer=CODE - is this code on offer for the signed-in customer?
  app.get('/api/coupon', async (req: FastifyRequest, reply) => {
    const u = req.query as any;
    const code = String(u.offer || '').trim().toUpperCase().slice(0, 40);
    if (!code) return json(reply, { offer: false });
    try {
      const soc = await authSoc(req, env.ADMIN_PASSWORD);
      if (!soc) return json(reply, { offer: false });
      const phone = normPhone(u.phone || '');
      const cust: any = phone ? await Customer.findOne({ phone }).lean() : null;
      const offer = await couponOffered(code, { customerId: cust ? cust.id : null, phone, addrHash: '', device: String(u.device || '').slice(0, 60), socId: soc.id, ipHash: await ipFingerprint(clientIp(req)) });
      return json(reply, { offer });
    } catch { return json(reply, { offer: false }); }
  });

  // Customer self-cancel: only a new, unpaid COD order with no stock deducted.
  const canCancel = (o: any) => o.status === 'new' && (!o.payment_method || o.payment_method === 'cod') && !['paid'].includes(String(o.payment_status || '')) && !o.stock_deducted;
  const CANCEL_REASONS = ['لم أعد بحاجة إلى الطلب', 'أرغب في تغيير المنتجات', 'أرغب في تغيير بيانات التوصيل', 'مدة التوصيل غير مناسبة', 'أخرى'];

  // GET /api/track?t=<token> | ?code= (signed-in) - guest order tracking
  const TRACK_LABELS: Record<string, string> = { new: 'تم استلام الطلب وجارٍ مراجعته', confirmed: 'تم تأكيد الطلب وجارٍ تجهيزه', shipped: 'في الطريق إليكم', delivered: 'تم التسليم', returned: 'تم تسجيل الطلب كمرتجع', returned_shipment: 'عادت الشحنة إلينا ولم يتم تسليمها', returned_customer: 'تم استلام المرتجع', canceled: 'ملغي' };
  app.get('/api/track', async (req: FastifyRequest, reply) => {
    const u = req.query as any;
    const t = String(u.t || '').trim();
    const code = String(u.code || '').trim().slice(0, 30);
    if (await tooMany('track_ip', clientIp(req), 30, 600)) return json(reply, { error: 'rate_limited' }, 429);
    if (!/^[A-Za-z0-9_-]{22}$/.test(t) && !code) return json(reply, { error: 'not found' }, 404);
    try {
      let o: any = null;
      if (/^[A-Za-z0-9_-]{22}$/.test(t)) o = await Order.findOne({ track_token: t }).lean();
      else {
        const soc = await authSoc(req, env.ADMIN_PASSWORD);
        if (!soc) return json(reply, { error: 'not found' }, 404);
        o = await Order.findOne({ code, social_user_id: soc.id }).lean();
      }
      if (!o) return json(reply, { error: 'not found' }, 404);
      const evs: any[] = await OrderEvent.find({ order_id: o.id, kind: 'status' }).sort({ created_at: 1, id: 1 }).lean();
      const items: any[] = await OrderItem.find({ order_id: o.id }).lean();
      const pids = items.map((i) => i.product_id).filter(Boolean);
      const prods: any[] = await Product.find({ id: { $in: pids } }).lean();
      const imgOf: Record<number, string> = {};
      for (const p of prods) imgOf[p.id] = p.image_url;
      const timeline = evs.map((e) => ({ status: e.value, label: TRACK_LABELS[e.value] || e.value, at: e.created_at }));
      if (!timeline.length) timeline.push({ status: 'new', label: TRACK_LABELS.new, at: o.created_at });
      const its = items.map((i) => ({ product_id: i.product_id, code: i.code, name: i.name, size: i.size, qty: i.qty, price: i.price, image_url: imgOf[i.product_id] ?? null }));
      const sp = o.shipping_pending && !['delivered', 'canceled', 'returned', 'returned_shipment', 'returned_customer'].includes(o.status) ? 1 : 0;
      let pay: any = null;
      if (o.payment_method === 'xpay') {
        const ref = o.pay_ref || '', exp = o.pay_expires_at || '', note = o.pay_note || '';
        let ps = o.payment_status || 'awaiting';
        if (ps === 'pending_fawry' && exp && Date.parse(exp) < Date.now()) ps = 'expired';
        if (['canceled', 'returned', 'returned_shipment', 'returned_customer'].includes(o.status)) ps = ps === 'paid' ? 'cancelled_paid' : 'cancelled';
        pay = { method: 'xpay', status: ps, fawry_ref: ps === 'pending_fawry' || ps === 'expired' ? ref : '', expires_at: ps === 'pending_fawry' ? exp : '', note };
      }
      return json(reply, { pay, can_cancel: canCancel(o), shipping_pending: !!sp, code: o.code, status: o.status, status_label: TRACK_LABELS[o.status] || o.status, total: o.total, subtotal: o.subtotal, discount: o.discount || 0, shipping_fee: sp ? null : o.shipping_fee, created_at: o.created_at, tracking_number: o.tracking_number || '', timeline: timeline.map((x) => ({ status: x.status, label: x.label, at: x.at })), items: its });
    } catch (e) { (req as any).log?.error?.(e); return json(reply, { error: 'db unavailable' }, 503); }
  });


  // POST /api/cancel-order {t | code, reason, details} - customer cancels an unconfirmed order. Idempotent; never touches confirmed orders.
  app.post('/api/cancel-order', async (req: FastifyRequest, reply) => {
    const b: any = req.body && typeof req.body === 'object' ? req.body : null;
    if (!b) return json(reply, { error: 'bad json' }, 400);
    if (await tooMany('cancel_ip', clientIp(req), 15, 600)) return json(reply, { error: 'rate_limited' }, 429);
    const t = String(b.t || '').trim(), code = String(b.code || '').trim().slice(0, 30);
    const reason = String(b.reason || '').trim().slice(0, 80);
    const details = String(b.details || '').trim().slice(0, 300);
    if (!CANCEL_REASONS.includes(reason)) return json(reply, { error: 'reason_required' }, 400);
    if (reason === 'أخرى' && details.length < 5) return json(reply, { error: 'reason_required' }, 400);
    try {
      let o: any = null;
      if (/^[A-Za-z0-9_-]{22}$/.test(t)) o = await Order.findOne({ track_token: t }).lean();
      else if (code) {
        const soc = await authSoc(req, env.ADMIN_PASSWORD);
        if (soc) o = await Order.findOne({ code, social_user_id: soc.id }).lean();
      }
      if (!o) return json(reply, { error: 'not_found' }, 404);
      if (o.status === 'canceled') return json(reply, { ok: true, status: 'canceled', already: true });
      if (o.status !== 'new') return json(reply, { error: 'already_confirmed' }, 409);
      if (o.payment_method && o.payment_method !== 'cod') return json(reply, { error: 'online_payment' }, 409);
      if (o.stock_deducted) return json(reply, { error: 'staff_review' }, 409);
      if (!canCancel(o)) return json(reply, { error: 'order_changed' }, 409);
      // atomic claim: only the first of several concurrent cancels wins
      const claim = await Order.updateOne({ id: o.id, status: 'new' }, { $set: { status: 'canceled', cancel_reason: reason, cancel_details: details, canceled_at: nowUtc(), canceled_by: 'customer', updated_at: nowUtc() } });
      if (!claim.modifiedCount) {
        const now: any = await Order.findOne({ id: o.id }).lean();
        return now && now.status === 'canceled' ? json(reply, { ok: true, status: 'canceled', already: true }) : json(reply, { error: 'order_changed' }, 409);
      }
      await OrderEvent.create({ id: await nextId('order_events'), order_id: o.id, kind: 'status', value: 'canceled', by: 'customer:' + (o.social_user_id || 'guest'), created_at: nowUtc() });
      await OrderEvent.create({ id: await nextId('order_events'), order_id: o.id, kind: 'cancel', value: ('إلغاء من العميل: ' + reason + (details ? ' | ' + details : '')).slice(0, 500), by: 'customer', created_at: nowUtc() });
      await CouponRedemption.updateMany({ order_id: o.id, status: { $ne: 'canceled' } }, { $set: { status: 'canceled' } });
      await settleAff(o.id, 'canceled');
      void logActivity('العميل', '', 'order', 'customer_cancel', o.code, `إلغاء من العميل: ${reason}`);
      void tgNotify(`❌ العميل ألغى الطلب ${o.code} (${reason})`);
      return json(reply, { ok: true, status: 'canceled' });
    } catch (e) { (req as any).log?.error?.(e); return json(reply, { error: 'unavailable' }, 503); }
  });

  // POST /api/orders - place an order (guest COD/InstaPay, or signed-in; online payment when enabled)
  // POST /api/orders - place an order (see application/OrderService.ts)
  const orders = new OrderService(env);
  app.post('/api/orders', async (req: FastifyRequest, reply) => {
    const r = await orders.place(req);
    return json(reply, r.body, r.status);
  });

  // POST /api/lead - abandoned-cart lead
  app.post('/api/lead', async (req: FastifyRequest, reply) => {
    const b: any = req.body || {};
    const phone = String(b.phone || '').replace(/[\s-]/g, '').slice(0, 20);
    if (!/^01\d{9}$/.test(phone)) return json(reply, { error: 'bad phone' }, 400);
    const name = String(b.name || '').trim().slice(0, 100);
    const items = JSON.stringify(Array.isArray(b.items) ? b.items.slice(0, 50) : []).slice(0, 4000);
    const total = Math.max(0, Number(b.total) || 0);
    try {
      await CartLead.deleteMany({ phone });
      await CartLead.create({ id: await nextId('cart_leads'), phone, name, items, total, created_at: nowUtc() });
      return json(reply, { ok: true }, 201);
    } catch (e) { (req as any).log?.error?.(e); return json(reply, { error: 'db unavailable' }, 503); }
  });

  // POST /api/err - client error beacon
  app.post('/api/err', async (req: FastifyRequest, reply) => {
    try {
      const b: any = req.body || {};
      const { ErrLog } = await import('../models.js');
      const msg = String(b.msg || '').slice(0, 500), url = String(b.url || req.headers.referer || '').slice(0, 300);
      const ua = String(req.headers['user-agent'] || '').slice(0, 300);
      const ex: any = await ErrLog.findOne({ kind: 'client', msg }).lean();
      if (ex) await ErrLog.updateOne({ id: ex.id }, { $inc: { n: 1 }, $set: { last: nowUtc() } });
      else await ErrLog.create({ id: await nextId('errors'), kind: 'client', msg, url, ua, n: 1, first: nowUtc(), last: nowUtc() });
    } catch { /* */ }
    reply.header('Content-Type', 'text/plain');
    return reply.send('ok');
  });

  // POST /api/ev {type, ref} - analytics beacon
  const EV_TYPES = new Set(['page_view', 'product_view', 'add_to_cart', 'initiate_checkout', 'order_placed', 'share_product', 'checkout_started', 'customer_info_completed', 'address_completed', 'order_reviewed', 'order_submitted', 'order_confirmed', 'checkout_abandoned']);
  app.post('/api/ev', async (req: FastifyRequest, reply) => {
    let b: any; try { b = req.body || {}; } catch { return json(reply, { ok: true }); }
    const type = String(b.type || '').slice(0, 30);
    if (!EV_TYPES.has(type)) return json(reply, { ok: true });
    try {
      await Event.create({ id: await nextId('events'), type, ref: String(b.ref || '').slice(0, 200), session_id: String(b.sid || '').slice(0, 40) || null, created_at: nowUtc() });
    } catch { /* analytics must never break the page */ }
    return json(reply, { ok: true });
  });

  // GET /api/img/:id - stream a stored product image (public, cached)
  app.get('/api/img/:id', async (req: FastifyRequest, reply) => {
    const id = Number((req.params as any).id);
    if (!id) return json(reply, { error: 'bad id' }, 400);
    try {
      const r: any = await Image.findOne({ id }).lean();
      if (!r) return json(reply, { error: 'not found' }, 404);
      const okCt = /^image\/(jpeg|png|webp|gif)$/.test(String(r.content_type)) ? r.content_type : 'application/octet-stream';
      reply.header('Content-Type', okCt);
      reply.header('X-Content-Type-Options', 'nosniff');
      reply.header('Content-Security-Policy', "default-src 'none'; sandbox");
      reply.header('Cache-Control', 'public, max-age=31536000, immutable');
      return reply.send(Buffer.from(r.data, 'base64'));
    } catch (e) { (req as any).log?.error?.(e); return json(reply, { error: 'db unavailable' }, 503); }
  });

  // POST /api/pay/rules {gov, lat, lng, phone, total, items} -> {allowed, reasons}
  app.post('/api/pay/rules', async (req: FastifyRequest, reply) => {
    const b: any = req.body || {};
    const rules = await loadRules();
    if (!rules.some((r) => r.on)) return json(reply, { allowed: ['cod', 'card', 'fawry'], reasons: [] }, 200, { 'Cache-Control': 'no-store' });
    const ctx = await buildCtx({ total: b.total, gov: String(b.gov || ''), productIds: (Array.isArray(b.items) ? b.items : []).map((i: any) => i.product_id), phone: b.phone, lat: b.lat, lng: b.lng });
    const r = evalRules(rules, ctx);
    return json(reply, { allowed: r.allowed, reasons: r.reasons }, 200, { 'Cache-Control': 'no-store' });
  });

  // GET /api/theme.css - runtime theme overrides as CSS variables
  app.get('/api/theme.css', async (req: FastifyRequest, reply) => {
    let css = '';
    const raw = await loadOverrideText();
    const ver = raw ? themeVersion(raw) : '0';
    try { css = themeToCss(themeValidate(await loadOverrides())); } catch { css = ''; }
    reply.header('Content-Type', 'text/css; charset=utf-8');
    reply.header('Cache-Control', (req.query as any).v ? 'public, max-age=31536000, immutable' : 'no-cache');
    return reply.send('/* theme v=' + ver + ' */\n' + css + '\n');
  });

  // POST /api/game {shared:true} - hero game draw (server-side, 1 in 50 wins a 20% coupon)
  app.post('/api/game', async (req: FastifyRequest, reply) => {
    const ODDS = 50, DAYS = 14;
    const b: any = req.body || {};
    if (b.shared !== true) return json(reply, { error: 'not_shared' }, 400);
    if (await tooMany('game_ip', clientIp(req), 5, 3600)) return json(reply, { error: 'rate_limited' }, 429);
    const r = (await import('node:crypto')).getRandomValues(new Uint32Array(1))[0];
    if (r % ODDS !== 0) return json(reply, { ok: true, won: false });
    try {
      const a = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
      const rb = (await import('node:crypto')).getRandomValues(new Uint8Array(6));
      const code = 'PK20-' + [...rb].map((x) => a[x % a.length]).join('');
      const expiry = new Date(Date.now() + 2 * 3600 * 1000 + DAYS * 86400 * 1000).toISOString().slice(0, 10);
      await Coupon.create({ id: await nextId('coupons'), code, kind: 'percent', value: 20, max_uses: 1, per_customer: 1, min_order: 0, max_discount: null, expires_at: expiry, audience: 'all', note: 'لعبة الهيرو (فوز عشوائي)', active: 1, created_at: nowUtc() });
      return json(reply, { ok: true, won: true, code, days: DAYS });
    } catch (e) { (req as any).log?.error?.(e); return json(reply, { error: 'db unavailable' }, 503); }
  });
}
