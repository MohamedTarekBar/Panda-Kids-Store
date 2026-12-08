// POST /api/orders - place a guest order (no account; COD or InstaPay)
// Body: {customer_name, phone, governorate, address, notes?, coupon?, items:[{product_id, size, qty}],
//        address_type?, delivery_window?, lat?, lng?, website? (honeypot), t? (ms the form was open)}
// Protection: honeypot + min-fill-time, per-phone and per-IP rate limits, duplicate-order guard,
// server-side coupon validation keyed to phone + address fingerprint, phone normalization.
import { json, normPhone, authRole } from './_util.js';
import { loadOffers, offerFor } from './_offers.js';
import { validateCoupon, addrHash, ipFingerprint, recordRedemption } from './_coupons.js';
import { tokOf } from './_tok.js';
import { orderTg } from './_ordertg.js';
import { tooMany, clientIp, retryAfter } from './_ratelimit.js';
import { ensureGuard, checkGuard } from './_guard.js';
import { logActivity } from './_audit.js';
import { ensureAddr, saveAddress } from './_addr.js';
import { sweepHolds } from './_hold.js';
import { demandOf, stockFitWhere, stockShortfall } from './_stockfit.js';
import { loadRules, evalRules, buildCtx, onlineTypes, pinMismatch } from './_payrules.js';
import { authSoc, loginRequired, ensureOrderCol, isLegacyApp } from './auth/_soc.js';
import { affByCode, cookieRef, recordAffOrder } from './_aff.js';

const clean = (s, n = 200) => String(s ?? '').trim().slice(0, n);
const digits = (p) => String(p || '').replace(/[\s-]/g, '');

let spReady = false;
async function ensureShipPending(env) {
  if (spReady) return;
  try { await env.DB.prepare('ALTER TABLE orders ADD COLUMN shipping_pending INTEGER DEFAULT 0').run(); } catch { /* already there */ }
  spReady = true;
}

let idxReady = false;
async function ensureIdem(env) {
  if (idxReady) return;
  try { await env.DB.prepare('ALTER TABLE orders ADD COLUMN idem_key TEXT').run(); } catch { /* exists */ }
  try { await env.DB.prepare('CREATE UNIQUE INDEX IF NOT EXISTS ux_orders_idem ON orders(idem_key) WHERE idem_key IS NOT NULL').run(); } catch { /* exists */ }
  idxReady = true;
}

