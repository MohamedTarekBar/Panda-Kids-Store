// The availability check as one SQL term, shared by the order endpoint and the race test.
//
// A line fits only when
//
//   stock IS NULL                                                    (untracked: never blocks)
//   OR stock - (what every other open order reserves) >= qty          (tracked)
//
// The term is evaluated by SQLite at the moment of the INSERT, inside the same transaction, which
// is what makes two simultaneous orders for the last unit resolve to one order.
//
// RESERVE_SQL is not the same rule as HOLD_SQL in _hold.js, and the difference is the point.
// HOLD_SQL answers what a confirmed order may deduct later, so it starts from `status IN
// ('new','confirmed')` and then applies the payment window. At insert time the question is
// different: has this row already promised a unit to a customer? A row that has not deducted its
// stock and is not cancelled, returned or expired has, whatever status it was created in.
//
// The earlier version of this file asked HOLD_SQL at insert time, and that was wrong: a brand-new
// COD order is status 'new' with nothing paid, which is exactly how production creates one, and it
// held nothing. Two simultaneous COD orders both took the last unit, and the guard only started
// working once someone confirmed the first order by hand. The test file pins that case.
//
// The payment window for unpaid online orders is kept: a card order nobody paid stops reserving
// after its window, a Fawry order until its deadline. COD has no window, because the order itself
// is the promise. The two window numbers are read from _hold.js when it exports them, so they stay
// single-sourced, and fall back to the same values if that file is ever changed.
import * as hold from './_hold.js';

const CARD_HOLD_MIN = hold.CARD_HOLD_MIN ?? 30;
const FAWRY_HOLD_H = hold.FAWRY_HOLD_H ?? 25;

export const RESERVE_SQL = `COALESCE(o.stock_deducted,0)=0
  AND COALESCE(o.status,'new') NOT IN ('cancelled','canceled','returned','refunded','expired')
  AND (
    o.payment_method IS NULL OR o.payment_method='cod' OR o.payment_status='paid' OR (
      COALESCE(o.payment_status,'awaiting') NOT IN ('failed','expired') AND (
        (o.payment_status='pending_fawry' AND ((o.pay_expires_at IS NOT NULL AND julianday(o.pay_expires_at) > julianday('now')) OR (o.pay_expires_at IS NULL AND julianday(o.created_at) + ${FAWRY_HOLD_H}/24.0 > julianday('now'))))
        OR (COALESCE(o.payment_status,'awaiting')='awaiting' AND julianday(COALESCE(o.pay_expires_at, datetime(o.created_at,'+${CARD_HOLD_MIN} minutes'))) > julianday('now'))
      )
    )
  )`;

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
      WHERE oi.product_id=? AND ${d.vid == null ? 'oi.variant_id IS NULL' : 'oi.variant_id=?'} AND ${RESERVE_SQL})`;
    // stockSel appears twice, so its id is bound twice
    const binds = d.vid == null ? [stockId, stockId, d.pid] : [stockId, stockId, d.pid, d.vid];
    return { sql: `(${stockSel} IS NULL OR ${stockSel} - ${holdSel} >= ?)`, binds: [...binds, d.qty] };
  });
  return { sql: terms.length ? terms.map((t) => t.sql).join(' AND ') : '1', binds: terms.flatMap((t) => t.binds) };
}

/** Which line lost the race, for the customer-facing out_of_stock message (same shape as the read above). */
export async function stockShortfall(env, lines) {
  for (const l of lines || []) {
    const vid = l.variant_id == null ? null : Number(l.variant_id);
    const row = vid == null
      ? await env.DB.prepare('SELECT stock FROM products WHERE id=?').bind(l.product_id).first()
      : await env.DB.prepare('SELECT stock FROM product_variants WHERE id=?').bind(vid).first();
    if (!row || row.stock == null) continue;
    const held = await env.DB.prepare(`SELECT COALESCE(SUM(oi.qty),0) AS n FROM order_items oi JOIN orders o ON o.id=oi.order_id
      WHERE oi.product_id=? AND ${vid == null ? 'oi.variant_id IS NULL' : 'oi.variant_id=?'} AND ${RESERVE_SQL}`)
      .bind(...(vid == null ? [l.product_id] : [l.product_id, vid])).first();
    const left = Number(row.stock) - (Number(held && held.n) || 0);
    if (left < l.qty) return vid == null ? { product: l.name, left: Math.max(0, left) } : { product: l.name, color: l.color, size: l.size, left: Math.max(0, left) };
  }
  return { product: (lines && lines[0] && lines[0].name) || '' };
}
