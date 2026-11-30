// XPay online payment routes, ported 1:1 from functions/api/pay/*.
// Inert without XPAY_SECRET_KEY / XPAY_WEBHOOK_SECRET. Never marks paid except via the signed webhook.
import type { FastifyInstance, FastifyReply } from 'fastify';
import { Order, nextId } from '../models.js';
import { tokOf, tooMany, clientIp, payEvent, orderStillFits, CARD_HOLD_MIN, syncStock } from '../lib/live.js';

const json = (reply: FastifyReply, data: unknown, status = 200) => { reply.header('Cache-Control', 'no-store'); return reply.status(status).send(data); };
const te = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
const fawryOf = (s: any) => { const c = s && s.paymentIntent && s.paymentIntent.latestCharge; const f = c && c.paymentMethodDetails && c.paymentMethodDetails.fawry; return f && f.fawryRefNumber ? { ref: String(f.fawryRefNumber), expires: f.expiresAt || null, charge: c } : null; };
const cairo = (iso: string) => { try { return new Date(iso).toLocaleString('ar-EG', { timeZone: 'Africa/Cairo', day: 'numeric', month: 'long', hour: 'numeric', minute: '2-digit' }); } catch { return iso; } };

async function fetchSession(env: any, id: string): Promise<any> {
  const r = await fetch('https://api.xpay.app/checkout/sessions/' + encodeURIComponent(id), { headers: { Authorization: 'Bearer ' + env.XPAY_SECRET_KEY } });
  if (!r.ok) return null;
  return r.json().catch(() => null);
}
// Derive payment state from an XPay session (never marks paid: only the signed webhook does).
async function applySession(env: any, ord: any, s: any): Promise<string | null> {
  if (!ord || !s || ord.payment_status === 'paid') return ord ? ord.payment_status : null;
  const f = fawryOf(s), c = s.paymentIntent && s.paymentIntent.latestCharge;
  let next: string | null = null, note: string | null = null, ref = ord.pay_ref || null, exp = ord.pay_expires_at || null;
  if (s.paymentStatus === 'paid') return ord.payment_status;
  if (f) {
    ref = f.ref; exp = f.expires;
    if (exp && Date.parse(exp) < Date.now()) { next = 'expired'; note = 'انتهت مهلة الدفع عبر فوري دون سداد (المرجع ' + ref + ')'; }
    else { next = 'pending_fawry'; note = 'بانتظار الدفع عبر فوري. المرجع ' + ref + (exp ? '، آخر موعد ' + cairo(exp) : ''); }
  } else if (c && String(c.status).toUpperCase() === 'FAILED') {
    next = 'failed'; note = 'فشلت محاولة الدفع بالبطاقة' + (c.failureMessage ? ': ' + String(c.failureMessage).slice(0, 80) : '');
  } else if (s.status === 'expired') {
    next = 'expired'; note = 'انتهت جلسة الدفع دون إتمام الدفع';
  }
  if (!next || next === ord.payment_status) return ord.payment_status;
  await Order.updateOne({ id: ord.id }, { $set: { payment_status: next, pay_ref: ref, pay_expires_at: exp, pay_note: note } });
  await payEvent(ord.id, note as string);
  return next;
}

