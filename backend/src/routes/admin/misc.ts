// Admin API: coupons, image upload, order timeline, error log, CRM tasks, pay rules, telegram.
import type { FastifyInstance } from 'fastify';
import {
  Coupon, CouponRedemption, CrmTask, Customer, ErrLog, Image, Order, OrderEvent, Setting, TgLog, nextId, nowUtc,
} from '../../models.js';
import { loadRules } from '../../lib/live.js';
import { area, body, json, owner, query, type Env } from './_shared.js';

const strip = (o: any) => {
  const { _id, __v, ...rest } = o;
  return rest;
};
const clean = (v: unknown, n: number) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const numOrNull = (v: unknown) => (v === null || v === undefined || v === '' ? null : Math.max(0, Number(v) || 0));

export async function miscAdminRoutes(app: FastifyInstance, env: Env) {
  // ---- coupons ----
  app.get('/api/admin/coupons', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const red = query(req).redemptions;
    if (red) {
      const rows: any[] = await CouponRedemption.find({ code: String(red) }).sort({ created_at: -1 }).limit(200).lean();
      const customers: any[] = await Customer.find({ id: { $in: rows.map((r) => r.customer_id).filter(Boolean) } }).select('id name').lean();
      const nameById = new Map(customers.map((c) => [c.id, c.name]));
      return json(reply, {
        redemptions: rows.map((r) => ({
          code: r.code, order_code: r.order_code, discount: r.discount, status: r.status,
          created_at: r.created_at, name: nameById.get(r.customer_id) || null, phone: r.phone,
        })),
      });
    }
    const rows: any[] = await Coupon.find({}).sort({ created_at: -1 }).lean();
    const used = await CouponRedemption.aggregate([
      { $match: { status: { $ne: 'canceled' } } },
      { $group: { _id: '$code', n: { $sum: 1 } } },
    ]);
    const usedBy = new Map(used.map((u) => [u._id, u.n]));
    return json(reply, {
      coupons: rows.map((c) => ({
        code: c.code, kind: c.kind, value: c.value, active: c.active, created_at: c.created_at,
        max_uses: c.max_uses, per_customer: c.per_customer, min_order: c.min_order, max_discount: c.max_discount,
        expires_at: c.expires_at, audience: c.audience, note: c.note, used_count: usedBy.get(c.code) || 0,
      })),
    });
  });

  app.post('/api/admin/coupons', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const code = String(b.code || '').trim().toUpperCase().replace(/[^A-Z0-9\u0600-\u06ff-]/g, '').slice(0, 40);
    const kind = b.kind === 'fixed' ? 'fixed' : 'percent';
    const value = Math.max(1, Math.min(kind === 'percent' ? 100 : 100000, Number(b.value) || 0));
    if (!code) return json(reply, { error: 'bad code' }, 400);
    let pcn = Number(b.per_customer);
    if (!Number.isFinite(pcn)) pcn = 1;
    const perCustomer = b.per_customer === '' || b.per_customer == null ? 1 : Math.max(0, Math.min(100, Math.floor(pcn)));
    const expiresAt = /^\d{4}-\d{2}-\d{2}$/.test(String(b.expires_at || '')) ? String(b.expires_at) : null;
    const audience = ['all', 'new', 'returning'].includes(String(b.audience)) ? String(b.audience) : 'all';
    const sets = {
      kind, value, max_uses: numOrNull(b.max_uses), per_customer: perCustomer,
      min_order: Math.max(0, Number(b.min_order) || 0), max_discount: numOrNull(b.max_discount),
      expires_at: expiresAt, audience, note: clean(b.note, 200), active: 1,
    };
    const existing: any = await Coupon.findOne({ code }).lean();
    if (existing) await Coupon.updateOne({ code }, { $set: sets });
    else await Coupon.create({ id: await nextId('coupons'), code, created_at: nowUtc(), ...sets });
    return json(reply, { ok: true }, 201);
  });

  app.patch('/api/admin/coupons', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    await Coupon.updateOne({ code: String(b.code || '') }, { $set: { active: b.active ? 1 : 0 } });
    return json(reply, { ok: true });
  });

  app.delete('/api/admin/coupons', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const code = String(query(req).code || '');
    await Coupon.deleteOne({ code });
    await CouponRedemption.deleteMany({ code });
    return json(reply, { ok: true });
  });

  // ---- image upload ----
  app.post('/api/admin/upload', async (req, reply) => {
    if (!(await area(req, env, 'products'))) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const data = String(b.data || '');
    const ct = String(b.content_type || 'image/jpeg').slice(0, 60);
    if (!data || data.length > 3 * 1024 * 1024) return json(reply, { error: 'image too large' }, 400);
    if (!/^image\/(jpeg|png|webp|gif)$/.test(ct)) return json(reply, { error: 'unsupported type' }, 400);
    if (!/^[A-Za-z0-9+/=]+$/.test(data)) return json(reply, { error: 'bad data' }, 400);
    const head = Buffer.from(data.slice(0, 24), 'base64');
    const sig = head[0] === 0xff && head[1] === 0xd8 ? 'image/jpeg' : head.subarray(1, 4).toString() === 'PNG' ? 'image/png' : head.subarray(0, 3).toString() === 'GIF' ? 'image/gif' : head.subarray(0, 4).toString() === 'RIFF' && head.subarray(8, 12).toString() === 'WEBP' ? 'image/webp' : '';
    if (!sig || sig !== ct) return json(reply, { error: 'file is not a valid image' }, 400);
    const id = await nextId('images');
    await Image.create({ id, content_type: sig, data, created_at: nowUtc() });
    return json(reply, { ok: true, url: `/api/img/${id}` }, 201);
  });

  // ---- order timeline + notes ----
  app.get('/api/admin/events', async (req, reply) => {
    if (!(await area(req, env, 'orders'))) return json(reply, { error: 'unauthorized' }, 401);
    const oid = Number(query(req).order_id);
    if (!oid) return json(reply, { error: 'order_id required' }, 400);
    const rows: any[] = await OrderEvent.find({ order_id: oid }).sort({ created_at: 1, id: 1 }).lean();
    return json(reply, { events: rows.map((e) => ({ id: e.id, kind: e.kind, value: e.value, by: e.by, created_at: e.created_at })) });
  });

  app.post('/api/admin/events', async (req, reply) => {
    const a = await area(req, env, 'orders');
    if (!a) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const oid = Number(b.order_id);
    const kind = b.kind === 'contact' ? 'contact' : 'note';
    const value = String(b.value || '').trim().slice(0, 500);
    if (!oid || !value) return json(reply, { error: 'missing fields' }, 400);
    await OrderEvent.create({ id: await nextId('order_events'), order_id: oid, kind, value, by: a.user, created_at: nowUtc() });
    return json(reply, { ok: true }, 201);
  });

  // ---- error log ----
  app.get('/api/admin/errors', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const rows: any[] = await ErrLog.find({}).sort({ last: -1 }).limit(50).lean();
    return json(reply, { ok: true, errors: rows.map(strip) });
  });

  app.post('/api/admin/errors', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    await ErrLog.deleteMany({});
    return json(reply, { ok: true });
  });

  // ---- CRM tasks ----
  app.get('/api/admin/tasks', async (req, reply) => {
    if (!(await area(req, env, 'orders'))) return json(reply, { error: 'unauthorized' }, 401);
    const scope = String(query(req).scope || 'open');
    const filter: Record<string, unknown> = scope === 'done' ? { done: 1 } : scope === 'all' ? {} : { done: 0 };
    const rows: any[] = await CrmTask.find(filter).sort({ due: 1, id: -1 }).limit(100).lean();
    const orders: any[] = await Order.find({ id: { $in: rows.map((r) => r.order_id).filter(Boolean) } }).select('id code customer_name phone').lean();
    const byId = new Map(orders.map((o) => [o.id, o]));
    const now = new Date().toISOString().slice(0, 16);
    const tasks = rows.map((t) => ({
      id: t.id, title: t.title, kind: t.kind, order_id: t.order_id, owner: t.owner, due_at: t.due,
      done_at: t.done ? '1' : null, created_by: t.created_by, created_at: t.created_at,
      order_code: byId.get(t.order_id)?.code || null, customer_name: byId.get(t.order_id)?.customer_name || null,
      phone: byId.get(t.order_id)?.phone || null,
    }));
    return json(reply, { tasks, overdue: tasks.filter((t) => !t.done_at && t.due_at && String(t.due_at) < now).length });
  });

  app.post('/api/admin/tasks', async (req, reply) => {
    const a = await area(req, env, 'orders');
    if (!a) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const title = clean(b.title, 200);
    if (!title) return json(reply, { error: 'title required' }, 400);
    const due = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(String(b.due_at || '')) ? String(b.due_at).slice(0, 16) : null;
    const kind = ['task', 'callback', 'followup'].includes(String(b.kind)) ? String(b.kind) : 'task';
    const id = await nextId('crm_tasks');
    await CrmTask.create({ id, title, kind, order_id: Number(b.order_id) || null, due, done: 0, note: a.user, created_at: nowUtc() });
    return json(reply, { ok: true, id }, 201);
  });

  app.patch('/api/admin/tasks', async (req, reply) => {
    if (!(await area(req, env, 'orders'))) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const id = Number(b.id);
    if (!id) return json(reply, { error: 'id required' }, 400);
    await CrmTask.updateOne({ id }, { $set: { done: b.done === false ? 0 : 1 } });
    return json(reply, { ok: true });
  });

  app.delete('/api/admin/tasks', async (req, reply) => {
    if (!(await area(req, env, 'orders'))) return json(reply, { error: 'unauthorized' }, 401);
    const id = Number(query(req).id);
    if (!id) return json(reply, { error: 'id required' }, 400);
    await CrmTask.deleteOne({ id });
    return json(reply, { ok: true });
  });

  // ---- payment rules ----
  app.get('/api/admin/pay-rules', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    return json(reply, { rules: await loadRules() });
  });

  app.put('/api/admin/pay-rules', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const rules = Array.isArray(b.rules) ? b.rules.slice(0, 30) : [];
    await Setting.updateOne({ key: 'payment_rules' }, { $set: { value: JSON.stringify(rules) } }, { upsert: true });
    return json(reply, { ok: true, rules });
  });

  // ---- telegram setup ----
  app.get('/api/admin/telegram', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const rows: any[] = await Setting.find({ key: { $in: ['telegram_bot_token', 'telegram_chat_id', 'telegram_orders_chat_id', 'tg_orders_on'] } }).lean();
    const conf: Record<string, string> = {};
    for (const r of rows) conf[r.key] = r.value;
    const log: any[] = await TgLog.find({}).sort({ id: -1 }).limit(10).lean();
    return json(reply, {
      has_token: !!conf.telegram_bot_token,
      chat_set: !!(conf.telegram_orders_chat_id || conf.telegram_chat_id),
      on: conf.tg_orders_on === '1',
      log: log.map((l) => ({ order_code: l.order_code, kind: l.kind, ok: l.ok, error: l.error, ts: l.ts })),
    });
  });

  app.post('/api/admin/telegram', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const tokenRow: any = await Setting.findOne({ key: 'telegram_bot_token' }).lean();
    const token = tokenRow?.value || env.TELEGRAM_BOT_TOKEN;
    if (!token) return json(reply, { error: 'no token saved' }, 400);
    if (b.action === 'detect') {
      const r: any = await fetch(`https://api.telegram.org/bot${token}/getUpdates?limit=50`).then((x) => x.json()).catch(() => null);
      if (!r || !r.ok) return json(reply, { error: 'telegram rejected the token' }, 400);
      const chats = (r.result || [])
        .map((u: any) => u.channel_post?.chat?.id || u.my_chat_member?.chat?.id || u.message?.chat?.id)
        .filter(Boolean);
      if (!chats.length) return json(reply, { ok: false, error: 'no messages yet' });
      const chatId = String(chats[chats.length - 1]);
      await Setting.updateOne({ key: 'telegram_orders_chat_id' }, { $set: { value: chatId } }, { upsert: true });
      return json(reply, { ok: true, chat_id: chatId });
    }
    if (b.action === 'test') {
      const cidRow: any = await Setting.findOne({ key: 'telegram_orders_chat_id' }).lean();
      const cid = cidRow?.value || env.TELEGRAM_CHAT_ID;
      if (!cid) return json(reply, { error: 'no chat id yet' }, 400);
      const r: any = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chat_id: cid, text: 'تم تفعيل إشعارات الطلبات.' }),
      }).then((x) => x.json()).catch(() => null);
      if (!r || !r.ok) return json(reply, { error: 'send failed' }, 400);
      return json(reply, { ok: true });
    }
    return json(reply, { error: 'unknown action' }, 400);
  });
}
