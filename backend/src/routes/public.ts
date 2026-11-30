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

export const TP_KEY = 'tp-7k3q9x2m';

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
  const clean = (s: unknown, n = 200) => String(s ?? '').trim().slice(0, n);
  app.post('/api/orders', async (req: FastifyRequest, reply) => {
    let b: any;
    try { b = typeof req.body === 'object' ? req.body : JSON.parse(String(req.body)); } catch { return json(reply, { error: 'bad json' }, 400); }
    const soc = await authSoc(req, env.ADMIN_PASSWORD);
    if (!soc && loginRequired(env)) return json(reply, { error: 'login_required' }, 401);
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
    if (altRaw && !/^01[0125]\d{8}$/.test(altPhone)) return json(reply, { error: 'bad_alt_phone' }, 400);
    const items = Array.isArray(b.items) ? b.items.slice(0, 50) : [];

    // honeypot + too-fast submit: look like success, store nothing
    const fakeCode = 'P-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + String(Math.floor(1000 + Math.random() * 9000));
    if (clean(b.website, 60) || (Number.isFinite(Number(b.t)) && Number(b.t) > 0 && Number(b.t) < 1500)) {
      return json(reply, { ok: true, code: fakeCode, total: 0, shipping_fee: 0, discount: 0, payment: { method: 'cod' } }, 201);
    }
    if (!name || !/^01\d{9}$/.test(phone) || !gov || !addr || !items.length)
      return json(reply, { error: 'missing or invalid fields' }, 400);

    try {
      const dev = clean(b.device_id, 60);
      const guard = await checkGuard({ phone, dev, gov, addr, lat, lng, hasLoc, socId: soc ? soc.id : null, method: b.payment_method === 'xpay' ? 'xpay' : 'cod' });
      if (guard.block) {
        void logActivity('النظام', '', guard.block === 'unavailable' ? 'customer' : 'zone', 'blocked_attempt', phone, guard.block === 'unavailable' ? `طلب مرفوض من عميل محظور (${phone})` : `طلب مرفوض: خارج منطقة التوصيل «${guard.zone}» (${phone})`);
        if (guard.block === 'method_blocked') return json(reply, { error: 'method_blocked', method: guard.method }, 403);
        return json(reply, guard.block === 'unavailable' ? { error: 'unavailable' } : { error: 'zone_blocked', zone: guard.zone }, guard.block === 'unavailable' ? 403 : 400);
      }
      let fee = Number(env.SHIPPING_FEE || 0);
      const shipRow: any = await Shipping.findOne({ governorate: gov }).lean();
      if (shipRow) {
        if (!Number(shipRow.active)) return json(reply, { error: 'gov_closed', governorate: gov }, 400);
        fee = Number(shipRow.fee) || 0;
      }
      await sweepHolds();
      const authz = (req.headers.authorization || '').length > 20 ? await authRole(req, env.ADMIN_PASSWORD).catch(() => null) : null;
      if (coupon && !soc && !authz) { const afc = await affByCode(coupon); if (!afc) return json(reply, { error: 'coupon', reason: 'login_required' }, 400); }
      let subtotal = 0, cardOnly = false;
      const lines: any[] = [];
      for (const it of items) {
        const qty = Number(it.qty);
        if (!Number.isInteger(qty) || qty < 1 || qty > 20) return json(reply, { error: 'bad_quantity', product_id: it.product_id }, 400);
        const p: any = await Product.findOne({ id: Number(it.product_id), active: 1, status: 'live' }).lean();
        if (!p) return json(reply, { error: 'unknown product ' + it.product_id }, 400);
        if (/card-only/i.test(String(p.tags || ''))) cardOnly = true;
        if (/^ZZTEST/.test(p.name) && !authz) return json(reply, { error: 'unknown product ' + it.product_id }, 400);
        let variantId: number | null = null, vColor: string | null = null, vSize = clean(it.size, 20), price = p.price;
        if (it.variant_id != null && it.variant_id !== '') {
          const v: any = await ProductVariant.findOne({ id: Number(it.variant_id), product_id: p.id }).lean();
          if (!v || !v.active) return json(reply, { error: 'unknown variant' }, 400);
          if (v.stock != null) {
            const vheld = await heldQty(p.id, v.id);
            const vleft = v.stock - vheld - lines.filter((l) => l.variant_id === v.id).reduce((t, l) => t + l.qty, 0);
            if (vleft < qty) return json(reply, { error: 'out_of_stock', product: p.name, color: v.color, size: v.size, left: Math.max(0, vleft) }, 400);
          }
          variantId = v.id; vColor = v.color; vSize = v.size;
          if (v.price_override != null) price = v.price_override;
        }
        if (variantId == null && p.stock != null) {
          const held = await heldQty(p.id, null);
          const left = Number(p.stock) - held - lines.filter((l) => l.product_id === p.id && l.variant_id == null).reduce((t, l) => t + l.qty, 0);
          if (left < qty) return json(reply, { error: 'out_of_stock', product: p.name, left: Math.max(0, left) }, 400);
        }
        if (!(price > 0)) return json(reply, { error: 'price_unavailable', product: p.name }, 400);
        if (price != null) subtotal += price * qty;
        lines.push({ product_id: p.id, code: p.code || '', name: p.name, size: vSize, color: vColor, variant_id: variantId, qty, price, vendor: p.vendor || null });
      }

      if (soc && soc.provider === 'demo') {
        return json(reply, { ok: true, demo: true, code: 'DEMO-' + String(Math.floor(1000 + Math.random() * 9000)), total: subtotal + fee, shipping_fee: fee, discount: 0, payment: { method: 'cod' } }, 201);
      }

      // duplicate guard: a re-submit inside 3 minutes returns the original order
      {
        const since = new Date(Date.now() - 3 * 60000).toISOString().slice(0, 19).replace('T', ' ');
        const recent: any[] = await Order.find({ phone: digits(phone), created_at: { $gte: since } }).sort({ id: -1 }).lean();
        for (const ro of recent) {
          const its: any[] = await OrderItem.find({ order_id: ro.id }).sort({ product_id: 1, variant_id: 1, qty: 1 }).lean();
          const mine = lines.map((l) => ({ product_id: l.product_id, variant_id: l.variant_id, qty: l.qty })).sort((x, y) => x.product_id - y.product_id || (x.variant_id || 0) - (y.variant_id || 0) || x.qty - y.qty);
          if (JSON.stringify(its.map((i) => ({ product_id: i.product_id, variant_id: i.variant_id ?? null, qty: i.qty }))) === JSON.stringify(mine)) {
            return json(reply, { ok: true, code: ro.code, track_token: await tokOf(ro.id).catch(() => ''), total: ro.total, shipping_fee: ro.shipping_fee, discount: ro.discount, duplicate: true, payment: ro.payment_method === 'instapay' ? { method: 'instapay', status: ro.payment_status, amount: ro.total, reference: ro.code } : (ro.payment_method === 'xpay' ? { method: 'xpay', status: ro.payment_status, amount: ro.total } : { method: 'cod' }) }, 200);
          }
        }
      }

      const ip = clientIp(req);
      const isAdmin = !!authz;
      const isTest = isAdmin || (b.tp === TP_KEY);
      if (!isTest && await tooMany('order_phone', phone, 3, 600)) return json(reply, { error: 'rate_limited', retry_after: await retryAfter('order_phone', phone, 600) }, 429);
      if (!isTest && dev && await tooMany('order_dev', dev, 8, 3600)) return json(reply, { error: 'rate_limited', retry_after: await retryAfter('order_dev', dev, 3600) }, 429);
      if (!isTest && !dev && await tooMany('order_ip', ip, 30, 3600)) return json(reply, { error: 'rate_limited', retry_after: await retryAfter('order_ip', ip, 3600) }, 429);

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
        if (!v.ok) return json(reply, { error: 'coupon', reason: v.reason, min: (v as any).min }, 400);
        discount = v.discount;
      }

      let freeApplied = false;
      try {
        const over = Number(await settingGet('free_shipping_over')) || 0;
        if (over > 0 && (subtotal - discount) >= over) { fee = 0; freeApplied = true; }
      } catch { /* */ }
      const code = 'P-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + String(Math.floor(1000 + Math.random() * 9000));
      const total = Math.max(0, subtotal - discount) + fee;
      const shippingPending = !shipRow && !freeApplied && !(Number(env.SHIPPING_FEE) > 0);
      if (b.expected_total != null && Number.isFinite(Number(b.expected_total)) && Math.abs(Number(b.expected_total) - total) > 0.001) return json(reply, { error: 'total_changed', total }, 409);

      const MAXV = Number(env.MAX_ORDER_VALUE) || 20000;
      if (total > MAXV) return json(reply, { error: 'order_too_large', max: MAXV }, 400);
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
      const flagTxt = [guard.flag, ...fraud].filter(Boolean).join(' | ').slice(0, 300) || null;

      let payTypes: string[] | null = null;
      {
        const rules = await loadRules();
        if (rules.some((r) => r.on)) {
          const pr = evalRules(rules, await buildCtx({ total, gov, productIds: lines.map((l) => l.product_id), phone, lat, lng }));
          const want = b.payment_method === 'xpay' ? ['card', 'fawry'] : ['cod'];
          if (!want.some((m) => pr.allowed.includes(m))) return json(reply, { error: 'payment_not_allowed', allowed: pr.allowed, reasons: pr.reasons }, 409);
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
      if (cardOnly && payMethod !== 'xpay') return json(reply, { error: 'card_only_unavailable' }, 409);

      const oid = await nextId('orders');
      await Order.create({
        id: oid, code, customer_name: name, phone, governorate: gov, address: addr, notes,
        subtotal, shipping_fee: fee, discount, coupon: coupon || null, total,
        lat: hasLoc ? lat : null, lng: hasLoc ? lng : null, address_type: addrType, delivery_window: delWindow,
        recipient_name: recName, alt_phone: altPhone || null, delivery_note: delNote,
        customer_id: custId, address_id: null, payment_method: payMethod, payment_status: payStatus,
        device_id: dev || null, flag: flagTxt, shipping_pending: shippingPending ? 1 : 0,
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

      return json(reply, { ok: true, code, track_token: trackToken, total, shipping_pending: shippingPending, shipping_fee: fee, discount, payment: payMethod === 'instapay' ? { method: 'instapay', status: payStatus, ipa, amount: total, reference: code } : (payMethod === 'xpay' ? { method: 'xpay', status: payStatus, amount: total } : { method: 'cod' }) }, 201);
    } catch (e) { (req as any).log?.error?.(e); return json(reply, { error: 'db unavailable' }, 503); }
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
