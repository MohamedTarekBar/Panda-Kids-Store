// Single stock authority. Every path (admin status change, payment webhook, manual payment confirmation) calls syncStock.
// Rules (flag setting stock_v2='1'; otherwise legacy deduct-at-delivered stays in admin/orders.js):
//  - COD: deducted when the order is shipped (or delivered if it skipped shipped).
//  - Online (xpay/instapay): deducted when payment_status becomes paid.
//  - Deduct is claimed with an atomic flag (orders.stock_deducted 0->1), so repeated callbacks never double-deduct.
//  - Stock never goes below 0 (MAX guard); a shortage is flagged on the order for review, never silently ignored.
//  - Cancel / returned_shipment (and COD going back to new/confirmed) restock only what this order actually deducted.
import { tg } from './_notify.js';
let ready = false;
export async function stockV2(env) { try { const r = await env.DB.prepare("SELECT value FROM settings WHERE key='stock_v2'").first(); return !!r && String(r.value) === '1'; } catch { return false; } }
export async function ensureStockCols(env) {
  if (ready) return;
  let added = false;
  try { await env.DB.prepare('ALTER TABLE orders ADD COLUMN stock_deducted INTEGER').run(); added = true; } catch { /* exists */ }
  try { await env.DB.prepare('ALTER TABLE orders ADD COLUMN stock_lines TEXT').run(); } catch { /* exists */ }
  // legacy: orders delivered under the old rule already had their stock taken; mark them so a later revert still restocks
  if (added) { try { await env.DB.prepare("UPDATE orders SET stock_deducted=1 WHERE status='delivered'").run(); } catch { /* ignore */ } }
  ready = true;
}
const isCod = (o) => !o.payment_method || o.payment_method === 'cod';
export function wantsDeduct(o) {
  if (['canceled', 'returned', 'returned_shipment', 'returned_customer'].includes(o.status)) return false;
  return isCod(o) ? ['shipped', 'delivered'].includes(o.status) : o.payment_status === 'paid';
}
export function wantsRestock(o) {
  if (['canceled', 'returned_shipment'].includes(o.status)) return true;
  return isCod(o) && ['new', 'confirmed'].includes(o.status);
}
async function movement(env, pid, delta, reason, oid, note, by) {
  await env.DB.prepare('INSERT INTO inventory_movements (product_id, delta, reason, order_id, note, by) VALUES (?,?,?,?,?,?)').bind(pid, delta, reason, oid, note, by).run();
}
export async function deductOrder(env, oid, by) {
  await ensureStockCols(env);
  const claim = await env.DB.prepare('UPDATE orders SET stock_deducted=1 WHERE id=? AND COALESCE(stock_deducted,0)=0').bind(oid).run();
  if (!claim.meta || !claim.meta.changes) return { done: false };
  const { results: items } = await env.DB.prepare('SELECT product_id, variant_id, qty FROM order_items WHERE order_id=?').bind(oid).all();
  const lines = []; let short = false, missing = 0;
  for (const it of items || []) {
    if (it.product_id == null) continue;
    const tbl = it.variant_id != null ? 'product_variants' : 'products', id = it.variant_id != null ? it.variant_id : it.product_id;
    // Take the whole quantity only if it is really there. No clamping: a shortage is taken
    // exactly down to what is left and flagged, so the owner sees real numbers, never a
    // silent 0 that hides how much was oversold.
    const want = Number(it.qty);
    const full = await env.DB.prepare(`UPDATE ${tbl} SET stock = stock - ? WHERE id=? AND stock IS NOT NULL AND stock >= ?`).bind(want, id, want).run();
    let take = want;
    if (!full.meta || full.meta.changes !== 1) {
      const row = await env.DB.prepare(`SELECT stock FROM ${tbl} WHERE id=?`).bind(id).first();
      if (!row || row.stock == null) continue; // untracked stock
      take = Math.max(0, Number(row.stock) || 0);
      if (take > 0) await env.DB.prepare(`UPDATE ${tbl} SET stock = stock - ? WHERE id=? AND stock IS NOT NULL AND stock >= ?`).bind(take, id, take).run();
      short = true;
      missing += want - take;
    }
    lines.push({ p: it.product_id, v: it.variant_id, n: take });
    await movement(env, it.product_id, -take, 'paid_or_shipped', oid, it.variant_id != null ? 'v#' + it.variant_id : '', by);
  }
  await env.DB.prepare('UPDATE orders SET stock_lines=? WHERE id=?').bind(JSON.stringify(lines), oid).run();
  if (short) {
    const msg = 'مراجعة عاجلة: المخزون لا يكفي لهذا الطلب بعد الدفع/الشحن (ناقص ' + missing + ')';
    try { await env.DB.prepare('UPDATE orders SET flag=? WHERE id=?').bind(msg, oid).run(); await env.DB.prepare("INSERT INTO order_events (order_id, kind, value, by) VALUES (?,'stock_short',?,?)").bind(oid, msg, by).run(); await tg(env, '⚠️ ' + msg + ' (طلب #' + oid + ')'); } catch { /* ignore */ }
  }
  return { done: true, short };
}
export async function restockOrder(env, oid, by, reason) {
  await ensureStockCols(env);
  const claim = await env.DB.prepare('UPDATE orders SET stock_deducted=0 WHERE id=? AND stock_deducted=1').bind(oid).run();
  if (!claim.meta || !claim.meta.changes) return { done: false };
  const o = await env.DB.prepare('SELECT stock_lines FROM orders WHERE id=?').bind(oid).first();
  let lines = null; try { lines = o && o.stock_lines ? JSON.parse(o.stock_lines) : null; } catch { lines = null; }
  if (!lines) { const { results } = await env.DB.prepare('SELECT product_id p, variant_id v, qty n FROM order_items WHERE order_id=?').bind(oid).all(); lines = results || []; }
  for (const l of lines) {
    if (l.p == null || !(l.n > 0)) continue;
    if (l.v != null) await env.DB.prepare('UPDATE product_variants SET stock = stock + ? WHERE id=? AND stock IS NOT NULL').bind(l.n, l.v).run();
    else await env.DB.prepare('UPDATE products SET stock = stock + ? WHERE id=? AND stock IS NOT NULL').bind(l.n, l.p).run();
    await movement(env, l.p, l.n, reason || 'restock', oid, l.v != null ? 'v#' + l.v : '', by);
  }
  await env.DB.prepare('UPDATE orders SET stock_lines=NULL WHERE id=?').bind(oid).run();
  return { done: true };
}
export async function syncStock(env, oid, by) {
  if (!(await stockV2(env))) return null;
  await ensureStockCols(env);
  const o = await env.DB.prepare('SELECT status, payment_method, payment_status FROM orders WHERE id=?').bind(oid).first();
  if (!o) return null;
  if (wantsRestock(o)) return restockOrder(env, oid, by, 'restock_' + o.status);
  if (wantsDeduct(o)) return deductOrder(env, oid, by);
  return null;
}
