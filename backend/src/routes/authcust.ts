// Customer auth + account API, ported 1:1 from the live store's functions/api/auth/*, otp/*, aff/*.
import { canCancel, cancelInfo } from '../lib/orderview.js';
import type { FastifyInstance, FastifyRequest, FastifyReply } from 'fastify';
import { SocialUser, OtpCode, Order, OrderItem, Review, CustRequest, AddressHistory, Affiliate, AffOrder, AffClick, Coupon, nextId, nowUtc, settingGet } from '../models.js';
import {
  normPhone, tooMany, clientIp, sha, mac, safeEq, authSoc, makeSocToken, upsertUser, saveGoogleProfile,
  waConfigured, mailConfigured, codeHash, newCode, sendWhatsApp, sendEmail, shortName,
  affEnabled, defaultRate, MIN_PAYOUT,
} from '../lib/live.js';

const json = (reply: FastifyReply, data: unknown, status = 200, extra: Record<string, string> = {}) => {
  for (const [k, v] of Object.entries(extra)) reply.header(k, v);
  if (!extra['Cache-Control']) reply.header('Cache-Control', 'no-store');
  return reply.status(status).send(data);
};
const S = (v: unknown, n: number) => String(v == null ? '' : v).replace(/[-<>]/g, ' ').trim().slice(0, n);

export const DEL_REASONS = ['لم أعد أستخدم الحساب', 'مخاوف تتعلق بالخصوصية', 'أنشأت حسابًا آخر', 'أخرى'];
export const DISPUTE_REASONS = ['المنتج لم يصل', 'المنتج تالف أو به عيب', 'المنتج مختلف عن الوصف', 'منتج ناقص من الطلب', 'مبلغ غير صحيح', 'أخرى'];

const demoOn = (env: any) => !!(env.DEMO_EMAIL && env.DEMO_CODE);
export const authEnabled = (env: any) => !!(demoOn(env) || waConfigured(env) || env.GOOGLE_CLIENT_ID || (env.RESEND_API_KEY && env.OTP_EMAIL_FROM));
export const loginRequired = (env: any) => env.LOGIN_REQUIRED === '1' && authEnabled(env);
const isDemoEmail = (env: any, email: string) => !!(env.DEMO_EMAIL && env.DEMO_CODE && email === String(env.DEMO_EMAIL).toLowerCase());
async function sameSecret(a: string, b: string) { return safeEq(await sha('cmp|' + a), await sha('cmp|' + b)); }

