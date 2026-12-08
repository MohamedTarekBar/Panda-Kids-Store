// GET /api/admin/reports?from=YYYY-MM-DD&to=YYYY-MM-DD
//   Every number the reports screen shows, in one call and one D1 batch: totals, per-day series,
//   best sellers, sales by governorate, statuses, payment methods, top customers, margin.
// GET /api/admin/reports?...&format=csv&table=days|best|gov|status|payment|customers
//   The same numbers as a CSV for Excel (UTF-8 BOM so Arabic opens correctly).
// Read-only. Owner and orders staff. Results are cached per isolate for 60 s because this is the
// heaviest read the panel makes and D1's free tier counts every row it returns.
import { json, authRole, can } from '../_util.js';
import { normRange, reportQueries, shapeReport } from '../_reportsql.js';

const TTL = 60000;
const CACHE = new Map();

const cell = (v) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s; // spreadsheet formula guard
  return '"' + s.replace(/"/g, '""') + '"';
};
const csv = (name, head, rows) => new Response('﻿' + [head.map(cell).join(','), ...rows.map((r) => r.map(cell).join(','))].join('\r\n'), {
  headers: {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="panda-${name}-${new Date().toISOString().slice(0, 10)}.csv"`,
    'Cache-Control': 'no-store',
  },
});

const TABLES = {
  days: (d) => ({ name: 'sales-by-day', head: ['التاريخ', 'عدد الطلبات', 'المبيعات'], rows: d.days.map((r) => [r.d, r.orders, r.revenue]) }),
  best: (d) => ({ name: 'best-sellers', head: ['#', 'المنتج', 'القطع المبيعة', 'المبيعات'], rows: d.best.map((r, i) => [i + 1, r.name, r.qty, r.revenue]) }),
  gov: (d) => ({ name: 'sales-by-governorate', head: ['المحافظة', 'عدد الطلبات', 'المبيعات'], rows: d.gov.map((r) => [r.governorate, r.orders, r.revenue]) }),
  status: (d) => ({ name: 'orders-by-status', head: ['الحالة', 'عدد الطلبات'], rows: d.status.map((r) => [r.status, r.n]) }),
  payment: (d) => ({ name: 'orders-by-payment', head: ['طريقة الدفع', 'عدد الطلبات', 'المبيعات'], rows: d.payment.map((r) => [r.method, r.orders, r.revenue]) }),
  customers: (d) => ({ name: 'top-customers', head: ['العميل', 'الموبايل', 'عدد الطلبات', 'إجمالي الشراء'], rows: d.customers.map((r) => [r.name || '', r.phone || '', r.orders, r.spent]) }),
};

export async function onRequestGet({ request, env }) {
  const a = await authRole(request, env);
  if (!a || a.role === 'vendor' || !can(a, 'orders')) return json({ error: 'unauthorized' }, 401);
  const u = new URL(request.url);
  const range = normRange(u.searchParams.get('from'), u.searchParams.get('to'), Date.now());
  const owner = a.role === 'owner';
  try {
    const key = `${range.from}|${range.to}`;
    const hit = CACHE.get(key);
    let data = hit && Date.now() - hit.at < TTL ? hit.data : null;
    if (!data) {
      const qs = reportQueries(range);
      const res = await env.DB.batch(qs.map((q) => env.DB.prepare(q.sql).bind(...q.binds)));
      const byKey = {};
      qs.forEach((q, i) => { byKey[q.key] = res[i] || { results: [] }; });
      data = shapeReport(range, byKey);
      if (CACHE.size > 24) CACHE.clear();
      CACHE.set(key, { at: Date.now(), data });
    }
    if (u.searchParams.get('format') === 'csv') {
      const t = TABLES[String(u.searchParams.get('table') || 'days')];
      if (!t) return json({ error: 'unknown table' }, 400);
      const built = t(data);
      return csv(built.name, built.head, built.rows);
    }
    const out = { ...data, owner, generated_at: new Date().toISOString() };
    if (!owner) { out.totals = { ...out.totals, margin: null, lines_without_cost: 0 }; out.customers = []; }
    return json(out);
  } catch (e) {
    return json({ error: 'db unavailable' }, 503);
  }
}
