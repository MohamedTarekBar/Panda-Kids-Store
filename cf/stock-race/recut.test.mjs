// Guards the re-cut against the production orders.js: the same 25-column INSERT ... SELECT with the
// availability check as its WHERE clause, and the unique idem_key index still doing its job.
//
//   node --test cf/stock-race/recut.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeD1 } from './d1.mjs';
import { demandOf, stockFitWhere } from '../deploy/stock-fix/functions/api/_stockfit.js';

// exactly the column list production writes, in its order
const COLS = 'code,customer_name,phone,governorate,address,notes,subtotal,shipping_fee,discount,coupon,total,lat,lng,address_type,delivery_window,customer_id,address_id,payment_method,payment_status,device_id,flag,recipient_name,alt_phone,delivery_note,idem_key';

function env() {
  const e = makeD1();
  e.db.exec(`
    CREATE TABLE orders (id INTEGER PRIMARY KEY AUTOINCREMENT, ${COLS.replace(/,/g, ' TEXT,')} TEXT,
      status TEXT DEFAULT 'new', stock_deducted INTEGER DEFAULT 0, pay_expires_at TEXT, created_at TEXT DEFAULT (datetime('now')));
    CREATE UNIQUE INDEX ux_orders_idem ON orders(idem_key) WHERE idem_key IS NOT NULL;
    CREATE TABLE order_items (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER, product_id INTEGER, code TEXT, name TEXT, size TEXT, color TEXT, variant_id INTEGER, qty INTEGER, price REAL);
    CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT, stock INTEGER);
    CREATE TABLE product_variants (id INTEGER PRIMARY KEY, product_id INTEGER, stock INTEGER);
  `);
  return e;
}

const ORDER = (code, idem) => ({ code, idem, lines: [{ product_id: 1, variant_id: null, code: 'P-1', name: 'منتج', size: null, color: null, qty: 1, price: 100 }] });

async function place(e, o) {
  const fit = stockFitWhere(demandOf(o.lines));
  const stmts = [
    e.prepare(`INSERT INTO orders (${COLS}) SELECT ${Array(25).fill('?').join(',')} WHERE ${fit.sql}`)
      .bind(o.code, 'اسم', '01000000000', 'القاهرة', 'عنوان', null, 100, 50, 0, null, 150, null, null, null, null, 1, null, 'cod', null, null, null, 'مستلم', null, null, o.idem, ...fit.binds),
  ];
  for (const l of o.lines) {
    stmts.push(e.prepare('INSERT INTO order_items (order_id,product_id,code,name,size,color,variant_id,qty,price) SELECT id,?,?,?,?,?,?,?,? FROM orders WHERE id=(SELECT MAX(id) FROM orders WHERE code=?)')
      .bind(l.product_id, l.code, l.name, l.size, l.color, l.variant_id, l.qty, l.price, o.code));
  }
  const r = await e.batch(stmts);
  return r[0] && r[0].meta && r[0].meta.changes === 1 ? { ok: true, id: r[0].meta.last_row_id } : { ok: false, error: 'out_of_stock' };
}

test('the 25-column insert runs, and its items land on the row it just wrote', async () => {
  const e = env();
  e.db.prepare('INSERT INTO products (id,name,stock) VALUES (1,?,2)').run('منتج');
  const r = await place(e, ORDER('P-1', 'idem-aaaaaaaaaaaaaaaa1'));
  assert.equal(r.ok, true);
  const items = e.db.prepare('SELECT order_id, product_id, qty FROM order_items').all();
  assert.equal(items.length, 1);
  assert.equal(Number(items[0].order_id), Number(r.id));
  const row = e.db.prepare('SELECT code, idem_key, recipient_name, subtotal, total, payment_method FROM orders').get();
  console.log(`  inserted: ${row.code} idem=${row.idem_key} total=${row.total} recipient=${row.recipient_name}`);
  assert.equal(row.idem_key, 'idem-aaaaaaaaaaaaaaaa1');
  assert.equal(row.recipient_name, 'مستلم');
});

test('the same last unit still cannot be sold twice, with the production column list', async () => {
  const e = env();
  e.db.prepare('INSERT INTO products (id,name,stock) VALUES (1,?,1)').run('منتج');
  const [a, b] = await Promise.all([place(e, ORDER('P-1', 'idem-aaaaaaaaaaaaaaaa1')), place(e, ORDER('P-2', 'idem-aaaaaaaaaaaaaaaa2'))]);
  const ok = [a, b].filter((x) => x.ok).length;
  console.log(`  race: ${ok} accepted, ${2 - ok} refused`);
  assert.equal(ok, 1);
  assert.equal(e.db.prepare('SELECT COUNT(*) AS n FROM order_items').get().n, 1);
});

test('the unique idem_key index still rejects a replay, so the endpoint fallback can fire', async () => {
  const e = env();
  e.db.prepare('INSERT INTO products (id,name,stock) VALUES (1,?,5)').run('منتج');
  assert.equal((await place(e, ORDER('P-1', 'idem-aaaaaaaaaaaaaaaa1'))).ok, true);
  let threw = null;
  try { await place(e, ORDER('P-2', 'idem-aaaaaaaaaaaaaaaa1')); } catch (err) { threw = err; }
  console.log(`  replay: ${threw ? 'rejected by the unique index, the endpoint looks up the first order' : 'accepted (wrong)'}`);
  assert.ok(threw && /UNIQUE|constraint/i.test(String(threw.message)));
  assert.equal(e.db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 1);
});
