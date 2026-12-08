// Today's live path, modelled on functions/api/orders.js + _hold.js:
//   1. read the stock and everything other open orders are holding (heldQty);
//   2. if it fits, insert the order and its items.
// The read and the write are two separate round trips, and that gap is the race:
// two requests can both read "one left" before either writes.

const pause = (ms = 5) => new Promise((r) => setTimeout(r, ms));

/** Quantity other open orders hold for this line: same rule as HOLD_SQL in _hold.js. */
async function heldQty(env, productId, variantId, excludeOrderId = -1) {
  const variantClause = variantId == null ? 'oi.variant_id IS NULL' : 'oi.variant_id=?';
  const bind = variantId == null ? [productId, excludeOrderId] : [productId, variantId, excludeOrderId];
  const r = await env.prepare(
    `SELECT COALESCE(SUM(oi.qty),0) AS n FROM order_items oi JOIN orders o ON o.id=oi.order_id
      WHERE oi.product_id=? AND ${variantClause} AND o.id!=?
        AND o.status IN ('new','confirmed') AND COALESCE(o.stock_deducted,0)=0`,
  ).bind(...bind).first();
  return Number(r?.n) || 0;
}

async function stockOf(env, productId, variantId) {
  const row = variantId == null
    ? await env.prepare('SELECT stock FROM products WHERE id=?').bind(productId).first()
    : await env.prepare('SELECT stock FROM product_variants WHERE id=?').bind(variantId).first();
  return row ? row.stock : null;
}

export async function placeOrderCurrent(env, order) {
  for (const line of order.lines) {
    const stock = await stockOf(env, line.productId, line.variantId ?? null);
    if (stock == null) continue; // untracked stock, as in the live code
    const held = await heldQty(env, line.productId, line.variantId ?? null);
    if (Number(stock) - held < Number(line.qty)) {
      return { ok: false, error: 'out_of_stock', productId: line.productId };
    }
    await pause(); // the window: another request reads the same numbers here
  }
  const ins = await env.prepare('INSERT INTO orders (code, customer_name, phone) VALUES (?,?,?)')
    .bind(order.code, order.name, order.phone).run();
  const orderId = ins.meta.last_row_id;
  for (const line of order.lines) {
    await env.prepare('INSERT INTO order_items (order_id, product_id, variant_id, name, qty, price) VALUES (?,?,?,?,?,?)')
      .bind(orderId, line.productId, line.variantId ?? null, line.name, line.qty, line.price ?? 0).run();
  }
  return { ok: true, id: orderId, code: order.code };
}
