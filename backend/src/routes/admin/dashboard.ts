// Admin API: the one-call decision dashboard, the header counters, the activity log, abandoned carts.
import type { FastifyInstance } from 'fastify';
import { ActivityLog, CartLead, Event, Order, OrderItem, Product, nextId, nowUtc } from '../../models.js';
import { area, body, clip, json, owner, query, type Env } from './_shared.js';

const DONE = ['canceled', 'returned', 'returned_shipment', 'returned_customer'];
const sqlDate = (d: Date) => d.toISOString().slice(0, 19).replace('T', ' ');
const daysAgo = (n: number) => sqlDate(new Date(Date.now() - n * 86400000));

/** Cairo midnight as a UTC timestamp string (the live dashboard uses a fixed +2h shift; this handles DST). */
function cairoTodayStart(): string {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(now).reduce((acc, p) => ({ ...acc, [p.type]: p.value }), {} as Record<string, string>);
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, parts.hour === '24' ? 0 : +parts.hour, +parts.minute, +parts.second);
  const offsetMs = asUtc - now.getTime();
  const localMidnightUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, 0, 0, 0) - offsetMs;
  return sqlDate(new Date(localMidnightUtc));
}

let HEAVY: any = null;
let HEAVY_AT = 0;
let HEAVY_P: Promise<any> | null = null;
const HEAVY_MS = 90000;

async function heavy() {
  if (HEAVY && Date.now() - HEAVY_AT < HEAVY_MS) return HEAVY;
  if (HEAVY_P) return HEAVY_P;
  HEAVY_P = (async () => {
    const today = cairoTodayStart();
    const week = daysAgo(7);
    const month = daysAgo(30);
    const notDone = { status: { $nin: DONE } };

    const [agg] = await Order.aggregate([
      { $match: { created_at: { $gte: month }, ...notDone } },
      {
        $group: {
          _id: null,
          tn: { $sum: { $cond: [{ $gte: ['$created_at', today] }, 1, 0] } },
          tr: { $sum: { $cond: [{ $gte: ['$created_at', today] }, '$total', 0] } },
          wn: { $sum: { $cond: [{ $gte: ['$created_at', week] }, 1, 0] } },
          wr: { $sum: { $cond: [{ $gte: ['$created_at', week] }, '$total', 0] } },
          mn: { $sum: 1 },
          mr: { $sum: '$total' },
        },
      },
    ]);
    const a = agg || { tn: 0, tr: 0, wn: 0, wr: 0, mn: 0, mr: 0 };

    // margin: needs the product cost, so the items join the products
    const [margin] = await OrderItem.aggregate([
      { $lookup: { from: 'orders', localField: 'order_id', foreignField: 'id', as: 'o' } },
      { $unwind: '$o' },
      { $match: { 'o.created_at': { $gte: month }, 'o.status': { $nin: DONE } } },
      { $lookup: { from: 'products', localField: 'product_id', foreignField: 'id', as: 'p' } },
      { $unwind: { path: '$p', preserveNullAndEmptyArrays: true } },
      {
        $group: {
          _id: null,
          tm: { $sum: { $cond: [{ $gte: ['$o.created_at', today] }, { $multiply: [{ $subtract: [{ $ifNull: ['$price', 0] }, { $ifNull: ['$p.cost_price', 0] }] }, '$qty'] }, 0] } },
          tx: { $sum: { $cond: [{ $and: [{ $gte: ['$o.created_at', today] }, { $eq: [{ $ifNull: ['$p.cost_price', null] }, null] }] }, 1, 0] } },
          wm: { $sum: { $cond: [{ $gte: ['$o.created_at', week] }, { $multiply: [{ $subtract: [{ $ifNull: ['$price', 0] }, { $ifNull: ['$p.cost_price', 0] }] }, '$qty'] }, 0] } },
          wx: { $sum: { $cond: [{ $and: [{ $gte: ['$o.created_at', week] }, { $eq: [{ $ifNull: ['$p.cost_price', null] }, null] }] }, 1, 0] } },
          mm: { $sum: { $multiply: [{ $subtract: [{ $ifNull: ['$price', 0] }, { $ifNull: ['$p.cost_price', 0] }] }, '$qty'] } },
          mx: { $sum: { $cond: [{ $eq: [{ $ifNull: ['$p.cost_price', null] }, null] }, 1, 0] } },
        },
      },
    ]);
    const b = margin || { tm: 0, tx: 0, wm: 0, wx: 0, mm: 0, mx: 0 };

    const top = await OrderItem.aggregate([
      { $lookup: { from: 'orders', localField: 'order_id', foreignField: 'id', as: 'o' } },
      { $unwind: '$o' },
      { $match: { 'o.created_at': { $gte: month }, 'o.status': { $nin: DONE }, name: { $not: /^(ZZTEST|تجربة)/ } } },
      { $group: { _id: { $ifNull: ['$product_id', '$name'] }, name: { $first: '$name' }, qty: { $sum: '$qty' }, revenue: { $sum: { $multiply: ['$qty', { $ifNull: ['$price', 0] }] } } } },
      { $sort: { qty: -1 } },
      { $limit: 5 },
      { $project: { _id: 0, id: '$_id', name: 1, qty: 1, revenue: 1 } },
    ]);

    const funnelRows = await Event.aggregate([
      { $match: { created_at: { $gte: month } } },
      {
        $group: {
          _id: { $ifNull: ['$session_id', { $concat: ['legacy-', { $toString: '$id' }] }] },
          r: {
            $max: {
              $switch: {
                branches: [
                  { case: { $eq: ['$type', 'page_view'] }, then: 1 },
                  { case: { $eq: ['$type', 'product_view'] }, then: 2 },
                  { case: { $eq: ['$type', 'add_to_cart'] }, then: 3 },
                  { case: { $eq: ['$type', 'initiate_checkout'] }, then: 4 },
                  { case: { $eq: ['$type', 'order_placed'] }, then: 5 },
                ],
                default: null,
              },
            },
          },
        },
      },
      { $match: { r: { $ne: null } } },
      { $group: { _id: '$r', n: { $sum: 1 } } },
    ]);
    const names = ['page_view', 'product_view', 'add_to_cart', 'initiate_checkout', 'order_placed'];
    const funnel = names.map((type, i) => ({
      type,
      n: funnelRows.filter((x) => Number(x._id) >= i + 1).reduce((t, x) => t + x.n, 0),
    }));

    const stock = await Product.find({ active: 1, stock: { $ne: null }, $expr: { $lte: ['$stock', { $ifNull: ['$low_stock_threshold', 3] }] } })
      .sort({ stock: 1, id: -1 }).limit(10).select('id code name stock low_stock_threshold').lean();

    const ordersTotal = await Order.countDocuments({});
    const revenueRows = await Order.aggregate([{ $match: { status: { $nin: DONE } } }, { $group: { _id: null, s: { $sum: '$total' } } }]);
    const totals = {
      orders_total: ordersTotal,
      revenue: revenueRows[0]?.s || 0,
      products: await Product.countDocuments({ active: 1 }),
      out_of_stock: await Product.countDocuments({ active: 1, stock: 0 }),
      views_total: await Event.countDocuments({ type: 'page_view' }),
      views_today: await Event.countDocuments({ type: 'page_view', created_at: { $gte: cairoTodayStart().slice(0, 10) } }),
    };

    HEAVY = {
      periods: {
        today: { orders: a.tn || 0, revenue: a.tr || 0, margin: b.tm || 0, lines_without_cost: b.tx || 0 },
        week: { orders: a.wn || 0, revenue: a.wr || 0, margin: b.wm || 0, lines_without_cost: b.wx || 0 },
        month: { orders: a.mn || 0, revenue: a.mr || 0, margin: b.mm || 0, lines_without_cost: b.mx || 0 },
      },
      top,
      funnel,
      stock: stock.map((p) => ({ id: p.id, code: p.code, name: p.name, stock: p.stock, thr: (p as any).low_stock_threshold ?? 3 })),
      totals,
    };
    HEAVY_AT = Date.now();
    return HEAVY;
  })();
  try {
    return await HEAVY_P;
  } finally {
    HEAVY_P = null;
  }
}

