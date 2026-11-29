// Vendor API (vendor role only, scoped server-side to the signed-in vendor).
// Ported from the live functions/api/vendor/{orders,stats}.js. Never exposes customer name, phone or address.
import type { FastifyInstance } from 'fastify';
import { authRole } from '../lib/live.js';
import { tgNotify } from '../lib/live.js';
import { Order, OrderItem, Product, ProductVariant, Staff, VendorSettlement, VendorSubOrder, nowUtc } from '../models.js';
import { statement, DEFAULT_COMMISSION } from './admin/vendors.js';

const SUB_STATUSES = ['new', 'accepted', 'ready', 'picked_up', 'oos_flagged'];
const send = (reply: any, data: unknown, status = 200) => reply.header('Cache-Control', 'no-store').status(status).send(data);

export async function vendorRoutes(app: FastifyInstance, env: Record<string, string>) {
  const vendorOnly = async (req: any) => {
    const a = await authRole(req, env.ADMIN_PASSWORD || '');
    return a && a.role === 'vendor' ? a : null;
  };

  app.get('/api/vendor/orders', async (req, reply) => {
    const a = await vendorOnly(req);
    if (!a) return send(reply, { error: 'unauthorized' }, 401);
    const q = (req.query ?? {}) as Record<string, any>;
    const page = Math.max(1, Number(q.page) || 1), limit = 20;
    const f: Record<string, unknown> = { vendor: a.user };
    if (SUB_STATUSES.includes(String(q.status || ''))) f.status = q.status;
    const rows: any[] = await VendorSubOrder.find(f).sort({ id: -1 }).skip((page - 1) * limit).limit(limit).lean();
    const orders: any[] = await Order.find({ id: { $in: rows.map((r) => r.order_id) } }).select('id code created_at status').lean();
    const oBy = new Map(orders.map((o) => [o.id, o]));
    const suborders = [];
    for (const s of rows) {
      const o = oBy.get(s.order_id);
      if (!o) continue;
      const lines: any[] = await OrderItem.find({ order_id: s.order_id }).lean();
      const prods: any[] = await Product.find({ id: { $in: lines.map((l) => l.product_id) }, vendor: a.user }).select('id').lean();
      const mine = new Set(prods.map((p) => p.id));
      const items = lines.filter((l) => mine.has(l.product_id)).map((l) => ({ name: l.name, code: l.code, color: l.color, size: l.size, qty: l.qty, price: l.price }));
      suborders.push({
        id: s.id, order_id: s.order_id, status: s.status, accepted_at: s.accepted_at ?? null, ready_at: s.ready_at ?? null,
        picked_up_at: s.picked_up_at ?? null, oos_note: s.oos_note ?? null, created_at: s.created_at,
        code: o.code, order_at: o.created_at, order_status: o.status, items,
        total: items.reduce((t, i) => t + (i.price || 0) * (i.qty || 0), 0),
      });
    }
    const total = await VendorSubOrder.countDocuments(f);
    const new_count = await VendorSubOrder.countDocuments({ vendor: a.user, status: 'new' });
    return send(reply, { suborders, total, new_count, page, limit });
  });

  app.post('/api/vendor/orders', async (req, reply) => {
    const a = await vendorOnly(req);
    if (!a) return send(reply, { error: 'unauthorized' }, 401);
    const b: any = req.body && typeof req.body === 'object' ? req.body : null;
    if (!b) return send(reply, { error: 'bad json' }, 400);
    const id = Number(b.id), action = String(b.action || '');
    if (!id) return send(reply, { error: 'id required' }, 400);
    const s: any = await VendorSubOrder.findOne({ id }).lean();
    if (!s || s.vendor !== a.user) return send(reply, { error: 'not found' }, 404);
    const o: any = await Order.findOne({ id: s.order_id }).select('code').lean();
    const shop: any = await Staff.findOne({ username: a.user }).select('display_name').lean();
    const shopName = shop?.display_name || a.user;
    if (action === 'accept') {
      if (s.status !== 'new') return send(reply, { error: 'bad state' }, 400);
      await VendorSubOrder.updateOne({ id }, { $set: { status: 'accepted', accepted_at: nowUtc() } });
    } else if (action === 'ready') {
      if (s.status !== 'accepted') return send(reply, { error: 'bad state' }, 400);
      await VendorSubOrder.updateOne({ id }, { $set: { status: 'ready', ready_at: nowUtc() } });
      await tgNotify(`📦 الطلب ${o?.code} جاهز للاستلام من ${shopName} — المندوب يقدر يعدّي.`).catch(() => {});
    } else if (action === 'oos') {
      if (s.status !== 'new' && s.status !== 'accepted') return send(reply, { error: 'bad state' }, 400);
      const note = String(b.note || '').trim().slice(0, 200);
      await VendorSubOrder.updateOne({ id }, { $set: { status: 'oos_flagged', oos_note: note || null } });
      await tgNotify(`⚠️ ${shopName} بلّغ عن نقص مخزون في الطلب ${o?.code}${note ? ': ' + note : ''} — محتاج تدخلك (استبدال أو إلغاء القطعة).`).catch(() => {});
    } else return send(reply, { error: 'bad action' }, 400);
    return send(reply, { ok: true });
  });

  app.get('/api/vendor/stats', async (req, reply) => {
    const a = await vendorOnly(req);
    if (!a) return send(reply, { error: 'unauthorized' }, 401);
    const q = (req.query ?? {}) as Record<string, any>;
    const ok = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) ? String(v) : '');
    const from = ok(q.from), to = ok(q.to);
    const me: any = await Staff.findOne({ username: a.user }).lean();
    const pct = me && me.commission_pct != null ? Number(me.commission_pct) : DEFAULT_COMMISSION;
    const inRange = (d: string) => (!from || d.slice(0, 10) >= from) && (!to || d.slice(0, 10) <= to);
    const ranged = await statement(a.user, inRange);
    const all = await statement(a.user);
    const gross = all.delivered_sales;
    const commissionDue = Math.round(gross * pct) / 100;
    const settledAgg = await VendorSettlement.aggregate([{ $match: { vendor: a.user } }, { $group: { _id: null, s: { $sum: '$amount' } } }]);
    const settled = settledAgg[0]?.s || 0;
    const pipe = await VendorSubOrder.aggregate([{ $match: { vendor: a.user } }, { $group: { _id: '$status', n: { $sum: 1 } } }]);
    const pipeline: Record<string, number> = {};
    for (const r of pipe) pipeline[r._id] = r.n;
    const prods: any[] = await Product.find({ vendor: a.user, active: 1 }).lean();
    const low_stock = [];
    for (const p of prods) {
      const vs: any[] = await ProductVariant.find({ product_id: p.id }).select('stock').lean();
      const left = vs.length ? vs.reduce((t, v) => t + (v.stock || 0), 0) : p.stock;
      if (left != null && left <= 3) low_stock.push({ name: p.name, code: p.code, left });
    }
    const settlements = (await VendorSettlement.find({ vendor: a.user }).sort({ id: -1 }).limit(20).lean()).map((s: any) => ({ id: s.id, amount: s.amount, note: s.note, created_at: s.created_at }));
    return send(reply, {
      shop: me?.display_name || a.user, commission_pct: pct,
      pending_sales: ranged.pending_sales, delivered_sales: ranged.delivered_sales, returned_sales: ranged.returned_sales,
      items_sold: ranged.items_sold, orders_count: ranged.orders_count, best_sellers: ranged.best,
      gross_delivered: gross, commission_due: commissionDue, settled_total: settled,
      net_payable: Math.round((gross - commissionDue - settled) * 100) / 100, pipeline, low_stock, settlements,
    });
  });
}
