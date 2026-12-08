// Proof for the reports screen: the same SQL the endpoint runs, against a real SQLite database,
// with numbers worked out by hand so a wrong join or a wrong day boundary shows up.
//
//   node --test cf/reports/test/reports.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeD1 } from '../../stock-race/d1.mjs';
import { reportQueries, shapeReport, normRange, fillDays, cairoToday, addDays } from '../../deploy/reports/functions/api/_reportsql.js';

function db() {
  const env = makeD1();
  env.db.exec(`
    CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT, cost_price REAL);
    CREATE TABLE orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT, customer_name TEXT, phone TEXT, governorate TEXT,
      status TEXT, total REAL, shipping_fee REAL, discount REAL, payment_method TEXT, created_at TEXT
    );
    CREATE TABLE order_items (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER, product_id INTEGER, name TEXT, qty INTEGER, price REAL);
  `);
  env.db.prepare('INSERT INTO products (id,name,cost_price) VALUES (1,?,120),(2,?,NULL),(3,?,500)').run('قطعة أ', 'قطعة ب', 'ZZTEST تجربة');
  const ord = (code, name, phone, gov, status, total, ship, disc, pay, at) =>
    env.db.prepare('INSERT INTO orders (code,customer_name,phone,governorate,status,total,shipping_fee,discount,payment_method,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(code, name, phone, gov, status, total, ship, disc, pay, at).lastInsertRowid;
  const item = (oid, pid, name, qty, price) =>
    env.db.prepare('INSERT INTO order_items (order_id,product_id,name,qty,price) VALUES (?,?,?,?,?)').run(oid, pid, name, qty, price);

  const o1 = ord('P-1', 'منى', '01000000001', 'القاهرة', 'delivered', 500, 50, 0, 'cod', '2026-12-01 10:00:00');
  item(o1, 1, 'قطعة أ', 2, 200); item(o1, 2, 'قطعة ب', 1, 100);
  // 23:30 UTC on the 1st is 01:30 on the 2nd in Cairo: it must count as the 2nd
  const o2 = ord('P-2', 'سارة', '01000000002', 'الجيزة', 'confirmed', 300, 50, 20, 'cod', '2026-12-01 23:30:00');
  item(o2, 1, 'قطعة أ', 1, 300);
  const o3 = ord('P-3', 'هالة', '01000000003', 'القاهرة', 'canceled', 200, 50, 0, 'cod', '2026-12-02 09:00:00');
  item(o3, 2, 'قطعة ب', 1, 200);
  const o4 = ord('P-4', 'نور', '01000000004', 'القاهرة', 'delivered', 1000, 0, 0, 'xpay', '2026-12-03 09:00:00');
  item(o4, 3, 'ZZTEST تجربة', 1, 1000);
  return env;
}

async function run(env, range) {
  const qs = reportQueries(range);
  const res = await env.batch(qs.map((q) => env.prepare(q.sql).bind(...q.binds)));
  // never let an empty batch read as a passing report: shapeReport fills defaults, so a silent
  // harness would show zeroes and the assertions below would be checking nothing.
  if (!Array.isArray(res) || res.length !== qs.length) {
    throw new Error(`batch returned ${Array.isArray(res) ? res.length : typeof res} results for ${qs.length} statements`);
  }
  const byKey = {};
  qs.forEach((q, i) => {
    const r = res[i];
    if (!r || !Array.isArray(r.results)) throw new Error(`batch result ${i} (${q.key}) has no rows array`);
    byKey[q.key] = r;
  });
  return shapeReport(range, byKey);
}

const RANGE = { from: '2026-12-01', to: '2026-12-03' };

test('harness: the seeded rows really come back through batch', async () => {
  const env = db();
  const res = await env.batch([env.prepare('SELECT COUNT(*) n FROM orders')]);
  const n = Number(res[0].results[0].n);
  console.log(`  harness: batch returned ${n} seeded orders`);
  assert.ok(n >= 4, 'batch returned no rows: the harness is not talking to the database');
});

test('totals: valid orders only, money without the cancelled one', async () => {
  const d = await run(db(), RANGE);
  console.log(`  totals: ${d.totals.orders} orders, ${d.totals.revenue} revenue, aov ${d.totals.aov}, ${d.totals.items} items, ${d.totals.canceled} canceled`);
  assert.equal(d.totals.orders, 3);          // P-1, P-2, P-4 (P-3 is cancelled)
  assert.equal(d.totals.revenue, 1800);      // 500 + 300 + 1000
  assert.equal(d.totals.shipping, 100);      // 50 + 50 + 0
  assert.equal(d.totals.discount, 20);
  assert.equal(d.totals.aov, 600);
  assert.equal(d.totals.items, 5);           // 2+1 + 1 + 1
  assert.equal(d.totals.canceled, 1);
  assert.equal(d.totals.returned, 0);
});

test('days: one slot per day, the UTC evening order lands on the next Cairo day', async () => {
  const d = await run(db(), RANGE);
  console.log('  days: ' + d.days.map((x) => `${x.d}=${x.orders}/${x.revenue}`).join(' '));
  assert.deepEqual(d.days.map((x) => x.d), ['2026-12-01', '2026-12-02', '2026-12-03']);
  assert.deepEqual(d.days.map((x) => x.revenue), [500, 300, 1000]);
  assert.equal(d.days.reduce((t, x) => t + x.revenue, 0), d.totals.revenue);
});

test('best sellers: by quantity, test products excluded, revenue per line', async () => {
  const d = await run(db(), RANGE);
  console.log('  best: ' + d.best.map((b) => `${b.name} x${b.qty}`).join(', '));
  assert.equal(d.best.length, 2);
  assert.deepEqual(d.best[0], { id: 1, name: 'قطعة أ', qty: 3, revenue: 700 }); // 2×200 + 1×300
  assert.deepEqual(d.best[1], { id: 2, name: 'قطعة ب', qty: 1, revenue: 100 });
});

test('governorates: grouped and ordered by revenue', async () => {
  const d = await run(db(), RANGE);
  console.log('  gov: ' + d.gov.map((g) => `${g.governorate}=${g.revenue}`).join(' '));
  assert.deepEqual(d.gov[0], { governorate: 'القاهرة', orders: 2, revenue: 1500 });
  assert.deepEqual(d.gov[1], { governorate: 'الجيزة', orders: 1, revenue: 300 });
});

test('payment methods and statuses', async () => {
  const d = await run(db(), RANGE);
  console.log('  payment: ' + d.payment.map((p) => `${p.method}=${p.revenue}`).join(' '));
  assert.deepEqual(d.payment.map((p) => p.method).sort(), ['cod', 'xpay']);
  assert.equal(d.payment.find((p) => p.method === 'cod').revenue, 800);
  assert.equal(d.status.find((s) => s.status === 'canceled').n, 1);
});

test('margin: cost price only where it exists, missing costs are counted', async () => {
  const d = await run(db(), RANGE);
  console.log(`  margin: ${d.totals.margin}, lines without cost: ${d.totals.lines_without_cost}`);
  assert.equal(d.totals.margin, 940);        // (200-120)*2 + (300-120) + (100-0) + (1000-500)
  assert.equal(d.totals.lines_without_cost, 1);
});

test('customers: top spenders over the range', async () => {
  const d = await run(db(), RANGE);
  console.log('  customers: ' + d.customers.map((c) => `${c.name}=${c.spent}`).join(' '));
  assert.equal(d.customers[0].name, 'نور');
  assert.equal(d.customers[0].spent, 1000);
  assert.equal(d.customers.length, 3);
});

test('range handling: defaults, swapped dates, and the day fill', () => {
  const now = Date.parse('2026-12-09T12:00:00Z');
  assert.deepEqual(normRange('', '', now), { from: '2026-11-10', to: '2026-12-09' });
  assert.deepEqual(normRange('2026-12-05', '2026-12-01', now), { from: '2026-12-01', to: '2026-12-05' });
  assert.deepEqual(normRange('junk', 'junk', now), { from: '2026-11-10', to: '2026-12-09' });
  assert.equal(cairoToday(Date.parse('2026-12-09T22:30:00Z')), '2026-12-10');
  assert.equal(addDays('2026-02-28', 1), '2026-03-01');
  const filled = fillDays({ from: '2026-12-01', to: '2026-12-03' }, [{ d: '2026-12-02', orders: 1, revenue: 5 }]);
  assert.deepEqual(filled.map((x) => x.orders), [0, 1, 0]);
});
