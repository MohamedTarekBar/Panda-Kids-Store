// Proof for the overselling fix: the same two-orders-for-the-last-unit race is run
// against today's live path and against the fixed path.
//
//   node --test cf/stock-race/race.test.mjs
//
// The first case is expected to FAIL on purpose if run against today's code alone:
// it asserts the defect exists, so the fix is measured against something real.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeD1, schema, freeQty } from './d1.mjs';
import { placeOrderCurrent } from './current.mjs';
import { placeOrderFixed } from './fixed.mjs';
import { stockShortfall } from '../deploy/stock-fix/functions/api/_stockfit.js';

function seed({ stock = 1, variantStock = null } = {}) {
  const env = makeD1();
  schema(env.db);
  env.db.prepare('INSERT INTO products (id, name, price, stock) VALUES (1, ?, 100, ?)').run('منتج', stock);
  env.db.prepare('INSERT INTO product_variants (id, product_id, color, size, stock) VALUES (10, 1, ?, ?, ?)').run('أحمر', 'M', variantStock);
  return env;
}

const order = (code, lines) => ({ code, name: 'عميل', phone: '01000000000', lines });

test('today: two orders for the last unit both succeed (the defect)', async () => {
  const env = seed({ stock: 1 });
  const [a, b] = await Promise.all([
    placeOrderCurrent(env, order('P-1', [{ productId: 1, name: 'منتج', qty: 1 }])),
    placeOrderCurrent(env, order('P-2', [{ productId: 1, name: 'منتج', qty: 1 }])),
  ]);
  const ok = [a, b].filter((r) => r.ok).length;
  const held = env.db.prepare('SELECT COALESCE(SUM(qty),0) AS n FROM order_items').get().n;
  console.log(`  current: ${ok} of 2 orders accepted, ${held} unit(s) held against stock of 1`);
  assert.equal(ok, 2, 'the defect is that both are accepted');
  assert.equal(held, 2, 'two units are promised from one unit of stock');
});

test('fixed: the second order for the last unit is refused, stock stays honest', async () => {
  const env = seed({ stock: 1 });
  const [a, b] = await Promise.all([
    placeOrderFixed(env, order('P-1', [{ productId: 1, name: 'منتج', qty: 1 }])),
    placeOrderFixed(env, order('P-2', [{ productId: 1, name: 'منتج', qty: 1 }])),
  ]);
  const ok = [a, b].filter((r) => r.ok);
  const refused = [a, b].filter((r) => !r.ok);
  console.log(`  fixed: ${ok.length} accepted, ${refused.length} refused (${refused[0]?.error})`);
  assert.equal(ok.length, 1);
  assert.equal(refused.length, 1);
  assert.equal(refused[0].error, 'out_of_stock');
  assert.equal(await freeQty(env, 1, null), 0);
  assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 1);
  assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM order_items').get().n, 1);
});

test('fixed: variants are tracked separately and cannot oversell', async () => {
  const env = seed({ stock: 10, variantStock: 2 });
  const results = await Promise.all([
    placeOrderFixed(env, order('P-1', [{ productId: 1, variantId: 10, name: 'منتج', qty: 1 }])),
    placeOrderFixed(env, order('P-2', [{ productId: 1, variantId: 10, name: 'منتج', qty: 1 }])),
    placeOrderFixed(env, order('P-3', [{ productId: 1, variantId: 10, name: 'منتج', qty: 1 }])),
  ]);
  const accepted = results.filter((r) => r.ok).length;
  console.log(`  fixed, variant stock 2: ${accepted} of 3 accepted`);
  assert.equal(accepted, 2);
  assert.equal(await freeQty(env, 1, 10), 0);
});

test('fixed: a multi-line order with one missing line creates nothing at all', async () => {
  const env = seed({ stock: 5, variantStock: 0 });
  const r = await placeOrderFixed(env, order('P-1', [
    { productId: 1, name: 'منتج', qty: 1 },
    { productId: 1, variantId: 10, name: 'منتج', qty: 1 },
  ]));
  console.log(`  fixed, one line unavailable: ${r.ok ? 'accepted (wrong)' : 'refused, no partial order'}`);
  assert.equal(r.ok, false);
  assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM orders').get().n, 0);
  assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM order_items').get().n, 0);
  assert.equal(await freeQty(env, 1, null), 5);
});

test('fixed: untracked stock (NULL) never blocks an order', async () => {
  const env = seed({ stock: null, variantStock: null });
  const r = await placeOrderFixed(env, order('P-1', [{ productId: 1, name: 'منتج', qty: 3 }]));
  assert.equal(r.ok, true);
});

