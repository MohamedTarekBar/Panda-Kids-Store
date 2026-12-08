// A small D1-shaped wrapper over node:sqlite, so the live stock logic can be run
// and tested here without a Cloudflare account.
//
// It mirrors the parts of the D1 API the store uses: prepare().bind().run/all/first,
// meta.changes, meta.last_row_id, and batch() as a single transaction.
import { DatabaseSync } from 'node:sqlite';

function statement(db, sql, params) {
  return {
    run() {
      // D1's batch returns { results, meta } per statement: rows for a SELECT, rows-affected for a write
      if (/^\s*(select|with)\b/i.test(sql)) {
        const rows = db.prepare(sql).all(...params);
        return { results: rows, meta: { changes: rows.length } };
      }
      const r = db.prepare(sql).run(...params);
      return { results: [], meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
    },
    all() {
      return { results: db.prepare(sql).all(...params) };
    },
    first() {
      return db.prepare(sql).get(...params) ?? null;
    },
  };
}

export function makeD1(path = ':memory:') {
  const db = new DatabaseSync(path);
  const env = {
    db,
    prepare(sql) {
      // D1 lets you prepare a statement and call it without binding anything
      const plain = statement(db, sql, []);
      return { bind: (...params) => statement(db, sql, params), run: plain.run, all: plain.all, first: plain.first };
    },
    /** D1 runs a batch as one transaction: every statement commits or none does. */
    async batch(stmts) {
      // A harness that returns nothing is worse than no test: a green run then reads as proof.
      if (!Array.isArray(stmts) || stmts.length === 0) throw new Error('d1.batch: called with no statements');
      db.exec('BEGIN IMMEDIATE');
      try {
        const out = stmts.map((s, i) => {
          const r = s.run();
          if (!r || !Array.isArray(r.results) || !r.meta) throw new Error(`d1.batch: statement ${i} returned no result object`);
          return r;
        });
        db.exec('COMMIT');
        return out;
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  };
  // the live helpers read env.DB, so the harness env answers to both names
  env.DB = env;
  return env;
}

export function schema(db) {
  db.exec(`
    CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT, price REAL, stock INTEGER);
    CREATE TABLE product_variants (id INTEGER PRIMARY KEY, product_id INTEGER, color TEXT, size TEXT, stock INTEGER);
    CREATE TABLE orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE, customer_name TEXT, phone TEXT,
      status TEXT DEFAULT 'new', stock_deducted INTEGER DEFAULT 0, created_at TEXT DEFAULT (datetime('now')),
      payment_method TEXT, payment_status TEXT, pay_expires_at TEXT
    );
    CREATE TABLE order_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER, product_id INTEGER, variant_id INTEGER,
      name TEXT, qty INTEGER, price REAL
    );
    CREATE TABLE stock_reservations (
      order_id INTEGER NOT NULL, product_id INTEGER NOT NULL, variant_id INTEGER,
      qty INTEGER NOT NULL, created_at TEXT DEFAULT (datetime('now')),
      PRIMARY KEY (order_id, product_id, variant_id)
    );
    CREATE TABLE inventory_movements (
      id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER, delta INTEGER, reason TEXT, order_id INTEGER, at TEXT DEFAULT (datetime('now'))
    );
    CREATE TABLE order_events (id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER, kind TEXT, value TEXT, by TEXT);
  `);
}

/** Free quantity for a line: stock minus what other open orders have reserved. */
export async function freeQty(env, productId, variantId) {
  const stock = variantId == null
    ? (await env.prepare('SELECT stock FROM products WHERE id=?').bind(productId).first())?.stock
    : (await env.prepare('SELECT stock FROM product_variants WHERE id=?').bind(variantId).first())?.stock;
  if (stock == null) return null; // untracked stock
  // Same hold the live HOLD_SQL computes: items on open orders that have not deducted yet.
  const held = await env.prepare(
    `SELECT COALESCE(SUM(oi.qty),0) AS n FROM order_items oi JOIN orders o ON o.id=oi.order_id
      WHERE oi.product_id=? AND ${variantId == null ? 'oi.variant_id IS NULL' : 'oi.variant_id=?'}
        AND o.status IN ('new','confirmed') AND COALESCE(o.stock_deducted,0)=0`,
  ).bind(...(variantId == null ? [productId] : [productId, variantId])).first();
  return Number(stock) - (Number(held?.n) || 0);
}