export async function dashboardRoutes(app: FastifyInstance, env: Env) {
  // GET /api/admin/dashboard
  app.get('/api/admin/dashboard', async (req, reply) => {
    const a = await area(req, env, 'orders');
    if (!a || a.role === 'vendor') return json(reply, { error: 'unauthorized' }, 401);
    const isOwner = a.role === 'owner';
    try {
      const lite = 'id code customer_name phone governorate total status created_at';
      const notDone = { status: { $nin: DONE } };
      const [newCount, confirmedCount, pendingCount, newOrders, confirmedOrders, pendingOrders, leadRows, leadTotal, H] = await Promise.all([
        Order.countDocuments({ status: 'new', shipping_pending: { $ne: 1 } }),
        Order.countDocuments({ status: 'confirmed', shipping_pending: { $ne: 1 } }),
        Order.countDocuments({ ...notDone, shipping_pending: 1 }),
        Order.find({ status: 'new', shipping_pending: { $ne: 1 } }).sort({ created_at: -1 }).limit(8).select(lite.replace(/ /g, ' ')).lean(),
        Order.find({ status: 'confirmed', shipping_pending: { $ne: 1 } }).sort({ created_at: -1 }).limit(8).select(lite.replace(/ /g, ' ')).lean(),
        Order.find({ ...notDone, shipping_pending: 1 }).sort({ created_at: -1 }).limit(8).select(lite.replace(/ /g, ' ')).lean(),
        CartLead.find({}).sort({ created_at: -1 }).limit(6).lean(),
        CartLead.countDocuments({}),
        heavy(),
      ]);
      // abandoned carts: a lead whose phone never placed an order after it
      const leads: any[] = [];
      for (const raw of leadRows) {
        const converted = await Order.countDocuments({ phone: raw.phone, created_at: { $gte: raw.created_at } });
        if (converted) continue;
        const l: any = { id: raw.id, phone: raw.phone, name: raw.name, created_at: raw.created_at };
        try {
          const it = JSON.parse(raw.items || '[]');
          l.items_count = it.length;
          l.items_total = it.reduce((t: number, i: any) => t + (Number(i.price) || 0) * (Number(i.qty) || 1), 0);
        } catch {
          l.items_count = 0;
          l.items_total = 0;
        }
        leads.push(l);
      }
      const periods = JSON.parse(JSON.stringify(H.periods));
      if (!isOwner) {
        for (const k of Object.keys(periods)) {
          periods[k].margin = null;
          periods[k].lines_without_cost = 0;
        }
      }
      const strip = (o: any) => {
        const { _id, __v, ...rest } = o;
        return rest;
      };
      return json(reply, {
        owner: isOwner,
        need_confirm: { n: newCount, orders: newOrders.map(strip) },
        to_ship: { n: confirmedCount, orders: confirmedOrders.map(strip) },
        shipping_pending: { n: pendingCount, orders: pendingOrders.map(strip) },
        periods,
        leads: { n: leadTotal, items: leads },
        stock: H.stock,
        top: H.top,
        funnel: H.funnel,
        totals: {
          orders_new: newCount,
          orders_total: H.totals.orders_total,
          revenue: H.totals.revenue,
          products: H.totals.products,
          views_today: H.totals.views_today,
          views_total: H.totals.views_total,
          leads_open: leadTotal,
          out_of_stock: H.totals.out_of_stock,
        },
      });
    } catch {
      return json(reply, { error: 'db unavailable' }, 503);
    }
  });

  // GET /api/admin/stats - header counters
  app.get('/api/admin/stats', async (req, reply) => {
    const a = await area(req, env, 'any');
    if (!a || a.role === 'vendor') return json(reply, { error: 'unauthorized' }, 401);
    try {
      const H = await heavy();
      return json(reply, {
        orders_new: await Order.countDocuments({ status: 'new' }),
        orders_total: H.totals.orders_total,
        products: H.totals.products,
        revenue: H.totals.revenue,
        views_total: H.totals.views_total,
        views_today: H.totals.views_today,
        leads_open: await CartLead.countDocuments({}),
        out_of_stock: H.totals.out_of_stock,
        funnel: H.funnel,
        top_products: H.top.map((t: any) => ({ name: t.name, qty: t.qty })),
      });
    } catch {
      return json(reply, { error: 'db unavailable' }, 503);
    }
  });

  // GET /api/admin/activity - the audit log
  app.get('/api/admin/activity', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const qp = query(req);
    const filter: Record<string, unknown> = {};
    const user = String(qp.user || '');
    const kind = String(qp.kind || '');
    const q = String(qp.q || '').trim().slice(0, 60);
    const from = String(qp.from || '').slice(0, 10);
    const to = String(qp.to || '').slice(0, 10);
    if (user) filter.actor = user;
    if (kind) filter.kind = kind;
    if (q) {
      const rx = new RegExp(q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      filter.$or = [{ summary: rx }, { target: rx }];
    }
    if (from || to) {
      const range: Record<string, string> = {};
      if (from) range.$gte = `${from} 00:00:00`;
      if (to) range.$lte = `${to} 23:59:59`;
      filter.ts = range;
    }
    const page = Math.max(1, Number(qp.page) || 1);
    const limit = 50;
    try {
      const rows: any[] = await ActivityLog.find(filter).sort({ id: -1 }).skip((page - 1) * limit).limit(limit).lean();
      const total = await ActivityLog.countDocuments(filter);
      const users = (await ActivityLog.distinct('actor')).filter(Boolean).sort();
      return json(reply, {
        rows: rows.map(({ _id, __v, ...r }) => r),
        total,
        page,
        limit,
        users,
      });
    } catch {
      return json(reply, { error: 'db unavailable' }, 503);
    }
  });

  // POST /api/admin/activity - entries written by the assistant
  app.post('/api/admin/activity', async (req, reply) => {
    if (!(await owner(req, env))) return json(reply, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const ts = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(String(b.ts || '')) ? String(b.ts) : nowUtc();
    await ActivityLog.create({
      id: await nextId('activity_log'), ts, actor: 'المساعد (Instinct)', role: 'assistant',
      kind: clip(b.kind || 'assistant', 30), action: clip(b.action || 'change', 30),
      target: clip(b.target, 80), summary: clip(b.summary, 300),
    });
    return json(reply, { ok: true });
  });

  // GET /api/admin/leads - abandoned carts
  app.get('/api/admin/leads', async (req, reply) => {
    if (!(await area(req, env, 'orders'))) return json(reply, { error: 'unauthorized' }, 401);
    const rows: any[] = await CartLead.find({}).sort({ created_at: -1 }).limit(100).lean();
    const out: any[] = [];
    for (const raw of rows) {
      const converted = await Order.countDocuments({ phone: raw.phone, created_at: { $gte: raw.created_at } });
      let items: unknown = [];
      try {
        items = JSON.parse(raw.items || '[]');
      } catch {
        items = [];
      }
      out.push({ ...raw, items, converted });
    }
    return json(reply, { leads: out.map(({ _id, __v, ...r }) => r) });
  });
}