test('fixed: a cancelled order releases its hold', async () => {
  const env = seed({ stock: 1 });
  const first = await placeOrderFixed(env, order('P-1', [{ productId: 1, name: 'منتج', qty: 1 }]));
  assert.equal(first.ok, true);
  assert.equal(await freeQty(env, 1, null), 0);
  env.db.prepare("UPDATE orders SET status='canceled' WHERE code='P-1'").run();
  assert.equal(await freeQty(env, 1, null), 1);
  const second = await placeOrderFixed(env, order('P-2', [{ productId: 1, name: 'منتج', qty: 1 }]));
  assert.equal(second.ok, true);
});

// The strictest version of the race: both requests are in flight at the same time,
// with their transactions queued before either one commits. This is the shape D1 sees
// when two shoppers tap "order" together: two batches waiting on the same database.
test('fixed: both requests in flight at once, only one order survives', async () => {
  const env = seed({ stock: 1 });
  const realBatch = env.batch;
  const queued = [];
  env.batch = (stmts) => new Promise((resolve, reject) => queued.push({ stmts, resolve, reject }));
  const pending = [
    placeOrderFixed(env, order('P-1', [{ productId: 1, name: 'منتج', qty: 1 }])),
    placeOrderFixed(env, order('P-2', [{ productId: 1, name: 'منتج', qty: 1 }])),
  ];
  // both requests are now parked on their transaction, exactly like two live workers
  await new Promise((r) => setImmediate(r));
  assert.equal(queued.length, 2, 'both requests reached the database before either committed');
  for (const q of queued) {
    realBatch.call(env, q.stmts).then(q.resolve, q.reject);
    await new Promise((r) => setImmediate(r));
  }
  const results = await Promise.all(pending);
  const accepted = results.filter((r) => r.ok).length;
  console.log(`  fixed, 2 transactions queued together: ${accepted} accepted, ${2 - accepted} refused`);
  assert.equal(accepted, 1);
  assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM order_items').get().n, 1);
});

test('today: the same simultaneous race oversells', async () => {
  const env = seed({ stock: 1 });
  const results = await Promise.all([
    placeOrderCurrent(env, order('P-1', [{ productId: 1, name: 'منتج', qty: 1 }])),
    placeOrderCurrent(env, order('P-2', [{ productId: 1, name: 'منتج', qty: 1 }])),
  ]);
  const accepted = results.filter((r) => r.ok).length;
  const held = env.db.prepare('SELECT COALESCE(SUM(qty),0) AS n FROM order_items').get().n;
  console.log(`  current, simultaneous: ${accepted} accepted, ${held} unit(s) promised from stock of 1`);
  assert.equal(accepted, 2);
  assert.equal(held, 2);
});

// The real HOLD_SQL is in play, including the payment window: an unpaid card order holds
// stock for 30 minutes and then lets go of it.
test('fixed: an abandoned card payment stops holding stock after its window', async () => {
  const env = seed({ stock: 1 });
  env.db.prepare("INSERT INTO orders (code, customer_name, phone, status, payment_method, payment_status, created_at) VALUES ('OLD',?,?, 'new','xpay','awaiting', datetime('now','-40 minutes'))").run('c', '010');
  env.db.prepare('INSERT INTO order_items (order_id, product_id, variant_id, name, qty, price) SELECT id,1,NULL,?,1,100 FROM orders WHERE code=?').run('منتج', 'OLD');
  const r = await placeOrderFixed(env, order('P-1', [{ productId: 1, name: 'منتج', qty: 1 }]));
  console.log(`  fixed, 40-minute-old unpaid card order: new order ${r.ok ? 'accepted' : 'refused'}`);
  assert.equal(r.ok, true);
});

test('fixed: a live card payment inside its window still holds the unit', async () => {
  const env = seed({ stock: 1 });
  env.db.prepare("INSERT INTO orders (code, customer_name, phone, status, payment_method, payment_status, created_at) VALUES ('LIVE',?,?, 'new','xpay','awaiting', datetime('now','-5 minutes'))").run('c', '010');
  env.db.prepare('INSERT INTO order_items (order_id, product_id, variant_id, name, qty, price) SELECT id,1,NULL,?,1,100 FROM orders WHERE code=?').run('منتج', 'LIVE');
  const r = await placeOrderFixed(env, order('P-1', [{ productId: 1, name: 'منتج', qty: 1 }]));
  console.log(`  fixed, 5-minute-old unpaid card order: new order ${r.ok ? 'accepted (wrong)' : 'refused'}`);
  assert.equal(r.ok, false);
});

// The loser's message: it must say which product is short and how many are left, exactly like
// the pre-check does today, so the storefront shows the same friendly line.
test('fixed: the refused order gets the same out_of_stock message as today', async () => {
  const env = seed({ stock: 1 });
  await placeOrderFixed(env, order('P-1', [{ productId: 1, name: 'منتج', qty: 1 }]));
  const lines = [{ product_id: 1, variant_id: null, name: 'منتج', qty: 1 }];
  const msg = await stockShortfall(env, lines);
  console.log(`  loser message: ${JSON.stringify(msg)}`);
  assert.deepEqual(msg, { product: 'منتج', left: 0 });
});
