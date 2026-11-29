// Admin API: owner-only expense register, allocation engine, product costs, forecast, monthly close.
// Ported from live functions/api/admin/expenses.js and expenses/{allocation,costs,dashboard}.js.
import type { FastifyInstance } from 'fastify';
import { CostSnapshot, Expense, ExpenseCategory, MonthlyClose, Order, OrderEvent, OrderItem, Product, SalesForecast, nextId, nowUtc } from '../../models.js';
import { body, json, owner, query, type Env } from './_shared.js';

const FREQS = ['one_time', 'daily', 'weekly', 'monthly', 'yearly'];
const KINDS = ['fixed', 'variable'];
const METHODS = ['none', 'per_unit', 'per_order', 'revenue_percent', 'manual'];
const monthlyFactor = (f: string) => (f === 'daily' ? 30 : f === 'weekly' ? 52 / 12 : f === 'monthly' ? 1 : f === 'yearly' ? 1 / 12 : 0);
const clean = (s: unknown, n = 200) => String(s ?? '').trim().slice(0, n);
const isDate = (s: string | null) => !s || /^\d{4}-\d{2}-\d{2}$/.test(s);
const round2 = (n: number) => Math.round(n * 100) / 100;
const strip = (o: any) => { const { _id, __v, ...r } = o; return r; };
const monthOf = (req: any) => (/^\d{4}-\d{2}$/.test(String(query(req).month || '')) ? String(query(req).month) : new Date().toISOString().slice(0, 7));

export async function computeAllocation(month: string) {
  const delivered: any[] = await Order.find({ status: 'delivered' }).sort({ id: 1 }).lean();
  const ev: any[] = await OrderEvent.find({ kind: 'status', value: 'delivered', order_id: { $in: delivered.map((o) => o.id) } }).lean();
  const first = new Map<number, string>();
  for (const e of ev) { const c = String(e.created_at || ''); if (!first.has(e.order_id) || c < first.get(e.order_id)!) first.set(e.order_id, c); }
  const inMonth = delivered.filter((o) => (first.get(o.id) || '').slice(0, 7) === month);
  const items: any[] = await OrderItem.find({ order_id: { $in: inMonth.map((o) => o.id) } }).lean();
  const orders = inMonth.map((o) => {
    const l = items.filter((i) => i.order_id === o.id);
    return { id: o.id, code: o.code, customer_name: o.customer_name, units: l.reduce((s, i) => s + (i.qty || 0), 0), revenue: l.filter((i) => i.price != null).reduce((s, i) => s + (i.qty || 0) * i.price, 0) };
  });
  const D = { orders: orders.length, units: orders.reduce((s, o) => s + o.units, 0), revenue: round2(orders.reduce((s, o) => s + o.revenue, 0)) };
  const cats: any[] = await ExpenseCategory.find({}).lean();
  const cBy = new Map(cats.map((c) => [c.id, c]));
  const exps: any[] = (await Expense.find({ active: 1, frequency: { $ne: 'one_time' } }).sort({ id: 1 }).lean()).filter(
    (e) => (!e.start_date || String(e.start_date).slice(0, 7) <= month) && (!e.end_date || String(e.end_date).slice(0, 7) >= month));
  const expRows: any[] = [], perOrder: Record<number, number> = {};
  let allocatedTotal = 0, unallocatedTotal = 0;
  for (const e of exps) {
    const monthly = round2(e.amount * monthlyFactor(e.frequency));
    const c = cBy.get(e.category_id);
    const method = c?.allocation_method || 'none';
    const row: any = { id: e.id, name: e.name, category: c?.name || 'بدون فئة', method, product_id: e.product_id || null, monthly_amount: monthly, rate: null, allocated: 0, unallocated: 0 };
    const spread = (list: typeof orders, weight: (o: any) => number, denom: number) => {
      const rate = monthly / denom;
      let running = 0;
      list.forEach((o, i) => {
        let share = round2(weight(o) * rate);
        if (i === list.length - 1) share = round2(monthly - running);
        running = round2(running + share);
        perOrder[o.id] = round2((perOrder[o.id] || 0) + share);
      });
      row.allocated = running; allocatedTotal = round2(allocatedTotal + running);
      return rate;
    };
    const none = () => { row.unallocated = monthly; unallocatedTotal += monthly; };
    if (method === 'none' || D.orders === 0) none();
    else if (method === 'manual') {
      if (!e.product_id) { none(); row.needs_product = true; }
      else {
        const by = new Map<number, number>();
        for (const i of items) if (i.product_id === e.product_id) by.set(i.order_id, (by.get(i.order_id) || 0) + (i.qty || 0));
        const hit = orders.filter((o) => (by.get(o.id) || 0) > 0);
        const denomU = hit.reduce((s, o) => s + by.get(o.id)!, 0);
        if (!denomU) none();
        else { const rate = spread(hit, (o) => by.get(o.id)!, denomU); row.rate = Math.ceil(rate * 100) / 100; }
      }
    } else {
      const basis = method === 'per_unit' ? (D.units > 0 ? 'units' : null) : method === 'per_order' ? 'orders' : method === 'revenue_percent' ? (D.revenue > 0 ? 'revenue' : null) : null;
      if (!basis) none();
      else {
        const denom = basis === 'units' ? D.units : basis === 'orders' ? D.orders : D.revenue;
        const rate = spread(orders, (o) => (basis === 'units' ? o.units : basis === 'orders' ? 1 : o.revenue), denom);
        row.rate = basis === 'revenue' ? round2(rate * 100) / 100 : Math.ceil(rate * 100) / 100;
      }
    }
    expRows.push(row);
  }
  return {
    month, denominators: D, expenses: expRows,
    orders: orders.map((o) => ({ id: o.id, code: o.code, customer: o.customer_name, units: o.units, revenue: round2(o.revenue), allocated: round2(perOrder[o.id] || 0) })),
    totals: { allocated: round2(allocatedTotal), unallocated: round2(unallocatedTotal) },
  };
}

