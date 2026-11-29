// Admin API: product approvals (vendor submissions), affiliates, affiliate commission ledger, payouts.
// Ported from the live store's functions/api/admin/{approvals,affiliates,aff-orders,aff-payouts}.js.
import type { FastifyInstance } from 'fastify';
import { AffClick, AffOrder, AffPayout, Affiliate, Product, ProductVariant, Setting, Staff, Order, nextId } from '../../models.js';
import { MIN_PAYOUT, affCacheReset, affEnabled, defaultRate, logActivity } from '../../lib/live.js';
import { body, json, owner, query, type Env } from './_shared.js';

const STATUSES = ['pending', 'active', 'paused', 'banned'];
const setSetting = (key: string, value: string) => Setting.updateOne({ key }, { $set: { key, value } }, { upsert: true });
const sqlNow = () => new Date().toISOString().slice(0, 19).replace('T', ' ');

export async function affiliatesAdminRoutes(app: FastifyInstance, env: Env) {
  // ---- product approval queue ----
  app.get('/api/admin/approvals', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const rows: any[] = await Product.find({ status: 'pending' }).sort({ updated_at: -1, id: -1 }).lean();
    const staff: any[] = await Staff.find({ username: { $in: rows.map((p) => p.vendor).filter(Boolean) } }).select('username display_name').lean();
    const names = new Map(staff.map((s) => [s.username, s.display_name]));
    const pending = [];
    for (const p of rows) {
      let images: unknown = [];
      try { images = typeof p.images === 'string' ? JSON.parse(p.images || '[]') : p.images || []; } catch { images = []; }
      const variants: any[] = await ProductVariant.find({ product_id: p.id }).sort({ id: 1 }).select('color size stock').lean();
      pending.push({
        id: p.id, code: p.code, name: p.name, category: p.category, subcategory: p.subcategory, price: p.price,
        image_url: p.image_url, images, vendor: p.vendor, active: p.active, updated_at: p.updated_at, created_at: p.created_at,
        vendor_name: names.get(p.vendor) || p.vendor, variants: variants.map((v) => ({ color: v.color, size: v.size, stock: v.stock })),
      });
    }
    return json(reply, { pending });
  });

  app.post('/api/admin/approvals', async (req, reply) => {
    const a = await owner(req, env);
    if (!a) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const id = Number(b.id);
    if (!id || !['approve', 'reject'].includes(b.action)) return json(reply, { error: 'bad request' }, 400);
    const p: any = await Product.findOne({ id }).lean();
    if (!p) return json(reply, { error: 'not found' }, 404);
    if (b.action === 'approve') {
      await Product.updateOne({ id }, { $set: { status: 'live', reject_reason: null, published_at: p.published_at || sqlNow() } });
    } else {
      const reason = String(b.reason || '').trim().slice(0, 300);
      if (!reason) return json(reply, { error: 'reason required' }, 400);
      await Product.updateOne({ id }, { $set: { status: 'rejected', reject_reason: reason } });
    }
    await logActivity(a.user, a.role, 'product', b.action, p.code || id, `${b.action === 'approve' ? 'Approved' : 'Rejected'} vendor product ${p.name}`);
    return json(reply, { ok: true });
  });

  // ---- affiliates ----
  app.get('/api/admin/affiliates', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const st = String(query(req).status || '');
    const rows: any[] = await Affiliate.find(STATUSES.includes(st) ? { status: st } : {}).sort({ id: -1 }).limit(200).lean();
    const ids = rows.map((r) => r.id);
    const clicks = await AffClick.aggregate([{ $match: { affiliate_id: { $in: ids } } }, { $group: { _id: '$affiliate_id', n: { $sum: 1 } } }]);
    const led = await AffOrder.aggregate([
      { $match: { affiliate_id: { $in: ids } } },
      { $group: { _id: { a: '$affiliate_id', s: '$status' }, n: { $sum: 1 }, amt: { $sum: '$amount' } } },
    ]);
    const clickBy = new Map(clicks.map((c) => [c._id, c.n]));
    const get = (a: number, s: string) => led.find((l) => l._id.a === a && l._id.s === s) || { n: 0, amt: 0 };
    const affiliates = rows.map((a) => ({
      id: a.id, name: a.name, phone: a.phone, code: a.code, wallet_type: a.wallet_type, wallet_number: a.wallet_number,
      channel: a.channel, status: a.status, rate_override: a.rate_override ?? null, created_at: a.created_at, notes: a.notes,
      clicks: clickBy.get(a.id) || 0,
      orders: ['pending', 'approved', 'paid'].reduce((n, s) => n + get(a.id, s).n, 0),
      delivered: get(a.id, 'approved').n + get(a.id, 'paid').n,
      pending: get(a.id, 'pending').amt, approved: get(a.id, 'approved').amt, paid: get(a.id, 'paid').amt,
    }));
    return json(reply, { enabled: await affEnabled(), affiliates, default_rate: await defaultRate(), min_payout: MIN_PAYOUT });
  });

  app.post('/api/admin/affiliates', async (req, reply) => {
    const a = await owner(req, env);
    if (!a) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    if (b.enabled !== undefined) {
      await setSetting('aff_enabled', b.enabled ? '1' : '0');
      affCacheReset();
      await logActivity(a.user, a.role, 'affiliate', 'update', 'module', 'Affiliate module turned ' + (b.enabled ? 'ON' : 'OFF'));
      return json(reply, { ok: true });
    }
    if (b.default_rate !== undefined) {
      const r = Number(b.default_rate);
      if (!(r >= 0 && r <= 50)) return json(reply, { error: 'bad rate' }, 400);
      await setSetting('aff_default_rate', String(r));
      await logActivity(a.user, a.role, 'affiliate', 'update', 'default rate', 'Default affiliate commission set to ' + r + '%');
      return json(reply, { ok: true });
    }
    const id = Number(b.id);
    const af: any = id ? await Affiliate.findOne({ id }).lean() : null;
    if (!af) return json(reply, { error: 'not found' }, 404);
    if (b.status !== undefined) {
      if (!STATUSES.includes(b.status)) return json(reply, { error: 'bad status' }, 400);
      await Affiliate.updateOne({ id }, { $set: { status: b.status } });
      await logActivity(a.user, a.role, 'affiliate', 'update', af.code, `Affiliate ${af.name} (${af.code}) status: ${b.status}`);
    }
    if (b.rate_override !== undefined) {
      const v = b.rate_override === null || b.rate_override === '' ? null : Number(b.rate_override);
      if (v !== null && !(v >= 0 && v <= 50)) return json(reply, { error: 'bad rate' }, 400);
      await Affiliate.updateOne({ id }, { $set: { rate_override: v } });
      await logActivity(a.user, a.role, 'affiliate', 'update', af.code, `Affiliate ${af.code} rate override: ${v === null ? 'default' : v + '%'} (applies to new orders only)`);
    }
    if (b.notes !== undefined) await Affiliate.updateOne({ id }, { $set: { notes: String(b.notes).slice(0, 300) } });
    return json(reply, { ok: true });
  });

  // Remove an affiliate that has no paid commission (used to clean test data).
  app.delete('/api/admin/affiliates', async (req, reply) => {
    const a = await owner(req, env);
    if (!a) return json(reply, { error: 'unauthorized' }, 401);
    const id = Number(query(req).id);
    if (await AffOrder.countDocuments({ affiliate_id: id, status: 'paid' })) return json(reply, { error: 'has_payouts' }, 400);
    const af: any = await Affiliate.findOne({ id }).lean();
    if (!af) return json(reply, { error: 'not found' }, 404);
    await AffOrder.deleteMany({ affiliate_id: id });
    await AffClick.deleteMany({ affiliate_id: id });
    await Affiliate.deleteOne({ id });
    await logActivity(a.user, a.role, 'affiliate', 'delete', af.code, `Affiliate ${af.name} (${af.code}) removed`);
    return json(reply, { ok: true });
  });

  // ---- commission ledger: order code and amounts only, no customer phone or address ----
  app.get('/api/admin/aff-orders', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const q = query(req);
    const st = String(q.status || ''), af = Number(q.affiliate_id) || 0;
    const f: Record<string, unknown> = {};
    if (['pending', 'approved', 'paid', 'void'].includes(st)) f.status = st;
    if (af) f.affiliate_id = af;
    const rows: any[] = await AffOrder.find(f).sort({ id: -1 }).limit(200).lean();
    const affs: any[] = await Affiliate.find({ id: { $in: rows.map((r) => r.affiliate_id) } }).select('id name code').lean();
    const orders: any[] = await Order.find({ id: { $in: rows.map((r) => r.order_id) } }).select('id code status').lean();
    const aBy = new Map(affs.map((a) => [a.id, a])), oBy = new Map(orders.map((o) => [o.id, o]));
    return json(reply, {
      rows: rows.filter((r) => aBy.has(r.affiliate_id)).map((r) => ({
        id: r.id, order_id: r.order_id, order_code: oBy.get(r.order_id)?.code ?? null, order_status: oBy.get(r.order_id)?.status ?? null,
        name: aBy.get(r.affiliate_id).name, code: aBy.get(r.affiliate_id).code, base_amount: r.base_amount, rate: r.rate,
        amount: r.amount, status: r.status, created_at: r.created_at, approved_at: r.approved_at, paid_at: r.paid_at, void_reason: r.void_reason,
      })),
    });
  });

  // ---- manual payout batches ----
  app.get('/api/admin/aff-payouts', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const grouped = await AffOrder.aggregate([
      { $match: { status: 'approved' } },
      { $group: { _id: '$affiliate_id', amount: { $sum: '$amount' }, n: { $sum: 1 } } },
      { $match: { amount: { $gte: MIN_PAYOUT } } },
      { $sort: { amount: -1 } },
    ]);
    const affs: any[] = await Affiliate.find({ id: { $in: grouped.map((g) => g._id) }, status: { $ne: 'banned' } }).lean();
    const aBy = new Map(affs.map((a) => [a.id, a]));
    const payable = grouped.filter((g) => aBy.has(g._id)).map((g) => {
      const a = aBy.get(g._id);
      return { id: a.id, name: a.name, phone: a.phone, wallet_type: a.wallet_type, wallet_number: a.wallet_number, code: a.code, amount: g.amount, n: g.n };
    });
    if (query(req).export) {
      const q = (v: unknown) => '"' + String(v ?? '').replace(/"/g, '""') + '"';
      const csv = '\ufeffwallet_type,wallet_number,amount,name,reference\n' + payable.map((r) => [r.wallet_type, r.wallet_number, r.amount, r.name, ''].map(q).join(',')).join('\n');
      reply.header('content-disposition', 'attachment; filename="aff-payouts.csv"');
      return reply.type('text/csv; charset=utf-8').send(csv);
    }
    const pastRows: any[] = await AffPayout.find({}).sort({ id: -1 }).limit(50).lean();
    const pa: any[] = await Affiliate.find({ id: { $in: pastRows.map((p) => p.affiliate_id) } }).select('id name code').lean();
    const paBy = new Map(pa.map((a) => [a.id, a]));
    const past = pastRows.map((p) => ({ id: p.id, amount: p.amount, method: p.method, reference: p.reference, paid_at: p.paid_at, name: paBy.get(p.affiliate_id)?.name, code: paBy.get(p.affiliate_id)?.code }));
    return json(reply, { payable, past, min_payout: MIN_PAYOUT });
  });

  app.post('/api/admin/aff-payouts', async (req, reply) => {
    const a = await owner(req, env);
    if (!a) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const id = Number(b.affiliate_id);
    const method = ['vodafone_cash', 'instapay', 'other'].includes(b.method) ? b.method : '';
    const ref = String(b.reference || '').trim().slice(0, 80);
    if (!id || !method || !ref) return json(reply, { error: 'reference_required' }, 400);
    const af: any = await Affiliate.findOne({ id }).lean();
    if (!af) return json(reply, { error: 'not found' }, 404);
    const agg = await AffOrder.aggregate([{ $match: { affiliate_id: id, status: 'approved' } }, { $group: { _id: null, s: { $sum: '$amount' }, n: { $sum: 1 } } }]);
    const sum = agg[0] || { s: 0, n: 0 };
    if (sum.s < MIN_PAYOUT) return json(reply, { error: 'below_minimum', min: MIN_PAYOUT, amount: sum.s }, 400);
    const pid = await nextId('aff_payouts');
    await AffPayout.create({ id: pid, affiliate_id: id, amount: sum.s, method, reference: ref, note: String(b.note || '').slice(0, 200), paid_at: sqlNow() });
    await AffOrder.updateMany({ affiliate_id: id, status: 'approved' }, { $set: { status: 'paid', paid_at: sqlNow(), payout_id: pid } });
    await logActivity(a.user, a.role, 'affiliate', 'create', af.code, `Payout ${sum.s} EGP to ${af.name} (${af.code}), ${sum.n} orders, ref ${ref}`);
    return json(reply, { ok: true, amount: sum.s });
  });
}
