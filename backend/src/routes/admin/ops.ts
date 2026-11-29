// Admin API: backup dump, change feed, orders CSV, import margins, web push (needs FCM).
import type { FastifyInstance } from 'fastify';
import mongoose from 'mongoose';
import { ActivityLog, Order, OrderItem, Product, Setting, nowUtc } from '../../models.js';
import { area, body, json, owner, query, type Env } from './_shared.js';

const DEFAULT_BANDS = [{ upto: 100 as number | null, pct: 40 }, { upto: 300, pct: 30 }, { upto: 800, pct: 25 }, { upto: null as number | null, pct: 20 }];

export async function opsAdminRoutes(app: FastifyInstance, env: Env) {
  // GET /api/admin/backup - full dump, secrets masked
  app.get('/api/admin/backup', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const MASK_COLS = /pass|hash|salt|token|secret|bot/i;
    const MASK_SETTING_KEYS = /token|secret|pass|bot|key/i;
    const db = mongoose.connection.db;
    if (!db) return json(reply, { error: 'db unavailable' }, 503);
    const collections = await db.listCollections().toArray();
    const dump: { exported_at: string; tables: Record<string, unknown[]> } = { exported_at: new Date().toISOString(), tables: {} };
    for (const c of collections.sort((a, b) => a.name.localeCompare(b.name))) {
      if (c.name.startsWith('system.')) continue;
      const rows: any[] = c.name === 'images'
        ? await db.collection('images').find({}, { projection: { id: 1, content_type: 1 } }).toArray()
        : await db.collection(c.name).find({}).toArray();
      dump.tables[c.name] = rows.map((r) => {
        const o: any = { ...r, _id: String(r._id) };
        for (const k of Object.keys(o)) if (MASK_COLS.test(k) && o[k]) o[k] = '***';
        if (c.name === 'settings' && MASK_SETTING_KEYS.test(String(o.key || ''))) o.value = '***';
        if (c.name === 'images') o.data_bytes = 0;
        return o;
      });
    }
    reply.header('Content-Type', 'application/json; charset=utf-8');
    reply.header('Content-Disposition', `attachment; filename="panda-backup-${new Date().toISOString().slice(0, 10)}.json"`);
    return reply.send(JSON.stringify(dump, null, 1));
  });

  // GET /api/admin/push - web push needs an FCM service account
  app.get('/api/admin/push', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    return json(reply, { configured: false, history: [] });
  });

  app.post('/api/admin/push', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    return json(reply, { ok: false, error: 'not_configured', detail: 'web push needs an FCM service account (FCM_* env vars)' }, 409);
  });

  // GET /api/admin/stream - change feed for the dashboard (signals only)
  app.get('/api/admin/stream', async (req, reply) => {
    const a = await area(req, env, 'any');
    if (!a) return json(reply, { error: 'unauthorized' }, 401);
    if (a.role === 'vendor') return json(reply, { error: 'forbidden' }, 403);
    const qp = query(req);
    let o = Number(qp.o) || 0;
    let ac = Number(qp.a) || 0;
    const latest = async () => {
      const [maxOrder, maxAct] = await Promise.all([
        Order.findOne({}).sort({ id: -1 }).select('id').lean(),
        ActivityLog.findOne({}).sort({ id: -1 }).select('id').lean(),
      ]);
      return { o: (maxOrder as any)?.id || 0, a: (maxAct as any)?.id || 0 };
    };
    reply.raw.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-store, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    const send = (obj: unknown) => reply.raw.write(`data: ${JSON.stringify(obj)}\n\n`);
    reply.raw.write(': open\n\n');
    let cur = await latest();
    if (!o && !ac) {
      o = cur.o;
      ac = cur.a;
      send({ t: 'hello', o, a: ac });
    }
    let idle = 0;
    let closed = false;
    req.raw.on('close', () => { closed = true; });
    for (let i = 0; i < 38 && !closed; i++) {
      if (cur.o !== o || cur.a !== ac) {
        let kinds: string[] = [];
        if (cur.a > ac) {
          const rows: any[] = await ActivityLog.find({ id: { $gt: ac } }).sort({ id: 1 }).limit(5).lean();
          kinds = rows.map((r) => `${r.kind}:${r.action}`);
        }
        const t = cur.o > o ? 'order' : 'change';
        o = cur.o;
        ac = cur.a;
        idle = 0;
        send({ t, o, a: ac, kinds });
      } else if (++idle >= 7) {
        idle = 0;
        reply.raw.write(': hb\n\n');
      }
      await new Promise((r) => setTimeout(r, 2000));
      if (closed) break;
      cur = await latest();
    }
    send({ t: 'bye', o, a: ac });
    reply.raw.end();
    return reply;
  });

  // GET /api/admin/export - orders CSV
  app.get('/api/admin/export', async (req, reply) => {
    if (!(await area(req, env, 'orders'))) return json(reply, { error: 'unauthorized' }, 401);
    const esc = (v: unknown) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const orders: any[] = await Order.find({}).sort({ created_at: -1 }).limit(1000).lean();
    const items: any[] = await OrderItem.find({ order_id: { $in: orders.map((o) => o.id) } }).select('order_id name size qty').lean();
    const rows = [[
      'code', 'date', 'name', 'phone', 'governorate', 'address', 'items', 'subtotal', 'shipping', 'discount',
      'coupon', 'total', 'status', 'return_type', 'return_reason', 'returned_at', 'refund_amount', 'refund_note',
    ].join(',')];
    for (const o of orders) {
      const itemsStr = items.filter((i) => i.order_id === o.id).map((i) => `${i.name}${i.size ? ` (${i.size})` : ''} x${i.qty}`).join(' | ');
      rows.push([
        o.code, o.created_at, o.customer_name, o.phone, o.governorate, o.address, itemsStr, o.subtotal,
        o.shipping_fee, o.discount, o.coupon || '', o.total, o.status,
        o.return_type === 'shipment' ? 'مرتجع شحن' : o.return_type === 'customer' ? 'مرتجع عميلة' : '',
        o.return_reason || '', o.returned_at || '', o.refund_amount ?? '', o.refund_note || '',
      ].map(esc).join(','));
    }
    reply.header('Content-Type', 'text/csv; charset=utf-8');
    reply.header('Content-Disposition', 'attachment; filename="panda-orders.csv"');
    return reply.send('\ufeff' + rows.join('\n'));
  });

  // ---- import margins ----
  async function loadBands(): Promise<{ upto: number | null; pct: number }[]> {
    const row: any = await Setting.findOne({ key: 'import_margins' }).lean();
    if (row?.value) {
      try {
        const parsed = JSON.parse(row.value);
        if (Array.isArray(parsed) && parsed.length) return parsed;
      } catch { /* defaults */ }
    }
    return DEFAULT_BANDS;
  }

  app.get('/api/admin/margins', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const suppliers = await Product.aggregate([
      { $match: { supplier: { $nin: [null, ''] }, active: 1 } },
      { $group: { _id: '$supplier', n: { $sum: 1 } } },
      { $project: { _id: 0, supplier: '$_id', n: 1 } },
    ]);
    return json(reply, { bands: await loadBands(), suppliers });
  });

  app.post('/api/admin/margins', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    let bands: { upto: number | null; pct: number }[] = Array.isArray(b.bands)
      ? b.bands.slice(0, 8).map((x: any) => ({
          upto: x.upto === null || x.upto === '' || x.upto === undefined ? null : Number(x.upto),
          pct: Number(x.pct),
        }))
      : await loadBands();
    const bad = bands.some((x) => !Number.isFinite(x.pct) || x.pct < 0 || x.pct > 300 || (x.upto !== null && !(x.upto > 0)));
    if (bad) return json(reply, { error: 'bad bands' }, 400);
    bands = bands.sort((p, q) => (p.upto === null ? 1e12 : p.upto) - (q.upto === null ? 1e12 : q.upto));
    if (bands[bands.length - 1].upto !== null) bands.push({ upto: null, pct: bands[bands.length - 1].pct });
    await Setting.updateOne({ key: 'import_margins' }, { $set: { value: JSON.stringify(bands) } }, { upsert: true });
    let changed = 0;
    if (b.apply) {
      const supplier = String(b.supplier || '').trim();
      const filter: Record<string, unknown> = { supplier: { $nin: [null, ''] }, cost_price: { $gt: 0 } };
      if (supplier) filter.supplier = supplier;
      const products: any[] = await Product.find(filter).select('id cost_price').lean();
      for (const p of products) {
        const band = bands.find((x) => x.upto === null || Number(p.cost_price) <= x.upto);
        if (!band) continue;
        const price = Math.ceil((Number(p.cost_price) * (1 + band.pct / 100)) / 5) * 5;
        await Product.updateOne({ id: p.id }, { $set: { price, updated_at: nowUtc() } });
        changed++;
      }
    }
    return json(reply, { ok: true, bands, changed });
  });
}