export async function onRequestPost(ctx) {
  const { request, env } = ctx;
  let b;
  try { b = await request.json(); } catch { return json({ error: 'bad json' }, 400); }
  // once a sign-in method is configured, an account is required to place an order (COD unchanged)
  const soc = await authSoc(request, env);
  if (loginRequired(env) && !soc && !isLegacyApp(request, env)) return json({ error: 'login_required' }, 401);
  const name = clean(b.customer_name, 100);
  const phone = normPhone(b.phone);
  const gov = clean(b.governorate, 60), addr = clean(b.address, 300), notes = clean(b.notes, 500);
  let coupon = clean(b.coupon, 40).toUpperCase();
  const lat = Number(b.lat), lng = Number(b.lng);
  const hasLoc = Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && (lat || lng);
  const addrType = b.address_type === 'work' ? 'work' : (b.address_type === 'home' ? 'home' : null);
  const delWindow = clean(b.delivery_window, 40) || null;
  const recipientName = clean(b.recipient_name, 100), altPhone = b.alt_phone === undefined || b.alt_phone === '' ? '' : normPhone(b.alt_phone), deliveryNote = clean(b.delivery_note, 200);
  const items = Array.isArray(b.items) ? b.items.slice(0, 50) : [];
  if (altPhone && !/^01\d{9}$/.test(altPhone)) return json({ error: 'invalid_alt_phone' }, 400);
  try { await env.DB.prepare('ALTER TABLE orders ADD COLUMN recipient_name TEXT').run(); } catch { /* exists */ }
  try { await env.DB.prepare('ALTER TABLE orders ADD COLUMN alt_phone TEXT').run(); } catch { /* exists */ }
  try { await env.DB.prepare('ALTER TABLE orders ADD COLUMN delivery_note TEXT').run(); } catch { /* exists */ }

  // honeypot + too-fast submit: look like success, store nothing
  const fakeCode = 'P-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + String(Math.floor(1000 + Math.random() * 9000));
  if (clean(b.website, 60) || (Number.isFinite(Number(b.t)) && Number(b.t) > 0 && Number(b.t) < 1500)) {
    return json({ ok: true, code: fakeCode, total: 0, shipping_fee: 0, discount: 0, payment: { method: 'cod' } }, 201);
  }

  if (!name || !/^01\d{9}$/.test(phone) || !gov || !addr || !items.length)
    return json({ error: 'missing or invalid fields' }, 400);

  try {
    // blocked customers / delivery zones (generic message for blocks: never hint why)
    await ensureGuard(env);
    const dev = clean(b.device_id, 60);
    const guard = await checkGuard(env, { phone, dev, gov, addr, lat, lng, hasLoc, socId: soc ? soc.id : null, method: b.payment_method === 'xpay' ? 'xpay' : 'cod' });
    if (guard.block) {
      ctx.waitUntil(logActivity(env, 'النظام', '', guard.block === 'unavailable' ? 'customer' : 'zone', 'blocked_attempt', phone, guard.block === 'unavailable' ? `طلب مرفوض من عميل محظور (${phone})` : `طلب مرفوض: خارج منطقة التوصيل «${guard.zone}» (${phone})`));
      if (guard.block === 'method_blocked') return json({ error: 'method_blocked', method: guard.method }, 403);
      return json(guard.block === 'unavailable' ? { error: 'unavailable' } : { error: 'zone_blocked', zone: guard.zone }, guard.block === 'unavailable' ? 403 : 400);
    }
    // shipping fee by governorate (falls back to env default, then 0)
    let fee = Number(env.SHIPPING_FEE || 0);
    const shipRow = await env.DB.prepare('SELECT fee, active FROM shipping WHERE governorate=?').bind(gov).first();
    if (shipRow) {
      // delivery is closed for this governorate: reject with a specific reason, never the generic one
      if (!Number(shipRow.active)) return json({ error: 'gov_closed', governorate: gov }, 400);
      fee = Number(shipRow.fee) || 0;
    }

    await sweepHolds(env);
    // coupons are for signed-in customers only (checked before anything else is priced)
    if (coupon && !soc && !((request.headers.get('Authorization') || '').length > 20 && await authRole(request, env).catch(() => null))) { const afc = await affByCode(env, coupon); if (!afc) return json({ error: 'coupon', reason: 'login_required' }, 400); }
    const OFFERS = await loadOffers(env.DB);
    let subtotal = 0, cardOnly = false;
    const lines = [];
    for (const it of items) {
      const qn = Number(it.qty);
      if (!Number.isInteger(qn) || qn < 1 || qn > 20) return json({ error: 'invalid_quantity' }, 400);
      const qty = qn;
      const p = await env.DB.prepare("SELECT id,code,name,price,stock,vendor,tags FROM products WHERE id=? AND active=1 AND status='live'").bind(Number(it.product_id)).first();
      if (!p) return json({ error: 'unknown product ' + it.product_id }, 400);
      if (/card-only/i.test(String(p.tags || ''))) cardOnly = true;
      // QA fixtures (ZZTEST) are hidden from the catalog and can only be ordered with an admin token
      if (/^ZZTEST/.test(p.name) && !((request.headers.get('Authorization') || '').length > 20 && await authRole(request, env).catch(() => null))) return json({ error: 'unknown product ' + it.product_id }, 400);
      // variant-aware: when the line names a variant, its row is authoritative for color, size and price
      let variantId = null, vColor = null, vSize = clean(it.size, 20), price = p.price;
      if (it.variant_id != null && it.variant_id !== '') {
        const v = await env.DB.prepare('SELECT id,color,size,price_override,stock,active FROM product_variants WHERE id=? AND product_id=?').bind(Number(it.variant_id), p.id).first();
        if (!v || !v.active) return json({ error: 'unknown variant' }, 400);
        if (v.stock != null) { const vleft = Number(v.stock) - lines.filter((l) => l.variant_id === v.id).reduce((t, l) => t + l.qty, 0); if (vleft < qty) return json({ error: 'out_of_stock', product: p.name, color: v.color, size: v.size, left: Math.max(0, vleft) }, 400); }
        variantId = v.id; vColor = v.color; vSize = v.size;
        if (v.price_override != null) price = v.price_override;
      }
      // a live offer is the price the customer was shown; variant overrides stay authoritative
      if (variantId == null) { const off = offerFor(OFFERS, p); if (off) price = off.price; }
      // product-level stock (no variant): refuse sold-out items and quantities above what is left
      if (variantId == null && p.stock != null) {
        // confirmed COD / paid online demand is already reflected in held availability; a new COD is checked at confirmation
        const left = Number(p.stock) - lines.filter((l) => l.product_id === p.id && l.variant_id == null).reduce((t, l) => t + l.qty, 0);
        if (left < qty) return json({ error: 'out_of_stock', product: p.name, left: Math.max(0, left) }, 400);
      }
      if (!(price > 0)) return json({ error: 'price_unavailable', product: p.name }, 400); // never orderable without a real price
      if (price != null) subtotal += price * qty;
      lines.push({ product_id: p.id, code: p.code || '', name: p.name, size: vSize, color: vColor, variant_id: variantId, qty, price, vendor: p.vendor || null });
    }


    // idempotency key: the same submit (double tap, retry, replay) always returns the same single order
    const idem = /^[A-Za-z0-9_-]{16,64}$/.test(String(b.idem || '')) ? String(b.idem) : '';
    const dupOf = async (ro) => json({ ok: true, code: ro.code, track_token: await tokOf(env, ro.id).catch(() => ''), total: ro.total, shipping_fee: ro.shipping_fee, discount: ro.discount, duplicate: true, payment: ro.payment_method === 'instapay' ? { method: 'instapay', status: ro.payment_status, amount: ro.total, reference: ro.code } : (ro.payment_method === 'xpay' ? { method: 'xpay', status: ro.payment_status, amount: ro.total } : { method: 'cod' }) }, 200);
    if (idem) {
      await ensureIdem(env);
      const ro = await env.DB.prepare('SELECT id, code, total, shipping_fee, discount, payment_method, payment_status FROM orders WHERE idem_key=?').bind(idem).first();
      if (ro) return dupOf(ro);
    }
    // duplicate guard: double-tap / refresh re-submit returns the original order instead of a copy
    {
      const { results: recent } = await env.DB.prepare(
        "SELECT id, code, total, shipping_fee, discount, payment_method, payment_status FROM orders WHERE replace(replace(phone,' ',''),'-','')=? AND created_at >= datetime('now','-3 minutes') ORDER BY id DESC"
      ).bind(digits(phone)).all();
      for (const ro of recent || []) {
        const { results: its } = await env.DB.prepare('SELECT product_id, variant_id, qty FROM order_items WHERE order_id=? ORDER BY product_id, variant_id, qty').bind(ro.id).all();
        const mine = lines.map((l) => ({ product_id: l.product_id, variant_id: l.variant_id, qty: l.qty })).sort((x, y) => x.product_id - y.product_id || (x.variant_id || 0) - (y.variant_id || 0) || x.qty - y.qty);
        if (JSON.stringify(its || []) === JSON.stringify(mine.map((m) => ({ product_id: m.product_id, variant_id: m.variant_id, qty: m.qty })))) {
          return json({ ok: true, code: ro.code, track_token: await tokOf(env, ro.id).catch(() => ''), total: ro.total, shipping_fee: ro.shipping_fee, discount: ro.discount, duplicate: true, payment: ro.payment_method === 'instapay' ? { method: 'instapay', status: ro.payment_status, amount: ro.total, reference: ro.code } : (ro.payment_method === 'xpay' ? { method: 'xpay', status: ro.payment_status, amount: ro.total } : { method: 'cod' }) }, 200);
        }
      }
    }

    // spam protection: 3 orders per phone per 10 minutes, 10 per IP per hour.
    // Checked after validation and the duplicate guard so a retry or a form fix never burns an attempt.
    const ip = clientIp(request);
    // the owner's own test pipeline (valid admin token) is exempt from the per-IP/phone order limits
    const isAdmin = (request.headers.get('Authorization') || '').length > 20 && !!(await authRole(request, env).catch(() => null));
    const isTest = isAdmin;
    // many Egyptian users share one carrier IP, so IP alone never blocks: the limit is per phone, and per device (or IP only when no device id is sent, at a higher ceiling)
    const devKey = clean(b.device_id, 60);
    if (!isTest && await tooMany(env, 'order_phone', phone, 3, 600)) return json({ error: 'rate_limited', retry_after: await retryAfter(env, 'order_phone', phone, 600) }, 429);
    if (!isTest && devKey && await tooMany(env, 'order_dev', devKey, 8, 3600)) return json({ error: 'rate_limited', retry_after: await retryAfter(env, 'order_dev', devKey, 3600) }, 429);
    if (!isTest && !devKey && await tooMany(env, 'order_ip', ip, 300, 3600)) return json({ error: 'rate_limited', retry_after: await retryAfter(env, 'order_ip', ip, 3600) }, 429);

    // the customer record: one row per phone (guests have no password). The admin
    // customers tab reads this, so every buyer shows up there.
    let custId = null;
    {
      const ex = await env.DB.prepare('SELECT id FROM customers WHERE phone=?').bind(phone).first();
      if (ex) {
        custId = ex.id;
        await env.DB.prepare('UPDATE customers SET name=? WHERE id=?').bind(name, custId).run();
      } else {
        await env.DB.prepare('INSERT OR IGNORE INTO customers (phone, name) VALUES (?,?)').bind(phone, name).run();
        const c2 = await env.DB.prepare('SELECT id FROM customers WHERE phone=?').bind(phone).first();
        custId = c2.id;
      }
    }

    // coupon: validated server-side against the phone and the address fingerprint.
    // A bad/ineligible coupon rejects the order so the customer fixes it instead of
    // silently paying full price — and a fraudster gets nothing either way.
    let discount = 0;
    const aHash = await addrHash(gov, addr);
    let affCode = '';
    if (coupon) { const af = await affByCode(env, coupon); if (af) { affCode = af.code; coupon = ''; } }
    if (!affCode) affCode = cookieRef(request) || clean(b.ref, 40).toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (coupon) {
      const v = await validateCoupon(env, { code: coupon, subtotal, customerId: custId, phone, addrHash: aHash, device: dev, socId: soc ? soc.id : null, ipHash: await ipFingerprint(ip) });
      if (!v.ok) return json({ error: 'coupon', reason: v.reason, min: v.min }, 400);
      discount = v.discount;
    }

    // free shipping over the configured threshold
    let freeApplied = false;
    try {
      const t = await env.DB.prepare("SELECT value FROM settings WHERE key='free_shipping_over'").first();
      const over = t ? Number(t.value) || 0 : 0;
      if (over > 0 && (subtotal - discount) >= over) { fee = 0; freeApplied = true; }
    } catch {}
    const code = 'P-' + new Date().toISOString().slice(0, 10).replace(/-/g, '') + '-' + String(Math.floor(1000 + Math.random() * 9000));
    const total = Math.max(0, subtotal - discount) + fee;
    // no rate for this governorate (and no default/free threshold): shipping is NOT free, it is pending phone confirmation. An explicit 0 rate or the free threshold is real free shipping.
    const shippingPending = !shipRow && !freeApplied && !(Number(env.SHIPPING_FEE) > 0);
    // the customer confirmed this exact amount: if prices, shipping or coupon changed meanwhile, ask her to re-confirm instead of charging a different total
    if (b.expected_total != null && Number.isFinite(Number(b.expected_total)) && Math.abs(Number(b.expected_total) - total) > 0.001) return json({ error: 'total_changed', total }, 409);

    // anti-abuse: hard sanity limits (clear message, never a silent refusal) + review flags shown on the order card
    const MAXV = Number(env.MAX_ORDER_VALUE) || 20000;
    if (total > MAXV) return json({ error: 'order_too_large', max: MAXV }, 400);
    const fraud = [];
    try {
      const bad = await env.DB.prepare("SELECT COUNT(*) AS n FROM orders WHERE replace(replace(phone,' ',''),'-','')=? AND status IN ('canceled','returned','returned_shipment') AND created_at >= datetime('now','-90 days')").bind(digits(phone)).first();
      if (bad && Number(bad.n) >= 2) fraud.push('مراجعة: العميل لديه ' + bad.n + ' طلبات ملغاة أو مرتجعة خلال 90 يومًا');
      if (dev) { const dv = await env.DB.prepare("SELECT COUNT(DISTINCT replace(replace(phone,' ',''),'-','')) AS n FROM orders WHERE device_id=? AND created_at >= datetime('now','-7 days')").bind(dev).first(); if (dv && Number(dv.n) >= 3) fraud.push('مراجعة: نفس الجهاز استخدم ' + dv.n + ' أرقام هواتف خلال 7 أيام'); }
    } catch { /* flags are best effort */ }
    if (hasLoc && pinMismatch(gov, lat, lng)) fraud.push('مراجعة: موقع الدبوس بعيد عن المحافظة المختارة');
    if (total >= Number(env.REVIEW_ORDER_VALUE || 5000) && (b.payment_method || 'cod') !== 'xpay') fraud.push('مراجعة: طلب كبير الدفع عند الاستلام (' + total + ' ج.م)');
    const flagTxt = [guard.flag, ...fraud].filter(Boolean).join(' | ').slice(0, 300) || null;

    // payment rules (admin > طرق الدفع): the server decides which methods this order may use. No active rules = nothing changes.
    let payTypes = null;
    {
      const rules = await loadRules(env);
      if (rules.some((r) => r.on)) {
        const pr = evalRules(rules, await buildCtx(env, { total, gov, productIds: lines.map((l) => l.product_id), phone, lat, lng }));
        const want = b.payment_method === 'xpay' ? ['card', 'fawry'] : ['cod'];
        if (!want.some((m) => pr.allowed.includes(m))) return json({ error: 'payment_not_allowed', allowed: pr.allowed, reasons: pr.reasons }, 409);
        if (b.payment_method === 'xpay') payTypes = onlineTypes(pr.allowed);
      }
    }

    // InstaPay: only when the owner enabled it in settings; order waits for payment confirmation
    let payMethod = 'cod', payStatus = null, ipa = '';
    if (b.payment_method === 'instapay' && !shippingPending) {
      const ip2 = await env.DB.prepare("SELECT key,value FROM settings WHERE key IN ('instapay_enabled','instapay_ipa')").all();
      const m = {}; for (const row of ip2.results || []) m[row.key] = row.value;
      if (m.instapay_enabled === '1' && m.instapay_ipa) { payMethod = 'instapay'; payStatus = 'awaiting'; ipa = m.instapay_ipa; }
    }

    // XPay online card payment: only when the owner switch is ON and the server key exists; otherwise falls back to COD
    if (b.payment_method === 'xpay' && payMethod === 'cod' && env.XPAY_SECRET_KEY && !shippingPending) {
      const xr = await env.DB.prepare("SELECT value FROM settings WHERE key='xpay_enabled'").first();
      if (xr && xr.value === '1') { payMethod = 'xpay'; payStatus = 'awaiting'; }
    }
    // card-only products can never be ordered as cash on delivery or while card payment is switched off
    if (cardOnly && payMethod !== 'xpay') return json({ error: 'card_only_unavailable' }, 409);

    // The order and its items go in one transaction, and the availability check is the INSERT's own
    // WHERE clause: at the instant of the write, stock minus what the other open orders hold must
    // still cover every line. Two shoppers tapping "order" on the last unit cannot both win, and the
    // loser gets the same out_of_stock answer the read above would have given it.
    const fit = stockFitWhere(demandOf(lines));
    const write = [
      env.DB.prepare(
        `INSERT INTO orders (code,customer_name,phone,governorate,address,notes,subtotal,shipping_fee,discount,coupon,total,lat,lng,address_type,delivery_window,customer_id,address_id,payment_method,payment_status,device_id,flag,recipient_name,alt_phone,delivery_note,idem_key)
         SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${fit.sql}`
      ).bind(code, name, phone, gov, addr, notes, subtotal, fee, discount, coupon || null, total, hasLoc ? lat : null, hasLoc ? lng : null, addrType, delWindow, custId, null, payMethod, payStatus, dev || null, flagTxt, recipientName || null, altPhone || null, deliveryNote || null, idem || null, ...fit.binds),
    ];
    for (const l of lines) {
      // the row this batch just inserted: newest id for this code, so a reused code can never
      // attach someone else's items
      write.push(env.DB.prepare('INSERT INTO order_items (order_id,product_id,code,name,size,color,variant_id,qty,price) SELECT id,?,?,?,?,?,?,?,? FROM orders WHERE id=(SELECT MAX(id) FROM orders WHERE code=?)')
        .bind(l.product_id, l.code, l.name, l.size, l.color, l.variant_id, l.qty, l.price, code));
    }
    let r;
    try { r = await env.DB.batch(write); } catch (e) {
      // the unique index on idem_key stays the last line of defence against a double submit
      if (idem && /UNIQUE|constraint/i.test(String(e && e.message))) { const ro = await env.DB.prepare('SELECT id, code, total, shipping_fee, discount, payment_method, payment_status FROM orders WHERE idem_key=?').bind(idem).first(); if (ro) return dupOf(ro); }
      throw e;
    }
    if (!r || !r[0] || !r[0].meta || r[0].meta.changes !== 1) {
      // another order took the stock between the read above and this write: name the line that lost
      return json({ error: 'out_of_stock', ...(await stockShortfall(env, lines)) }, 400);
    }
    if (guard.flag) ctx.waitUntil(logActivity(env, 'النظام', '', 'zone', 'flagged', code, `طلب ${code} اتعلّم للمراجعة (${guard.flag})`));
    const oid = r[0].meta.last_row_id;
    const trackToken = await tokOf(env, oid).catch(() => '');
    if (soc) { try { await ensureOrderCol(env); await env.DB.prepare('UPDATE orders SET social_user_id=? WHERE id=?').bind(soc.id, oid).run(); } catch {} }
    {
      const em = (soc && soc.email ? String(soc.email).toLowerCase() : '') || clean(b.email, 120).toLowerCase();
      if (/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(em)) { try { await env.DB.prepare('ALTER TABLE orders ADD COLUMN customer_email TEXT').run(); } catch { /* exists */ } try { await env.DB.prepare('UPDATE orders SET customer_email=? WHERE id=?').bind(em, oid).run(); } catch {} }
    }
    if (payTypes && payMethod === 'xpay') { try { await env.DB.prepare('ALTER TABLE orders ADD COLUMN pay_types TEXT').run(); } catch { /* exists */ } try { await env.DB.prepare('UPDATE orders SET pay_types=? WHERE id=?').bind(payTypes.join(','), oid).run(); } catch {} }
    if (shippingPending) { try { await ensureShipPending(env); await env.DB.prepare('UPDATE orders SET shipping_pending=1 WHERE id=?').bind(oid).run(); } catch {} }
    // remember this delivery address on the customer's profile (deduplicated); never blocks the order
    try { await ensureAddr(env); const aid = await saveAddress(env, custId, { gov, addr, type: addrType, lat: hasLoc ? lat : null, lng: hasLoc ? lng : null, win: delWindow }); if (aid) await env.DB.prepare('UPDATE orders SET address_id=? WHERE id=?').bind(aid, oid).run(); } catch { /* ignore */ }
    // split the order into per-vendor sub-orders: each vendor with items in this order
    // gets one row they can accept / prepare; Panda Kids Store's own items (no vendor) get none
    try {
      const vendors = [...new Set(lines.map((l) => l.vendor).filter(Boolean))];
      for (const v of vendors) {
        await env.DB.prepare("INSERT INTO vendor_suborders (order_id, vendor, status) VALUES (?,?, 'new') ON CONFLICT(order_id, vendor) DO NOTHING").bind(oid, v).run();
      }
    } catch {}
    // a placed order clears the abandoned-cart lead for that phone
    await env.DB.prepare('DELETE FROM cart_leads WHERE phone=?').bind(digits(phone)).run();
    await env.DB.prepare("INSERT INTO events (type, ref) VALUES ('order_placed', ?)").bind(code).run();

    // record the redemption so per-customer / total limits hold and the owner can audit it.
    // Keyed to the phone AND the delivery address fingerprint.
    if (coupon && discount > 0) {
      await recordRedemption(env, { code: coupon, orderId: oid, orderCode: code, customerId: custId, phone, addrHash: aHash, discount, socId: soc ? soc.id : null, device: dev, ipHash: await ipFingerprint(ip) });
    }

    if (affCode) await recordAffOrder(env, { orderId: oid, code: affCode, phone, base: subtotal - discount });

    // staff Telegram channel notification: after the response, fail-safe, never slows or blocks the order
    if (ctx.waitUntil) ctx.waitUntil(orderTg(env, oid, 'new', new URL(request.url).origin));

    return json({ ok: true, code, track_token: trackToken, total, shipping_pending: shippingPending, shipping_fee: fee, discount, payment: payMethod === 'instapay' ? { method: 'instapay', status: payStatus, ipa, amount: total, reference: code } : (payMethod === 'xpay' ? { method: 'xpay', status: payStatus, amount: total } : { method: 'cod' }) }, 201);
  } catch (e) {
    return json({ error: 'db unavailable' }, 503);
  }
}
