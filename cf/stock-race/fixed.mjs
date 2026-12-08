// The fix, assembled the way the patched endpoint does it: one conditional INSERT for the
// order (the check is the WHERE clause), then the items, all inside a single D1 batch.
import { demandOf, stockFitWhere } from '../deploy/stock-fix/functions/api/_stockfit.js';

export async function placeOrderFixed(env, order) {
  const fit = stockFitWhere(demandOf(order.lines));
  const stmts = [env.prepare(
    `INSERT INTO orders (code, customer_name, phone) SELECT ?,?,? WHERE ${fit.sql}`,
  ).bind(order.code, order.name, order.phone, ...fit.binds)];
  for (const line of order.lines) {
    stmts.push(env.prepare(
      `INSERT INTO order_items (order_id, product_id, variant_id, name, qty, price)
       SELECT id,?,?,?,?,? FROM orders WHERE code=?`,
    ).bind(line.productId, line.variantId ?? null, line.name, line.qty, line.price ?? 0, order.code));
  }
  const results = await env.batch(stmts);
  const created = results[0] && results[0].meta && results[0].meta.changes === 1;
  if (!created) return { ok: false, error: 'out_of_stock' };
  return { ok: true, id: results[0].meta.last_row_id, code: order.code };
}
