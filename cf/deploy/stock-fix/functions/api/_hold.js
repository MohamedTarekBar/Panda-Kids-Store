// Stock holds. Stock is deducted when an order ships, so every open order (new / confirmed) HOLDS its quantity.
// An online-payment order that is not paid yet only holds while its payment window is open:
//   card / awaiting      -> 30 minutes from creation
//   Fawry pending        -> until the Fawry deadline (pay_expires_at), else 25 h
//   failed / expired     -> released immediately
// Cloudflare Pages has no cron, so releases are applied lazily (sweepHolds runs on every order and admin list) and the hold
// condition below is time-aware, so a stale unpaid order never blocks stock even before the sweep marks it expired.
export const CARD_HOLD_MIN = 30;
export const FAWRY_HOLD_H = 25;
export const HOLD_SQL = `o.status IN ('new','confirmed') AND COALESCE(o.stock_deducted,0)=0 AND (
  o.payment_method IS NULL OR o.payment_method='cod' OR o.payment_status='paid' OR (
    COALESCE(o.payment_status,'awaiting') NOT IN ('failed','expired') AND (
      (o.payment_status='pending_fawry' AND ((o.pay_expires_at IS NOT NULL AND julianday(o.pay_expires_at) > julianday('now')) OR (o.pay_expires_at IS NULL AND julianday(o.created_at) + ${FAWRY_HOLD_H}/24.0 > julianday('now'))))
      OR (COALESCE(o.payment_status,'awaiting')='awaiting' AND julianday(COALESCE(o.pay_expires_at, datetime(o.created_at,'+${CARD_HOLD_MIN} minutes'))) > julianday('now'))
    )))`;

async function cols(env) { try { const { ensurePayCols } = await import('./pay/_state.js'); await ensurePayCols(env); const { ensureStockCols } = await import('./_stock.js'); await ensureStockCols(env); } catch { /* ignore */ } }

// quantity held for one product (variantId null) or one variant; excludeOrderId lets a late payment re-check against everyone else
export async function heldQty(env, productId, variantId, excludeOrderId) {
  await cols(env);
  const q = `SELECT COALESCE(SUM(oi.qty),0) AS n FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE oi.product_id=? AND ${variantId == null ? 'oi.variant_id IS NULL' : 'oi.variant_id=?'} AND o.id!=? AND ${HOLD_SQL}`;
  const bind = variantId == null ? [productId, excludeOrderId || -1] : [productId, variantId, excludeOrderId || -1];
  try { const r = await env.DB.prepare(q).bind(...bind).first(); return Number(r && r.n) || 0; } catch { return 0; }
}
// every hold at once: { p: {productId: n}, v: {variantId: n} }
export async function heldMap(env) {
  await cols(env);
  const out = { p: {}, v: {} };
  try {
    const { results } = await env.DB.prepare(`SELECT oi.product_id AS pid, oi.variant_id AS vid, SUM(oi.qty) AS n FROM order_items oi JOIN orders o ON o.id=oi.order_id WHERE ${HOLD_SQL} GROUP BY oi.product_id, oi.variant_id`).all();
    for (const r of results || []) { if (r.vid == null) out.p[r.pid] = (out.p[r.pid] || 0) + Number(r.n); else out.v[r.vid] = (out.v[r.vid] || 0) + Number(r.n); }
  } catch { /* ignore */ }
  return out;
}
// mark unpaid online orders whose window is over as expired (releases their hold) and log it in the activity log
export async function sweepHolds(env) {
  await cols(env);
  try {
    const { results } = await env.DB.prepare(`SELECT o.id, o.payment_status AS ps FROM orders o WHERE o.payment_method IS NOT NULL AND o.payment_method!='cod' AND o.status IN ('new','confirmed') AND COALESCE(o.payment_status,'awaiting') IN ('awaiting','pending_fawry') AND NOT (${HOLD_SQL}) LIMIT 50`).all();
    for (const r of results || []) {
      const note = 'انتهت مهلة الدفع وتم تحرير المخزون المحجوز لهذا الطلب';
      await env.DB.prepare("UPDATE orders SET payment_status='expired', pay_note=COALESCE(pay_note,'') || CASE WHEN pay_note IS NULL OR pay_note='' THEN '' ELSE ' | ' END || ? WHERE id=? AND payment_status!='paid'").bind(note, r.id).run();
      await env.DB.prepare("INSERT INTO order_events (order_id, kind, value, by) VALUES (?,'stock_release',?,'system')").bind(r.id, note).run();
    }
  } catch { /* best effort */ }
}

// can this order's lines still be satisfied by what is free (everyone else's holds excluded)? Used for late payments and payment retries.
export async function orderStillFits(env, orderId) {
  const { results } = await env.DB.prepare('SELECT oi.product_id AS pid, oi.variant_id AS vid, SUM(oi.qty) AS n FROM order_items oi WHERE oi.order_id=? GROUP BY oi.product_id, oi.variant_id').bind(orderId).all();
  for (const r of results || []) {
    let stock = null;
    if (r.vid != null) { const v = await env.DB.prepare('SELECT stock FROM product_variants WHERE id=?').bind(r.vid).first(); stock = v ? v.stock : 0; }
    else { const p = await env.DB.prepare('SELECT stock FROM products WHERE id=?').bind(r.pid).first(); stock = p ? p.stock : 0; }
    if (stock == null) continue;
    const held = await heldQty(env, r.pid, r.vid == null ? null : r.vid, orderId);
    if (Number(stock) - held < Number(r.n)) return false;
  }
  return true;
}
