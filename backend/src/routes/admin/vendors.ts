// Admin API: owner-only vendor statements and the settlement ledger (live functions/api/admin/vendors.js).
import type { FastifyInstance } from 'fastify';
import { Order, OrderItem, Product, Staff, VendorSettlement, VendorSubOrder, nextId, nowUtc } from '../../models.js';
import { body, json, owner, query, type Env } from './_shared.js';

export const DEFAULT_COMMISSION = 15;
const PENDING = ['new', 'confirmed', 'shipped'];
const RETURNED = ['returned', 'returned_shipment', 'returned_customer', 'canceled'];

/** Sales of one vendor's products split by parent order status. `keep` filters on order created_at. */
export async function statement(vendor: string, keep: (createdAt: string) => boolean = () => true) {
  const prods: any[] = await Product.find({ vendor }).select('id').lean();
  const ids = prods.map((p) => p.id);
  const items: any[] = ids.length ? await OrderItem.find({ product_id: { $in: ids } }).lean() : [];
  const orders: any[] = await Order.find({ id: { $in: [...new Set(items.map((i) => i.order_id))] } }).select('id status created_at').lean();
  const oBy = new Map(orders.map((o) => [o.id, o]));
  const r = { pending_sales: 0, delivered_sales: 0, returned_sales: 0, items_sold: 0, orders_count: 0, best: [] as any[] };
  const seen = new Set<number>(), by = new Map<number, { name: string; qty: number; sales: number }>();
  for (const i of items) {
    const o = oBy.get(i.order_id);
    if (!o || !keep(String(o.created_at || ''))) continue;
    const amt = (i.price || 0) * (i.qty || 0);
    seen.add(o.id);
    if (PENDING.includes(o.status)) r.pending_sales += amt;
    if (o.status === 'delivered') r.delivered_sales += amt;
    if (RETURNED.includes(o.status)) r.returned_sales += amt;
    else {
      r.items_sold += i.qty || 0;
      const b = by.get(i.product_id) || { name: i.name, qty: 0, sales: 0 };
      b.qty += i.qty || 0; b.sales += amt; by.set(i.product_id, b);
    }
  }
  r.orders_count = seen.size;
  r.best = [...by.values()].sort((a, b) => b.qty - a.qty).slice(0, 5);
  return r;
}

export async function vendorsAdminRoutes(app: FastifyInstance, env: Env) {
  app.get('/api/admin/vendors', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const vendors: any[] = await Staff.find({ role: 'vendor' }).sort({ created_at: 1 }).lean();
    const out = [];
    for (const v of vendors) {
      const pct = v.commission_pct != null ? Number(v.commission_pct) : DEFAULT_COMMISSION;
      const s = await statement(v.username);
      const agg = await VendorSettlement.aggregate([{ $match: { vendor: v.username } }, { $group: { _id: null, s: { $sum: '$amount' } } }]);
      const settled = agg[0]?.s || 0;
      const gross = s.delivered_sales;
      const commissionDue = Math.round(gross * pct) / 100;
      const pipe = await VendorSubOrder.aggregate([{ $match: { vendor: v.username } }, { $group: { _id: '$status', n: { $sum: 1 } } }]);
      const pipeline: Record<string, number> = {};
      for (const r of pipe) pipeline[r._id] = r.n;
      const settlements = (await VendorSettlement.find({ vendor: v.username }).sort({ id: -1 }).limit(20).lean()).map((x: any) => ({ id: x.id, amount: x.amount, note: x.note, by: x.by, created_at: x.created_at }));
      out.push({
        username: v.username, display_name: v.display_name, active: v.active, commission_pct: pct,
        pending_sales: s.pending_sales, delivered_sales: gross, returned_sales: s.returned_sales, items_sold: s.items_sold,
        orders_count: s.orders_count, commission_due: commissionDue, settled_total: settled,
        net_payable: Math.round((gross - commissionDue - settled) * 100) / 100, pipeline, settlements,
      });
    }
    return json(reply, { vendors: out });
  });

  app.post('/api/admin/vendors', async (req, reply) => {
    const a = await owner(req, env);
    if (!a) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const vendor = String(b.vendor || '').trim().toLowerCase().slice(0, 40);
    const amount = Number(b.amount);
    if (!vendor || !Number.isFinite(amount) || amount <= 0) return json(reply, { error: 'bad fields' }, 400);
    if (!(await Staff.exists({ username: vendor, role: 'vendor' }))) return json(reply, { error: 'unknown vendor' }, 404);
    await VendorSettlement.create({ id: await nextId('vendor_settlements'), vendor, amount: Math.round(amount * 100) / 100, note: String(b.note || '').trim().slice(0, 200) || null, by: a.user, created_at: nowUtc() });
    return json(reply, { ok: true }, 201);
  });

  app.delete('/api/admin/vendors', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const id = Number(query(req).id);
    if (!id) return json(reply, { error: 'id required' }, 400);
    await VendorSettlement.deleteOne({ id });
    return json(reply, { ok: true });
  });

  // POST /api/admin/game: owner issues one single-use 20% code (14 days) to hand to a chosen customer.
  app.post('/api/admin/game', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const b = (await body(req)) || {};
    const { Coupon } = await import('../../models.js');
    const { randomBytes } = await import('node:crypto');
    const al = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    const code = 'PK20-' + [...randomBytes(6)].map((x) => al[x % al.length]).join('');
    const expires = new Date(Date.now() + 2 * 3600 * 1000 + 14 * 86400 * 1000).toISOString().slice(0, 10);
    await Coupon.create({ id: await nextId('coupons'), code, kind: 'percent', value: 20, max_uses: 1, per_customer: 1, min_order: 0, max_discount: null, expires_at: expires, audience: 'all', note: ('منح يدوي ' + String(b.note || '').trim()).trim().slice(0, 200), active: 1, created_at: nowUtc() });
    return json(reply, { ok: true, code, expires_at: expires }, 201);
  });
}
