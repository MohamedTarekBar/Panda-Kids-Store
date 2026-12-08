// The availability check as one SQL term, shared by the order endpoint and the race test.
//
// Stock is deducted when an order ships (or when an online payment is paid), so every open
// order HOLDS its quantity: that rule is HOLD_SQL in _hold.js, including the payment window
// (card 30 min, Fawry until its deadline). A line fits only when
//
//   stock IS NULL                                                  (untracked: never blocks)
//   OR stock - (what every other open order holds) >= qty           (tracked)
//
// The term is evaluated by SQLite at the moment of the INSERT, inside the same transaction,
// which is what makes two simultaneous orders for the last unit resolve to one order.
import { HOLD_SQL, heldQty } from './_hold.js';

/** Total demand per (product, variant): two lines of the same variant have to fit together. */
export function demandOf(lines) {
  const map = new Map();
  for (const l of lines || []) {
    const pid = Number(l.product_id ?? l.productId);
    const vid = l.variant_id ?? l.variantId ?? null;
    const qty = Number(l.qty) || 0;
    if (!pid || qty <= 0) continue;
    const k = pid + ':' + (vid == null ? '' : vid);
    const d = map.get(k) || { pid, vid: vid == null ? null : Number(vid), qty: 0 };
    d.qty += qty;
    map.set(k, d);
  }
  return [...map.values()];
}

/** `WHERE` clause (and its binds) that is true only when every demand line still fits. */
export function stockFitWhere(demand) {
  const terms = (demand || []).map((d) => {
    const stockSel = d.vid == null
      ? '(SELECT stock FROM products WHERE id=?)'
      : '(SELECT stock FROM product_variants WHERE id=?)';
    const stockId = d.vid == null ? d.pid : d.vid;
    const holdSel = `(SELECT COALESCE(SUM(oi.qty),0) FROM order_items oi JOIN orders o ON o.id=oi.order_id
      WHERE oi.product_id=? AND ${d.vid == null ? 'oi.variant_id IS NULL' : 'oi.variant_id=?'} AND ${HOLD_SQL})`;
    // stockSel appears twice, so its id is bound twice
    const binds = d.vid == null ? [stockId, stockId, d.pid] : [stockId, stockId, d.pid, d.vid];
    return { sql: `(${stockSel} IS NULL OR ${stockSel} - ${holdSel} >= ?)`, binds: [...binds, d.qty] };
  });
  return { sql: terms.length ? terms.map((t) => t.sql).join(' AND ') : '1', binds: terms.flatMap((t) => t.binds) };
}

/** Which line lost the race, for the customer-facing out_of_stock message (same shape as the read above). */
export async function stockShortfall(env, lines) {
  for (const l of lines || []) {
    if (l.variant_id == null) {
      const p = await env.DB.prepare('SELECT stock FROM products WHERE id=?').bind(l.product_id).first();
      if (!p || p.stock == null) continue;
      const left = Number(p.stock) - await heldQty(env, l.product_id, null);
      if (left < l.qty) return { product: l.name, left: Math.max(0, left) };
    } else {
      const v = await env.DB.prepare('SELECT stock FROM product_variants WHERE id=?').bind(l.variant_id).first();
      if (!v || v.stock == null) continue;
      const left = Number(v.stock) - await heldQty(env, l.product_id, l.variant_id);
      if (left < l.qty) return { product: l.name, color: l.color, size: l.size, left: Math.max(0, left) };
    }
  }
  return { product: (lines && lines[0] && lines[0].name) || '' };
}
