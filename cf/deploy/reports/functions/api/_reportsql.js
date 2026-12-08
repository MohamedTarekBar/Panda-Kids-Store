// SQL for the reports screen, kept apart from the endpoint so the exact statements can be run
// against a real SQLite database in the test (cf/reports/test/reports.test.mjs).
//
// created_at is UTC; the shop's day is Cairo. dashboard.js already uses a fixed +2h shift for
// "today", so the same shift is used here and the two screens never disagree by a day.
export const TZ_SHIFT = 2;
export const DONE = "('canceled','returned','returned_shipment','returned_customer')";
export const DAY = `date(created_at,'+${TZ_SHIFT} hours')`;
const MAX_DAYS = 400;

export function addDays(date, n) {
  const d = new Date(String(date) + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function cairoToday(nowMs) {
  return new Date(Number(nowMs || Date.now()) + TZ_SHIFT * 3600000).toISOString().slice(0, 10);
}

const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !Number.isNaN(Date.parse(String(s) + 'T00:00:00Z'));

/** from/to as YYYY-MM-DD; defaults to the last 30 days up to today in Cairo; swapped if reversed. */
export function normRange(from, to, nowMs) {
  const today = cairoToday(nowMs);
  let f = isDate(from) ? String(from) : addDays(today, -29);
  let t = isDate(to) ? String(to) : today;
  if (f > t) { const x = f; f = t; t = x; }
  if (f < addDays(t, -MAX_DAYS)) f = addDays(t, -MAX_DAYS);
  return { from: f, to: t };
}

/**
 * Every number the screen shows, as one batch: totals, per-day series, best sellers, governorates,
 * statuses, payment methods, top customers, and the margin lines (cost price) for the owner.
 * Each entry is { key, sql, binds } and returns the rows unchanged.
 */
export function reportQueries(range) {
  const W = `${DAY} BETWEEN ? AND ?`;
  const b = [range.from, range.to];
  const D = DONE;
  return [
    { key: 'totals', binds: b, sql: `SELECT
        COALESCE(SUM(CASE WHEN status NOT IN ${D} THEN 1 ELSE 0 END),0) AS orders,
        COALESCE(SUM(CASE WHEN status NOT IN ${D} THEN total END),0) AS revenue,
        COALESCE(SUM(CASE WHEN status NOT IN ${D} THEN shipping_fee END),0) AS shipping,
        COALESCE(SUM(CASE WHEN status NOT IN ${D} THEN discount END),0) AS discount,
        COALESCE(SUM(CASE WHEN status='canceled' THEN 1 ELSE 0 END),0) AS canceled,
        COALESCE(SUM(CASE WHEN status LIKE 'returned%' THEN 1 ELSE 0 END),0) AS returned
      FROM orders WHERE ${W}` },
    { key: 'days', binds: b, sql: `SELECT ${DAY} AS d, COUNT(*) AS orders, COALESCE(SUM(total),0) AS revenue
      FROM orders WHERE ${W} AND status NOT IN ${D} GROUP BY d ORDER BY d` },
    { key: 'best', binds: b, sql: `SELECT oi.product_id AS id, oi.name AS name, SUM(oi.qty) AS qty,
        COALESCE(SUM(oi.qty * COALESCE(oi.price,0)),0) AS revenue
      FROM order_items oi JOIN orders o ON o.id=oi.order_id
      WHERE date(o.created_at,'+${TZ_SHIFT} hours') BETWEEN ? AND ? AND o.status NOT IN ${D}
        AND oi.name NOT LIKE 'ZZTEST%' AND oi.name NOT LIKE 'تجربة%'
      GROUP BY COALESCE(CAST(oi.product_id AS TEXT), oi.name) ORDER BY qty DESC LIMIT 20` },
    { key: 'gov', binds: b, sql: `SELECT COALESCE(NULLIF(TRIM(governorate),''),'غير محدد') AS governorate,
        COUNT(*) AS orders, COALESCE(SUM(total),0) AS revenue
      FROM orders WHERE ${W} AND status NOT IN ${D} GROUP BY governorate ORDER BY revenue DESC` },
    { key: 'status', binds: b, sql: `SELECT status, COUNT(*) AS n FROM orders WHERE ${W} GROUP BY status ORDER BY n DESC` },
    { key: 'payment', binds: b, sql: `SELECT COALESCE(NULLIF(payment_method,''),'cod') AS method, COUNT(*) AS orders,
        COALESCE(SUM(total),0) AS revenue
      FROM orders WHERE ${W} AND status NOT IN ${D} GROUP BY method ORDER BY revenue DESC` },
    { key: 'customers', binds: b, sql: `SELECT phone, MAX(customer_name) AS name, COUNT(*) AS orders,
        COALESCE(SUM(total),0) AS spent
      FROM orders WHERE ${W} AND status NOT IN ${D} GROUP BY phone ORDER BY spent DESC LIMIT 10` },
    { key: 'margin', binds: b, sql: `SELECT COALESCE(SUM(oi.qty),0) AS items,
        COALESCE(SUM((COALESCE(oi.price,0) - COALESCE(p.cost_price,0)) * oi.qty),0) AS margin,
        COALESCE(SUM(CASE WHEN p.cost_price IS NULL THEN 1 ELSE 0 END),0) AS lines_without_cost
      FROM order_items oi JOIN orders o ON o.id=oi.order_id LEFT JOIN products p ON p.id=oi.product_id
      WHERE date(o.created_at,'+${TZ_SHIFT} hours') BETWEEN ? AND ? AND o.status NOT IN ${D}` },
  ];
}

/** The average order value, rounded to piastres, or 0. */
export function aov(totals) {
  const n = Number(totals && totals.orders) || 0;
  return n ? Math.round((Number(totals.revenue) || 0) / n * 100) / 100 : 0;
}

/** Fill the days with nothing sold, so the chart has a bar slot for every day in the range. */
export function fillDays(range, rows) {
  const by = new Map((rows || []).map((r) => [r.d, r]));
  const out = [];
  for (let d = range.from; d <= range.to; d = addDays(d, 1)) {
    const r = by.get(d);
    out.push({ d, orders: r ? Number(r.orders) || 0 : 0, revenue: r ? Number(r.revenue) || 0 : 0 });
  }
  return out;
}

/**
 * Turn the batch's results into the payload the screen reads. Pure, so the test can compare
 * numbers instead of eyeballing SQL output.
 */
export function shapeReport(range, byKey) {
  const rows = (k) => (byKey[k] && byKey[k].results) || [];
  const t = rows('totals')[0] || {};
  const m = rows('margin')[0] || {};
  return {
    range: { from: range.from, to: range.to, tz: `+${TZ_SHIFT}` },
    totals: {
      orders: Number(t.orders) || 0,
      revenue: Number(t.revenue) || 0,
      shipping: Number(t.shipping) || 0,
      discount: Number(t.discount) || 0,
      aov: aov(t),
      canceled: Number(t.canceled) || 0,
      returned: Number(t.returned) || 0,
      items: Number(m.items) || 0,
      margin: Number(m.margin) || 0,
      lines_without_cost: Number(m.lines_without_cost) || 0,
    },
    days: fillDays(range, rows('days')),
    best: rows('best').map((r) => ({ id: r.id, name: r.name, qty: Number(r.qty) || 0, revenue: Number(r.revenue) || 0 })),
    gov: rows('gov').map((r) => ({ governorate: r.governorate, orders: Number(r.orders) || 0, revenue: Number(r.revenue) || 0 })),
    status: rows('status').map((r) => ({ status: r.status, n: Number(r.n) || 0 })),
    payment: rows('payment').map((r) => ({ method: r.method, orders: Number(r.orders) || 0, revenue: Number(r.revenue) || 0 })),
    customers: rows('customers').map((r) => ({ phone: r.phone, name: r.name, orders: Number(r.orders) || 0, spent: Number(r.spent) || 0 })),
  };
}