export async function payRoutes(app: FastifyInstance, env: any) {
  // POST /api/pay/xpay {code} -> {url} for the hosted checkout
  app.post('/api/pay/xpay', async (req, reply) => {
    if (!env.XPAY_SECRET_KEY) return json(reply, { error: 'xpay_not_configured' }, 503);
    if (await tooMany('pay_xpay', clientIp(req), 20, 600)) return json(reply, { error: 'too_many' }, 429);
    const b: any = req.body || {};
    const o: any = await Order.findOne({ code: String(b.code || '') }).lean();
    if (!o || o.payment_method !== 'xpay' || o.payment_status === 'paid' || ['canceled', 'returned', 'returned_shipment', 'returned_customer'].includes(o.status)) return json(reply, { error: 'invalid_order' }, 400);
    if (o.payment_status === 'pending_fawry' && o.pay_expires_at && Date.parse(o.pay_expires_at) > Date.now()) return json(reply, { error: 'fawry_pending', ref: o.pay_ref, expires_at: o.pay_expires_at }, 409);
    if (o.payment_status === 'expired' || o.payment_status === 'failed' || (o.payment_status || 'awaiting') === 'awaiting') {
      if (!(await orderStillFits(o.id))) return json(reply, { error: 'stock_gone' }, 409);
      await Order.updateOne({ id: o.id, payment_status: { $ne: 'paid' } }, { $set: { payment_status: 'awaiting', pay_expires_at: new Date(Date.now() + CARD_HOLD_MIN * 60000).toISOString() } });
    }
    if (o.shipping_pending) return json(reply, { error: 'shipping_pending' }, 409);
    const origin = `${req.protocol}://${req.headers.host}`;
    const tk = await tokOf(o.id);
    const body: any = {
      brandingSettings: { colorMode: 'light', borderStyle: 'rounded', fontFamily: 'Cairo, Tahoma, Arial, sans-serif', colors: { primary: '#111111', primaryForeground: '#FFFFFF', accent: '#4DAF4A', accentForeground: '#FFFFFF', ring: '#4DAF4A', background: '#FFFFFF', foreground: '#111111' } },
      afterCompletion: { type: 'redirect', redirect: { url: origin + '/track?t=' + encodeURIComponent(tk) + '&pay=back' } },
      cancelUrl: origin + '/track?t=' + encodeURIComponent(tk) + '&pay=failed',
      lineItems: [{ priceData: { currency: 'EGP', unitAmount: Math.round(Number(o.total) * 100), productData: { name: 'Order ' + o.code } }, quantity: 1 }],
      metadata: { order_code: o.code },
    };
    try {
      const d: any = {}; if (o.customer_name) d.name = String(o.customer_name).slice(0, 100);
      const ph = String(o.phone || '').replace(/\D/g, ''); if (/^01\d{9}$/.test(ph)) d.phone = '+20' + ph.slice(1);
      if (o.customer_email) d.email = o.customer_email;
      if (Object.keys(d).length) body.customerDetails = d;
    } catch { /* prefill is optional */ }
    try { if (o.pay_types) body.paymentMethodTypes = String(o.pay_types).split(','); } catch { /* */ }
    const r = await fetch('https://api.xpay.app/checkout/sessions', { method: 'POST', headers: { Authorization: 'Bearer ' + env.XPAY_SECRET_KEY, 'Content-Type': 'application/json', 'Idempotency-Key': 'ord-' + o.code + '-' + String(o.pay_expires_at || 'new') }, body: JSON.stringify(body) });
    const d: any = await r.json().catch(() => ({}));
    if (!r.ok || !d.url) return json(reply, { error: 'xpay_error', status: r.status }, 502);
    try {
      await Order.updateOne({ id: o.id }, { $set: { pay_session_id: String(d.id || ''), payment_status: 'awaiting' } });
      if (o.payment_status && o.payment_status !== 'awaiting') await payEvent(o.id, 'محاولة دفع جديدة بطلب من العميل');
    } catch { /* ignore */ }
    return json(reply, { ok: true, url: d.url });
  });

  // POST /api/pay/xpay-webhook - signed webhook, the only path that marks an order paid
  app.post('/api/pay/xpay-webhook', { config: { rawBody: true } }, async (req: any, reply) => {
    if (!env.XPAY_WEBHOOK_SECRET) return reply.status(503).send('not configured');
    const raw = typeof req.rawBody === 'string' ? req.rawBody : (req.rawBody ? req.rawBody.toString('utf8') : JSON.stringify(req.body || {}));
    const parts = Object.fromEntries(String(req.headers['xpay-signature'] || '').split(',').map((p: string) => { const [k, ...r] = p.split('='); return [k.trim(), r.join('=')]; }));
    const t = parseInt(parts.t, 10);
    if (!Number.isFinite(t) || !parts.v1 || Math.abs(Date.now() / 1000 - t) > 300) return reply.status(403).send('forbidden');
    const key = await crypto.subtle.importKey('raw', te.encode(env.XPAY_WEBHOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    const want = hex(await crypto.subtle.sign('HMAC', key, te.encode(`${t}.${raw}`)));
    let diff = want.length ^ parts.v1.length; for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ (parts.v1.charCodeAt(i) || 0);
    if (diff) return reply.status(403).send('forbidden');
    let ev: any; try { ev = JSON.parse(raw); } catch { return reply.status(400).send('bad'); }
    const ok = () => reply.send('ok');
    const TYPES = ['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed', 'checkout.session.expired'];
    if (!TYPES.includes(ev.type)) return ok();
    const s = ev.data && ev.data.object; if (!s) return ok();
    if (s.paymentStatus !== 'paid') {
      const c0 = s.metadata && s.metadata.order_code; if (!c0) return ok();
      const o2: any = await Order.findOne({ code: c0, payment_method: 'xpay' }).lean();
      if (!o2) return ok();
      if (ev.type === 'checkout.session.async_payment_failed' && o2.payment_status !== 'paid') {
        const f = fawryOf(s); const note = f ? 'انتهت مهلة الدفع عبر فوري دون سداد (المرجع ' + f.ref + ')' : 'فشلت عملية الدفع';
        await Order.updateOne({ id: o2.id }, { $set: { payment_status: f ? 'expired' : 'failed', pay_note: note } });
        await payEvent(o2.id, note);
      } else { try { let ss = s; if (!fawryOf(s) && s.id && env.XPAY_SECRET_KEY) ss = (await fetchSession(env, s.id)) || s; await applySession(env, o2, ss); } catch { /* */ } }
      return ok();
    }
    const code = s.metadata && s.metadata.order_code; if (!code) return ok();
    const ord: any = await Order.findOne({ code, payment_method: 'xpay' }).lean();
    if (!ord || ord.payment_status === 'paid') return ok();
    if (Math.round(Number(ord.total) * 100) !== Number(s.amountTotal)) return ok();
    let lateNote: string | null = null;
    if (!['canceled', 'returned', 'returned_shipment', 'returned_customer'].includes(ord.status) && ['expired', 'failed'].includes(ord.payment_status)) {
      try { if (!(await orderStillFits(ord.id))) lateNote = 'تم الدفع بعد انتهاء مهلة الحجز وأصبح المخزون غير كافٍ: يلزم رد المبلغ للعميل أو التواصل معه'; } catch { /* */ }
    }
    const wasCancelled = ['canceled', 'returned', 'returned_shipment', 'returned_customer'].includes(ord.status);
    await Order.updateOne({ id: ord.id }, { $set: { payment_status: 'paid', pay_note: wasCancelled ? 'تم الدفع على طلب ملغي: يلزم رد المبلغ للعميل' : lateNote } });
    if (lateNote) await Order.updateOne({ id: ord.id }, { $set: { flag: 'مراجعة عاجلة: ' + lateNote } });
    await payEvent(ord.id, 'تم استلام الدفع');
    try { if (!wasCancelled) await syncStock(ord.id, 'xpay'); } catch { /* */ }
    return ok();
  });

  // POST /api/pay/xpay-sync {code} - customer landed back; read session and record Fawry ref/expiry/failure
  app.post('/api/pay/xpay-sync', async (req, reply) => {
    if (!env.XPAY_SECRET_KEY) return json(reply, { error: 'xpay_not_configured' }, 503);
    const b: any = req.body || {};
    if (await tooMany('xpay_sync', clientIp(req), 40, 600)) return json(reply, { error: 'rate_limited' }, 429);
    const o: any = await Order.findOne({ code: String(b.code || '').slice(0, 30), payment_method: 'xpay' }).lean();
    if (!o) return json(reply, { error: 'not_found' }, 404);
    let st = o.payment_status;
    if (o.pay_session_id && st !== 'paid') { const s = await fetchSession(env, o.pay_session_id); if (s) st = await applySession(env, o, s); }
    return json(reply, { ok: true, status: st });
  });
}