export async function authCustRoutes(app: FastifyInstance, env: any) {

  // GET /api/auth/config -> public client ids only
  app.get('/api/auth/config', async (_req, reply) => json(reply, {
    google_client_id: env.GOOGLE_CLIENT_ID || '',
    facebook_app_id: env.FB_APP_ID && env.FB_APP_SECRET ? env.FB_APP_ID : '',
    email_login: mailConfigured(env) || demoOn(env),
    phone_login: waConfigured(env) || mailConfigured(env),
    login_available: authEnabled(env),
    login_required: loginRequired(env),
  }, 200, { 'Cache-Control': 'public, max-age=60' }));

  // GET /api/auth/me
  app.get('/api/auth/me', async (req, reply) => {
    const u = await authSoc(req, env.TOKEN_SECRET);
    return u ? json(reply, { user: u }) : json(reply, { error: 'unauthorized' }, 401);
  });

  // POST /api/auth/google {credential}
  app.post('/api/auth/google', async (req, reply) => {
    if (!env.GOOGLE_CLIENT_ID) return json(reply, { error: 'not_configured' }, 503);
    if (await tooMany('auth_ip', clientIp(req), 30, 3600)) return json(reply, { error: 'too_many' }, 429);
    const b: any = req.body || {};
    const cred = String(b.credential || '').slice(0, 4000);
    if (!cred) return json(reply, { error: 'invalid' }, 400);
    const r = await fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(cred));
    if (!r.ok) return json(reply, { error: 'invalid_token' }, 401);
    const t: any = await r.json();
    if (t.aud !== env.GOOGLE_CLIENT_ID || !['accounts.google.com', 'https://accounts.google.com'].includes(t.iss) || Number(t.exp) < Date.now() / 1000 || !t.sub) return json(reply, { error: 'invalid_token' }, 401);
    const u = await upsertUser('google', t.sub, t.email_verified === 'true' || t.email_verified === true ? t.email : '', t.name || '');
    try { await saveGoogleProfile(u.id, t); } catch { /* best effort */ }
    return json(reply, { ok: true, token: await makeSocToken(env.TOKEN_SECRET, u.id), user: { name: u.name, email: u.email, provider: 'google' } });
  });

  // POST /api/auth/facebook {access_token}
  app.post('/api/auth/facebook', async (req, reply) => {
    if (!env.FB_APP_ID || !env.FB_APP_SECRET) return json(reply, { error: 'not_configured' }, 503);
    if (await tooMany('auth_ip', clientIp(req), 30, 3600)) return json(reply, { error: 'too_many' }, 429);
    const b: any = req.body || {};
    const tok = String(b.access_token || '').slice(0, 1000);
    if (!tok) return json(reply, { error: 'invalid' }, 400);
    const d: any = await fetch(`https://graph.facebook.com/debug_token?input_token=${encodeURIComponent(tok)}&access_token=${encodeURIComponent(env.FB_APP_ID + '|' + env.FB_APP_SECRET)}`).then((r) => r.json()).catch(() => null);
    if (!d || !d.data || !d.data.is_valid || String(d.data.app_id) !== String(env.FB_APP_ID)) return json(reply, { error: 'invalid_token' }, 401);
    const me: any = await fetch('https://graph.facebook.com/me?fields=id,name,email&access_token=' + encodeURIComponent(tok)).then((r) => r.json()).catch(() => null);
    if (!me || !me.id || String(me.id) !== String(d.data.user_id)) return json(reply, { error: 'invalid_token' }, 401);
    const u = await upsertUser('facebook', me.id, me.email || '', me.name || '');
    return json(reply, { ok: true, token: await makeSocToken(env.TOKEN_SECRET, u.id), user: { name: u.name, email: u.email, provider: 'facebook' } });
  });

  // POST /api/otp/send {phone, email?} -> WhatsApp first, email fallback
  app.post('/api/otp/send', async (req, reply) => {
    const b: any = req.body || {};
    const phone = normPhone(b.phone);
    const email = String(b.email || '').trim().toLowerCase().slice(0, 120);
    if (!/^01\d{9}$/.test(phone)) return json(reply, { error: 'invalid_phone' }, 400);
    const emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    const wa = waConfigured(env), mail = mailConfigured(env) && emailOk;
    if (!wa && !mail) return json(reply, { error: 'otp_unavailable' }, 503);
    if (await tooMany('otp_ip', clientIp(req), 10, 3600)) return json(reply, { error: 'too_many' }, 429);
    if (await tooMany('otp_cool', phone, 1, 60)) return json(reply, { error: 'wait', retry_after: 60 }, 429);
    if (await tooMany('otp_phone', phone, 3, 600)) return json(reply, { error: 'too_many' }, 429);
    const code = newCode(), now = Math.floor(Date.now() / 1000);
    let channel: string | null = null;
    if (wa && await sendWhatsApp(env, phone, code).catch(() => false)) channel = 'whatsapp';
    else if (mail && await sendEmail(env, email, code).catch(() => false)) channel = 'email';
    if (!channel) return json(reply, { error: 'send_failed' }, 502);
    await OtpCode.updateMany({ phone, used: 0 }, { $set: { used: 1 } });
    await OtpCode.create({ id: await nextId('otp_codes'), phone, code_hash: await codeHash(env.TOKEN_SECRET, phone, code), channel, exp: now + 300, created: now });
    return json(reply, { ok: true, channel, expires_in: 300 });
  });

  // POST /api/otp/verify {phone, code} -> verified phone token (30 min)
  app.post('/api/otp/verify', async (req, reply) => {
    const b: any = req.body || {};
    const phone = normPhone(b.phone), code = String(b.code || '').trim();
    if (!/^01\d{9}$/.test(phone) || !/^\d{6}$/.test(code)) return json(reply, { error: 'invalid' }, 400);
    if (await tooMany('otp_vip', clientIp(req), 30, 3600)) return json(reply, { error: 'too_many' }, 429);
    const now = Math.floor(Date.now() / 1000);
    const r: any = await OtpCode.findOne({ phone, used: 0, exp: { $gt: now } }).sort({ id: -1 }).lean();
    if (!r) return json(reply, { error: 'expired' }, 400);
    if (r.tries >= 5) { await OtpCode.updateOne({ id: r.id }, { $set: { used: 1 } }); return json(reply, { error: 'too_many_tries' }, 429); }
    if (!safeEq(String(r.code_hash), await codeHash(env.TOKEN_SECRET, phone, code))) {
      await OtpCode.updateOne({ id: r.id }, { $inc: { tries: 1 } });
      return json(reply, { error: 'wrong_code' }, 400);
    }
    await OtpCode.updateOne({ id: r.id }, { $set: { used: 1 } });
    const exp = now + 1800;
    const sig = await mac(env.TOKEN_SECRET, 'ptok', `${phone}|${exp}`);
    return json(reply, { ok: true, verified_token: `${phone}.${exp}.${sig}` });
  });

  // POST /api/auth/email-send {email}
  app.post('/api/auth/email-send', async (req, reply) => {
    const b: any = req.body || {};
    const email = String(b.email || '').trim().toLowerCase().slice(0, 120);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return json(reply, { error: 'invalid_email' }, 400);
    if (isDemoEmail(env, email)) return json(reply, { ok: true, expires_in: 300 });
    if (!mailConfigured(env)) return json(reply, { error: 'not_configured' }, 503);
    if (await tooMany('em_ip', clientIp(req), 10, 3600)) return json(reply, { error: 'too_many' }, 429);
    if (await tooMany('em_cool', email, 1, 60)) return json(reply, { error: 'wait', retry_after: 60 }, 429);
    if (await tooMany('em_addr', email, 3, 600)) return json(reply, { error: 'too_many' }, 429);
    const code = newCode(), now = Math.floor(Date.now() / 1000);
    if (!(await sendEmail(env, email, code).catch(() => false))) return json(reply, { error: 'send_failed' }, 502);
    await OtpCode.updateMany({ phone: 'e:' + email, used: 0 }, { $set: { used: 1 } });
    await OtpCode.create({ id: await nextId('otp_codes'), phone: 'e:' + email, code_hash: await codeHash(env.TOKEN_SECRET, 'e:' + email, code), channel: 'email', exp: now + 300, created: now });
    return json(reply, { ok: true, expires_in: 300 });
  });

  // POST /api/auth/email-verify {email, code, name?}
  app.post('/api/auth/email-verify', async (req, reply) => {
    const b: any = req.body || {};
    const email = String(b.email || '').trim().toLowerCase().slice(0, 120), code = String(b.code || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !/^\d{6}$/.test(code)) return json(reply, { error: 'invalid' }, 400);
    if (await tooMany('em_vip', clientIp(req), 30, 3600)) return json(reply, { error: 'too_many' }, 429);
    if (isDemoEmail(env, email)) {
      if (await tooMany('demo_try', 'all', 20, 3600)) return json(reply, { error: 'too_many' }, 429);
      if (!(await sameSecret(code, String(env.DEMO_CODE).trim()))) return json(reply, { error: 'wrong_code' }, 400);
      const d = await upsertUser('demo', email, email, 'حساب تجريبي');
      return json(reply, { ok: true, token: await makeSocToken(env.TOKEN_SECRET, d.id, 60 * 60 * 24 * 7), user: { name: d.name, email: d.email, provider: 'demo' } });
    }
    const key = 'e:' + email, now = Math.floor(Date.now() / 1000);
    const r: any = await OtpCode.findOne({ phone: key, used: 0, exp: { $gt: now } }).sort({ id: -1 }).lean();
    if (!r) return json(reply, { error: 'expired' }, 400);
    if (r.tries >= 5) { await OtpCode.updateOne({ id: r.id }, { $set: { used: 1 } }); return json(reply, { error: 'too_many_tries' }, 429); }
    if (!safeEq(String(r.code_hash), await codeHash(env.TOKEN_SECRET, key, code))) { await OtpCode.updateOne({ id: r.id }, { $inc: { tries: 1 } }); return json(reply, { error: 'wrong_code' }, 400); }
    await OtpCode.updateOne({ id: r.id }, { $set: { used: 1 } });
    const u = await upsertUser('email', email, email, String(b.name || '').slice(0, 80));
    return json(reply, { ok: true, token: await makeSocToken(env.TOKEN_SECRET, u.id), user: { name: u.name, email: u.email, provider: 'email' } });
  });

  // GET/PUT /api/auth/profile - saved delivery details on the account
  const cleanDelivery = (d: any) => {
    d = d && typeof d === 'object' ? d : {};
    const pin = d.pin && Number.isFinite(Number(d.pin.lat)) && Number.isFinite(Number(d.pin.lng)) && Math.abs(Number(d.pin.lat)) <= 90 && Math.abs(Number(d.pin.lng)) <= 180 ? { lat: Number(d.pin.lat), lng: Number(d.pin.lng) } : null;
    return { name: S(d.name, 80), phone: S(d.phone, 20), gov: S(d.gov, 40), city: S(d.city, 80), addr: S(d.addr, 200), bld: S(d.bld, 20), floor: S(d.floor, 20), apt: S(d.apt, 20), landmark: S(d.landmark, 120), at: d.at === 'work' ? 'work' : 'home', pin, other: !!d.other };
  };
  const P = (v: any) => { try { return v ? JSON.parse(v) : null; } catch { return null; } };
  const same = (a: any, b: any) => JSON.stringify(a || null) === JSON.stringify(b || null);
  const recipientOf = (rec: any, home: any, u: any) => ({ name: S(rec && rec.name, 80) || S(home && home.name, 80) || S(u && u.name, 80), phone: S(rec && rec.phone, 20) || S(home && home.phone, 20) });
  const isEmpty = (d: any) => !d || !(d.addr || d.city || d.gov || d.phone || d.name);

  app.get('/api/auth/profile', async (req, reply) => {
    const u = await authSoc(req, env.TOKEN_SECRET);
    if (!u) return json(reply, { error: 'unauthorized' }, 401);
    const r: any = await SocialUser.findOne({ id: u.id }).lean();
    const home = P(r && r.delivery_json), work = P(r && r.work_json);
    let last_at: string | null = null;
    try { const lo: any = await Order.findOne({ social_user_id: u.id, address_type: { $ne: null } }).sort({ id: -1 }).lean(); last_at = lo ? lo.address_type : null; } catch { /* none */ }
    return json(reply, { user: { ...u, picture: r ? r.picture : null }, delivery: home, work, recipient: recipientOf(r && P(r.recipient_json), home, u), last_at });
  });

  app.put('/api/auth/profile', async (req, reply) => {
    const u = await authSoc(req, env.TOKEN_SECRET);
    if (!u) return json(reply, { error: 'unauthorized' }, 401);
    const b: any = req.body || {};
    const r: any = await SocialUser.findOne({ id: u.id }).lean();
    const cur: any = { home: P(r && r.delivery_json), work: P(r && r.work_json) };
    let rec = recipientOf(P(r && r.recipient_json), cur.home, u);
    if (b.recipient && typeof b.recipient === 'object') {
      const nr = { name: S(b.recipient.name, 80), phone: S(b.recipient.phone, 20) };
      if (nr.name.length < 2) return json(reply, { error: 'bad_name' }, 400);
      if (!nr.phone || !normPhone(nr.phone)) return json(reply, { error: 'bad_phone' }, 400);
      rec = nr;
      await SocialUser.updateOne({ id: u.id }, { $set: { recipient_json: JSON.stringify(rec) } });
      for (const l of ['home', 'work'] as const) if (cur[l] && !cur[l].other) cur[l] = { ...cur[l], name: rec.name, phone: rec.phone };
    }
    const next: any = { ...cur };
    const log: any[] = [];
    for (const [key, label] of [['delivery', 'home'], ['work', 'work']] as const) {
      if (b[key] === undefined) continue;
      const d: any = cleanDelivery(b[key]); d.at = label; d.other = !!(b[key] && b[key].other && d.name && d.phone);
      if (!d.other) { d.name = rec.name; d.phone = rec.phone; }
      if (d.phone && !normPhone(d.phone)) return json(reply, { error: 'bad_phone' }, 400);
      if (!same(cur[label], d)) { log.push([label, isEmpty(cur[label]) ? 'add' : 'edit', cur[label], d]); next[label] = d; }
    }
    if (b.delete === 'home' || b.delete === 'work') { const l = b.delete; if (!isEmpty(cur[l])) { log.push([l, 'delete', cur[l], null]); next[l] = null; } }
    for (const [label, action, o, n] of log) await AddressHistory.create({ id: await nextId('address_history'), social_user_id: u.id, label, action, old_json: o ? JSON.stringify(o) : null, new_json: n ? JSON.stringify(n) : null, at: nowUtc() });
    await SocialUser.updateOne({ id: u.id }, { $set: { delivery_json: next.home ? JSON.stringify(next.home) : null, work_json: next.work ? JSON.stringify(next.work) : null } });
    return json(reply, { ok: true, delivery: next.home, work: next.work, recipient: rec });
  });

  // GET /api/auth/orders - the signed-in user's orders
  app.get('/api/auth/orders', async (req, reply) => {
    const u = await authSoc(req, env.TOKEN_SECRET);
    if (!u) return json(reply, { error: 'unauthorized' }, 401);
    const rows: any[] = await Order.find({ social_user_id: u.id }).sort({ id: -1 }).limit(50).lean();
    const orders = rows.map((o) => ({ code: o.code, phone: o.phone, status: o.status, total: o.total, created_at: o.created_at, payment_method: o.payment_method, payment_status: o.payment_status, unpaid: !!o.payment_method && o.payment_method !== 'cod' && o.payment_status !== 'paid' && o.status !== 'canceled', can_cancel: canCancel(o), cancel: cancelInfo(o) }));
    return json(reply, { orders });
  });

  // GET/POST /api/auth/reviews
  app.get('/api/auth/reviews', async (req, reply) => {
    const u = await authSoc(req, env.TOKEN_SECRET);
    if (!u) return json(reply, { error: 'unauthorized' }, 401);
    const mine: any[] = (await Review.find({ social_user_id: u.id }).sort({ id: -1 }).limit(100).lean()).map((r: any) => ({ id: r.id, product_id: r.product_id, product_name: r.product_name, order_code: r.order_code, rating: r.rating, body: r.body, status: r.status, staff_reply: r.staff_reply, created_at: r.created_at }));
    const delivered: any[] = await Order.find({ social_user_id: u.id, status: 'delivered' }).sort({ id: -1 }).limit(100).lean();
    const items: any[] = [];
    for (const o of delivered) {
      const its: any[] = await OrderItem.find({ order_id: o.id }).lean();
      for (const i of its) items.push({ order_code: o.code, product_id: i.product_id, name: i.name });
    }
    const done = new Set(mine.map((r: any) => r.order_code + '|' + r.product_id));
    const seen = new Set();
    const todo = items.filter((i) => { const k = i.order_code + '|' + i.product_id; if (!i.product_id || done.has(k) || seen.has(k)) return false; seen.add(k); return true; });
    return json(reply, { mine, todo });
  });

  app.post('/api/auth/reviews', async (req, reply) => {
    const u = await authSoc(req, env.TOKEN_SECRET);
    if (!u) return json(reply, { error: 'unauthorized' }, 401);
    const b: any = req.body || {};
    const rating = Math.round(Number(b.rating)); const body = S(b.body, 600); const pid = Number(b.product_id); const code = S(b.order_code, 40);
    if (!(rating >= 1 && rating <= 5)) return json(reply, { error: 'bad_rating' }, 400);
    const o: any = await Order.findOne({ code, social_user_id: u.id, status: 'delivered' }).lean();
    const it: any = o ? await OrderItem.findOne({ order_id: o.id, product_id: pid }).lean() : null;
    if (!it) return json(reply, { error: 'not_eligible' }, 403);
    const ex = await Review.findOne({ social_user_id: u.id, product_id: pid, order_code: code }).lean();
    if (ex) return json(reply, { error: 'already_reviewed' }, 409);
    await Review.create({ id: await nextId('reviews'), product_id: pid, product_code: it.code || null, product_name: S(it.name, 120), order_code: code, social_user_id: u.id, display_name: shortName(u.name), rating, body: body || null, status: 'pending', created_at: nowUtc(), updated_at: nowUtc() });
    return json(reply, { ok: true });
  });

  // GET/POST /api/auth/requests - account deletion + order disputes
  app.get('/api/auth/requests', async (req, reply) => {
    const u = await authSoc(req, env.TOKEN_SECRET);
    if (!u) return json(reply, { error: 'unauthorized' }, 401);
    const rows: any[] = await CustRequest.find({ social_user_id: u.id }).sort({ id: -1 }).limit(30).lean();
    const requests = rows.map((r) => ({ id: r.id, kind: r.kind, order_code: r.order_code, reason: r.reason, details: r.details, status: r.status, staff_reply: r.staff_reply, created_at: r.created_at }));
    return json(reply, { requests, reasons: { delete: DEL_REASONS, dispute: DISPUTE_REASONS } });
  });

  app.post('/api/auth/requests', async (req, reply) => {
    const u = await authSoc(req, env.TOKEN_SECRET);
    if (!u) return json(reply, { error: 'unauthorized' }, 401);
    const b: any = req.body || {};
    const kind = b.kind === 'delete' ? 'delete' : b.kind === 'dispute' ? 'dispute' : '';
    if (!kind) return json(reply, { error: 'bad_kind' }, 400);
    const reason = S(b.reason, 80), details = S(b.details, 800);
    if (!(kind === 'delete' ? DEL_REASONS : DISPUTE_REASONS).includes(reason)) return json(reply, { error: 'bad_reason' }, 400);
    if (reason === 'أخرى' && details.length < 5) return json(reply, { error: 'details_required' }, 400);
    const pr: any = await SocialUser.findOne({ id: u.id }).lean().catch(() => null);
    let name = u.name || '', phone = '';
    try { const rc = JSON.parse(pr && pr.recipient_json || 'null') || JSON.parse(pr && pr.delivery_json || 'null'); if (rc) { name = rc.name || name; phone = rc.phone || ''; } } catch { /* none */ }
    let code: string | null = null;
    if (kind === 'dispute') {
      code = S(b.order_code, 40);
      const o: any = await Order.findOne({ code, social_user_id: u.id }).lean();
      if (!o) return json(reply, { error: 'order_not_found' }, 404);
      if (!phone) phone = o.phone || '';
    }
    const dup = await CustRequest.findOne({ social_user_id: u.id, kind, order_code: code || '', status: { $in: ['open', 'review'] } }).lean();
    if (dup) return json(reply, { error: 'already_open' }, 409);
    const since = new Date(Date.now() - 86400000).toISOString().slice(0, 19).replace('T', ' ');
    const rows = await CustRequest.countDocuments({ social_user_id: u.id, created_at: { $gt: since } });
    if (rows >= 5) return json(reply, { error: 'too_many' }, 429);
    await CustRequest.create({ id: await nextId('cust_requests'), kind, social_user_id: u.id, customer_name: S(name, 80), phone: S(phone, 20), order_code: code, reason, details: details || null, status: 'open', created_at: nowUtc(), updated_at: nowUtc() });
    return json(reply, { ok: true });
  });

  // POST /api/auth/logout - revoke every token of this account (all devices)
  app.post('/api/auth/logout', async (req, reply) => {
    const u = await authSoc(req, env.TOKEN_SECRET);
    if (!u) return json(reply, { ok: true });
    await SocialUser.updateOne({ id: u.id }, { $inc: { token_version: 1 } });
    return json(reply, { ok: true });
  });

  // POST /api/auth/phone-login {verified_token} -> session. The phone is proven by /api/otp/verify (WhatsApp/email code).
  app.post('/api/auth/phone-login', async (req, reply) => {
    if (await tooMany('phone_login', clientIp(req), 30, 3600)) return json(reply, { error: 'too_many' }, 429);
    const [phone, exp, sig] = String((req.body as any)?.verified_token || '').split('.');
    if (!/^01\d{9}$/.test(phone || '') || !exp || !sig || Number(exp) < Date.now() / 1000) return json(reply, { error: 'invalid' }, 400);
    if (!safeEq(sig, await mac(env.TOKEN_SECRET, 'ptok', `${phone}|${exp}`))) return json(reply, { error: 'invalid' }, 400);
    const u = await upsertUser('phone', phone, '', '');
    await SocialUser.updateOne({ id: u.id }, { $set: { phone_verified: 1, phone } });
    return json(reply, { ok: true, token: await makeSocToken(env.TOKEN_SECRET, u.id), user: { name: u.name || '', email: '', provider: 'phone', phone } });
  });

  // POST /api/auth/delete - delete the signed-in account
  app.post('/api/auth/delete', async (req, reply) => {
    const u = await authSoc(req, env.TOKEN_SECRET);
    if (!u) return json(reply, { error: 'unauthorized' }, 401);
    await Order.updateMany({ social_user_id: u.id }, { $set: { social_user_id: null } });
    if (u.email) await OtpCode.deleteMany({ phone: 'e:' + String(u.email).toLowerCase() });
    await SocialUser.deleteOne({ id: u.id });
    return json(reply, { ok: true });
  });

  // POST /api/aff/apply + GET info
  const cleanA = (s: unknown, n: number) => String(s ?? '').replace(/[-<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
  const rnd = (n: number) => { const a = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; const ua = (globalThis.crypto as any).getRandomValues(new Uint8Array(n)); return [...ua].map((x: number) => a[x % a.length]).join(''); };
  app.post('/api/aff/apply', async (req, reply) => {
    if (!(await affEnabled())) return json(reply, { error: 'disabled' }, 404);
    const b: any = req.body || {};
    if (b.website) return json(reply, { ok: true });
    const name = cleanA(b.name, 80), phone = normPhone(b.phone);
    const wt = ['vodafone_cash', 'instapay'].includes(b.wallet_type) ? b.wallet_type : '';
    const wn = String(b.wallet_number || '').replace(/[\s-]/g, '').slice(0, 40), channel = cleanA(b.channel, 120);
    if (!name || !/^01[0125]\d{8}$/.test(phone)) return json(reply, { error: 'bad_input' }, 400);
    if (!wt || !wn) return json(reply, { error: 'wallet_required' }, 400);
    if (await tooMany('aff_apply', clientIp(req), 5, 3600)) return json(reply, { error: 'rate_limited' }, 429);
    try {
      const ex = await Affiliate.findOne({ phone }).lean();
      if (ex) return json(reply, { error: 'exists' }, 409);
      let code = '';
      for (let i = 0; i < 5; i++) { const c = 'R' + rnd(5); if (!(await Affiliate.findOne({ code: c }).lean()) && !(await Coupon.findOne({ code: c }).lean())) { code = c; break; } }
      if (!code) return json(reply, { error: 'try_again' }, 503);
      const token = rnd(24);
      await Affiliate.create({ id: await nextId('affiliates'), name, phone, code, token, wallet_type: wt, wallet_number: wn, channel, status: 'pending', created_at: nowUtc() });
      return json(reply, { ok: true, code, token, status: 'pending' }, 201);
    } catch { return json(reply, { error: 'db unavailable' }, 503); }
  });
  app.get('/api/aff/apply', async (_req, reply) => {
    if (!(await affEnabled())) return json(reply, { error: 'disabled' }, 404);
    return json(reply, { rate: await defaultRate(), min_payout: MIN_PAYOUT }, 200, { 'Cache-Control': 'public, max-age=300' });
  });

  // GET /api/aff/me?token=
  app.get('/api/aff/me', async (req, reply) => {
    const t = String((req.query as any).token || '').slice(0, 40);
    if (t.length < 16) return json(reply, { error: 'unauthorized' }, 401);
    if (!(await affEnabled())) return json(reply, { error: 'disabled' }, 404);
    try {
      const a: any = await Affiliate.findOne({ token: t }).lean();
      if (!a) return json(reply, { error: 'unauthorized' }, 401);
      const clicks = await AffClick.countDocuments({ affiliate_id: a.id });
      const rows = await AffOrder.aggregate([{ $match: { affiliate_id: a.id } }, { $group: { _id: '$status', n: { $sum: 1 }, s: { $sum: { $ifNull: ['$amount', 0] } } } }]);
      const by: Record<string, any> = {}; for (const r of rows) by[r._id] = r;
      const g = (k: string) => (by[k] ? by[k].s : 0);
      return json(reply, {
        name: a.name, code: a.code, status: a.status, rate: a.rate_override != null ? a.rate_override : await defaultRate(), clicks,
        orders: Object.values(by).reduce((s: number, r: any) => s + r.n, 0), delivered: (by.approved ? by.approved.n : 0) + (by.paid ? by.paid.n : 0),
        pending: g('pending'), approved: g('approved'), paid: g('paid'),
      }, 200, { 'Cache-Control': 'no-store' });
    } catch { return json(reply, { error: 'db unavailable' }, 503); }
  });
}