export async function expensesAdminRoutes(app: FastifyInstance, env: Env) {
  const deny = (reply: any) => json(reply, { error: 'unauthorized' }, 401);

  app.get('/api/admin/expenses', async (req, reply) => {
    if (!(await owner(req, env))) return deny(reply);
    const cats: any[] = await ExpenseCategory.find({}).sort({ id: 1 }).lean();
    const rows: any[] = await Expense.find({}).sort({ active: -1, id: -1 }).lean();
    const cBy = new Map(cats.map((c) => [c.id, c]));
    const month = new Date().toISOString().slice(0, 7);
    const expenses = rows.map((e) => {
      const monthly = e.active ? round2(e.amount * monthlyFactor(e.frequency)) : 0;
      const oneTime = e.active && e.frequency === 'one_time' && String(e.start_date || e.created_at || '').startsWith(month) ? e.amount : 0;
      const c = cBy.get(e.category_id);
      return { ...strip(e), category_name: c?.name ?? null, category_method: c?.allocation_method ?? null, monthly_amount: monthly, one_time_this_month: oneTime };
    });
    const t: any = { monthly_total: 0, monthly_fixed: 0, monthly_variable: 0, one_time_this_month: 0, by_category: {} };
    for (const e of expenses) {
      t.monthly_total += e.monthly_amount;
      if (e.kind === 'fixed') t.monthly_fixed += e.monthly_amount; else t.monthly_variable += e.monthly_amount;
      t.one_time_this_month += e.one_time_this_month;
      if (e.active) { const k = e.category_name || 'بدون فئة'; t.by_category[k] = round2((t.by_category[k] || 0) + e.monthly_amount + e.one_time_this_month); }
    }
    for (const k of Object.keys(t)) if (typeof t[k] === 'number') t[k] = round2(t[k]);
    return json(reply, { categories: cats.map(strip), expenses, totals: t, methods: METHODS });
  });

  app.post('/api/admin/expenses', async (req, reply) => {
    const a = await owner(req, env);
    if (!a) return deny(reply);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    if (b.category_op === 'add') {
      const name = clean(b.name, 80), method = METHODS.includes(b.allocation_method) ? b.allocation_method : 'none';
      if (!name) return json(reply, { error: 'missing name' }, 400);
      let c: any = await ExpenseCategory.findOneAndUpdate({ name }, { $set: { allocation_method: method, active: 1 } }, { new: true }).lean();
      if (!c) c = (await ExpenseCategory.create({ id: await nextId('expense_categories'), name, allocation_method: method, active: 1 })).toObject();
      return json(reply, { ok: true, id: c.id });
    }
    const name = clean(b.name, 120), amount = Number(b.amount);
    const frequency = FREQS.includes(b.frequency) ? b.frequency : 'monthly';
    const kind = KINDS.includes(b.kind) ? b.kind : 'fixed';
    const start = clean(b.start_date, 10) || new Date().toISOString().slice(0, 10);
    const end = clean(b.end_date, 10) || null;
    if (!name || !Number.isFinite(amount) || amount <= 0) return json(reply, { error: 'missing or invalid fields' }, 400);
    if (!isDate(start) || !isDate(end)) return json(reply, { error: 'bad date' }, 400);
    let catId: number | null = Number(b.category_id) || null;
    const catName = clean(b.category, 80);
    if (!catId && catName) {
      let c: any = await ExpenseCategory.findOne({ name: catName }).lean();
      if (!c) c = (await ExpenseCategory.create({ id: await nextId('expense_categories'), name: catName, allocation_method: 'none', active: 1 })).toObject();
      catId = c.id;
    }
    if (catId && !(await ExpenseCategory.exists({ id: catId }))) catId = null;
    let pid: number | null = Number(b.product_id) || null;
    if (pid && !(await Product.exists({ id: pid }))) pid = null;
    const id = await nextId('expenses');
    await Expense.create({ id, name, category_id: catId, amount, frequency, kind, start_date: start, end_date: end, notes: clean(b.notes, 300), product_id: pid, created_by: a.user, active: 1, created_at: nowUtc() });
    return json(reply, { ok: true, id });
  });

  app.patch('/api/admin/expenses', async (req, reply) => {
    if (!(await owner(req, env))) return deny(reply);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const id = Number(b.id);
    if (!id) return json(reply, { error: 'missing id' }, 400);
    const set: Record<string, unknown> = {};
    if (b.category_op === 'update') {
      if (b.allocation_method !== undefined) { if (!METHODS.includes(b.allocation_method)) return json(reply, { error: 'bad method' }, 400); set.allocation_method = b.allocation_method; }
      if (b.name !== undefined) { const n = clean(b.name, 80); if (!n) return json(reply, { error: 'missing name' }, 400); set.name = n; }
      if (b.active !== undefined) set.active = b.active ? 1 : 0;
      if (!Object.keys(set).length) return json(reply, { error: 'nothing to update' }, 400);
      await ExpenseCategory.updateOne({ id }, { $set: set });
      return json(reply, { ok: true });
    }
    if (b.name !== undefined) { const n = clean(b.name, 120); if (!n) return json(reply, { error: 'missing name' }, 400); set.name = n; }
    if (b.amount !== undefined) { const v = Number(b.amount); if (!Number.isFinite(v) || v <= 0) return json(reply, { error: 'bad amount' }, 400); set.amount = v; }
    if (b.frequency !== undefined) { if (!FREQS.includes(b.frequency)) return json(reply, { error: 'bad frequency' }, 400); set.frequency = b.frequency; }
    if (b.kind !== undefined) { if (!KINDS.includes(b.kind)) return json(reply, { error: 'bad kind' }, 400); set.kind = b.kind; }
    for (const k of ['start_date', 'end_date'] as const) if (b[k] !== undefined) { const d = clean(b[k], 10); if (!isDate(d)) return json(reply, { error: 'bad date' }, 400); set[k] = d || null; }
    if (b.notes !== undefined) set.notes = clean(b.notes, 300);
    if (b.active !== undefined) set.active = b.active ? 1 : 0;
    if (b.product_id !== undefined) {
      const pid = Number(b.product_id) || null;
      if (pid && !(await Product.exists({ id: pid }))) return json(reply, { error: 'unknown product' }, 400);
      set.product_id = pid;
    }
    if (b.category_id !== undefined) {
      const cid = Number(b.category_id) || null;
      if (cid && !(await ExpenseCategory.exists({ id: cid }))) return json(reply, { error: 'unknown category' }, 400);
      set.category_id = cid;
    }
    if (!Object.keys(set).length) return json(reply, { error: 'nothing to update' }, 400);
    set.updated_at = nowUtc();
    const r = await Expense.updateOne({ id }, { $set: set });
    if (!r.matchedCount) return json(reply, { error: 'not found' }, 404);
    return json(reply, { ok: true });
  });

  app.get('/api/admin/expenses/allocation', async (req, reply) => {
    if (!(await owner(req, env))) return deny(reply);
    return json(reply, await computeAllocation(monthOf(req)));
  });

  app.get('/api/admin/expenses/costs', async (req, reply) => {
    if (!(await owner(req, env))) return deny(reply);
    const month = monthOf(req);
    const alloc = await computeAllocation(month);
    const orderAlloc = new Map(alloc.orders.map((o) => [o.id, o.allocated]));
    const items: any[] = await OrderItem.find({ order_id: { $in: alloc.orders.map((o) => o.id) }, product_id: { $ne: null } }).lean();
    const per: Record<number, { units: number; revenue: number; allocated: number }> = {};
    for (const oid of orderAlloc.keys()) {
      const lines = items.filter((l) => l.order_id === oid);
      const rev = lines.reduce((s, l) => s + (l.qty || 0) * (l.price || 0), 0);
      const al = orderAlloc.get(oid) || 0;
      if (!rev || !al) continue;
      let running = 0;
      lines.forEach((l, i) => {
        let share = round2(al * ((l.qty || 0) * (l.price || 0)) / rev);
        if (i === lines.length - 1) share = round2(al - running);
        running = round2(running + share);
        const pp = (per[l.product_id] = per[l.product_id] || { units: 0, revenue: 0, allocated: 0 });
        pp.units += l.qty || 0; pp.revenue = round2(pp.revenue + (l.qty || 0) * (l.price || 0)); pp.allocated = round2(pp.allocated + share);
      });
    }
    const products: any[] = await Product.find({ active: 1 }).sort({ id: 1 }).lean();
    const DM = 50, DG = 30;
    const rows = products.map((p) => {
      const pp = per[p.id] || { units: 0, revenue: 0, allocated: 0 };
      const purchase = Number(p.cost_price) || 0, direct = Number(p.direct_cost) || 0, landed = round2(purchase + direct);
      const apu = pp.units > 0 ? round2(pp.allocated / pp.units) : 0, fully = round2(landed + apu);
      const tm = p.target_markup != null ? Number(p.target_markup) : DM, tn = p.target_margin != null ? Number(p.target_margin) : DG;
      const now = Number(p.price) || 0, profit = round2(now - fully);
      return {
        id: p.id, code: p.code, name: p.name, units_sold: pp.units, revenue: pp.revenue, allocated_total: pp.allocated,
        purchase_cost: purchase, direct_cost: direct, landed_cost: landed, allocated_per_unit: apu, fully_loaded: fully,
        price: now, profit_per_unit: profit, margin_now: now > 0 ? round2(profit / now * 100) : null, target_markup: tm, target_margin: tn,
        price_by_markup: round2(fully * (1 + tm / 100)), price_by_margin: tn < 100 ? round2(fully / (1 - tn / 100)) : null, has_cost: p.cost_price != null,
      };
    });
    const fc: any = await SalesForecast.findOne({ month }).lean();
    const actual = alloc.denominators;
    const pct = (a: number, t: number) => (t > 0 ? Math.round((a / t) * 100) : null);
    return json(reply, {
      month, products: rows, defaults: { markup: DM, margin: DG },
      forecast: { month, targets: fc ? { orders: fc.orders_target, units: fc.units_target, revenue: fc.revenue_target, notes: fc.notes || '' } : null, actual,
        achievement: fc ? { orders: pct(actual.orders, fc.orders_target), units: pct(actual.units, fc.units_target), revenue: pct(actual.revenue, fc.revenue_target) } : null },
    });
  });

  app.patch('/api/admin/expenses/costs', async (req, reply) => {
    if (!(await owner(req, env))) return deny(reply);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const id = Number(b.product_id);
    if (!id) return json(reply, { error: 'missing product_id' }, 400);
    const set: Record<string, number | null> = {};
    for (const k of ['cost_price', 'direct_cost', 'target_markup', 'target_margin']) {
      if (b[k] === undefined) continue;
      if (b[k] === null || b[k] === '') { set[k] = null; continue; }
      const v = Number(b[k]);
      if (!Number.isFinite(v) || v < 0 || (k.startsWith('target') && v > 999)) return json(reply, { error: 'bad ' + k }, 400);
      if (k === 'target_margin' && v >= 100) return json(reply, { error: 'margin must be under 100' }, 400);
      set[k] = v;
    }
    if (!Object.keys(set).length) return json(reply, { error: 'nothing to update' }, 400);
    const r = await Product.updateOne({ id }, { $set: set });
    if (!r.matchedCount) return json(reply, { error: 'not found' }, 404);
    return json(reply, { ok: true });
  });

  app.put('/api/admin/expenses/costs', async (req, reply) => {
    if (!(await owner(req, env))) return deny(reply);
    const b = await body(req);
    if (!b) return json(reply, { error: 'bad json' }, 400);
    const month = /^\d{4}-\d{2}$/.test(b.month || '') ? b.month : null;
    if (!month) return json(reply, { error: 'bad month' }, 400);
    const num = (v: unknown) => (v === null || v === undefined || v === '' ? null : Math.max(0, Number(v) || 0));
    await SalesForecast.updateOne({ month }, { $set: { month, orders_target: num(b.orders_target), units_target: num(b.units_target), revenue_target: num(b.revenue_target), notes: String(b.notes ?? '').trim().slice(0, 300), updated_at: nowUtc() } }, { upsert: true });
    return json(reply, { ok: true });
  });

  app.get('/api/admin/expenses/dashboard', async (req, reply) => {
    if (!(await owner(req, env))) return deny(reply);
    const month = monthOf(req);
    const close: any = await MonthlyClose.findOne({ month }).lean();
    let d: any;
    if (close) {
      const s: any[] = await CostSnapshot.find({ month, closed: 1 }).lean();
      const sum = (k: string) => s.reduce((t, r) => t + (r[k] || 0), 0);
      const exps: any[] = await Expense.find({ active: 1, frequency: { $ne: 'one_time' } }).lean();
      const cats = new Map((await ExpenseCategory.find({}).lean()).map((c: any) => [c.id, c.allocation_method]));
      const un = exps.filter((e) => (cats.get(e.category_id) || 'none') === 'none' && (!e.start_date || String(e.start_date).slice(0, 7) <= month) && (!e.end_date || String(e.end_date).slice(0, 7) >= month))
        .reduce((t, e) => t + e.amount * monthlyFactor(e.frequency), 0);
      d = { month, closed: true, closed_at: close.closed_at, orders: s.length, units: sum('units'), product_revenue: round2(sum('product_revenue')), shipping_collected: round2(sum('shipping_fee')),
        landed_cost: round2(sum('landed_cost')), allocated_expenses: round2(sum('allocated_expense')), unallocated_expenses: round2(un),
        gross_profit: round2(sum('product_revenue') - sum('landed_cost')), net_profit: round2(sum('product_revenue') - sum('landed_cost') - sum('allocated_expense')) };
    } else {
      const alloc = await computeAllocation(month);
      const ids = alloc.orders.map((o) => o.id);
      let landed = 0, shipping = 0;
      if (ids.length) {
        const lines: any[] = await OrderItem.find({ order_id: { $in: ids } }).lean();
        const prods = new Map((await Product.find({ id: { $in: lines.map((l) => l.product_id) } }).lean()).map((p: any) => [p.id, p]));
        for (const l of lines) { const p = prods.get(l.product_id); landed += (l.qty || 0) * ((p?.cost_price || 0) + (p?.direct_cost || 0)); }
        shipping = (await Order.find({ id: { $in: ids } }).select('shipping_fee').lean()).reduce((t: number, o: any) => t + (o.shipping_fee || 0), 0);
      }
      d = { month, closed: false, orders: alloc.denominators.orders, units: alloc.denominators.units, product_revenue: alloc.denominators.revenue, shipping_collected: round2(shipping),
        landed_cost: round2(landed), allocated_expenses: alloc.totals.allocated, unallocated_expenses: alloc.totals.unallocated,
        gross_profit: round2(alloc.denominators.revenue - landed), net_profit: round2(alloc.denominators.revenue - landed - alloc.totals.allocated) };
    }
    const recent = (await MonthlyClose.find({}).sort({ month: -1 }).limit(6).lean()).map((c: any) => ({ month: c.month, closed_at: c.closed_at }));
    return json(reply, { dashboard: d, recent_closes: recent });
  });

  app.post('/api/admin/expenses/dashboard', async (req, reply) => {
    const a = await owner(req, env);
    if (!a) return deny(reply);
    const b = await body(req);
    const month = b && /^\d{4}-\d{2}$/.test(b.month || '') ? b.month : null;
    if (!month) return json(reply, { error: 'bad month' }, 400);
    if (await MonthlyClose.exists({ month })) return json(reply, { error: 'month already closed' }, 409);
    const alloc = await computeAllocation(month);
    for (const o of alloc.orders) {
      const lines: any[] = await OrderItem.find({ order_id: o.id }).lean();
      const prods = new Map((await Product.find({ id: { $in: lines.map((l) => l.product_id) } }).lean()).map((p: any) => [p.id, p]));
      let revenue = 0, units = 0, landed = 0;
      for (const l of lines) { const p = prods.get(l.product_id); const q = l.qty || 0; units += q; revenue += q * (l.price || 0); landed += q * ((p?.cost_price || 0) + (p?.direct_cost || 0)); }
      const ord: any = await Order.findOne({ id: o.id }).select('shipping_fee').lean();
      await CostSnapshot.updateOne({ order_id: o.id }, { $set: { order_id: o.id, month, product_revenue: round2(revenue), shipping_fee: ord?.shipping_fee || 0, units, landed_cost: round2(landed), allocated_expense: o.allocated || 0, closed: 1, computed_at: nowUtc() } }, { upsert: true });
    }
    const totals = { orders: alloc.denominators.orders, units: alloc.denominators.units, revenue: alloc.denominators.revenue, allocated: alloc.totals.allocated, unallocated: alloc.totals.unallocated };
    await MonthlyClose.create({ month, closed_by: a.user, closed_at: nowUtc(), totals: JSON.stringify(totals) });
    return json(reply, { ok: true, month, locked_orders: alloc.orders.length, totals });
  });
}
