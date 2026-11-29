import { Order, type OrderDoc } from '../models/Order.js';
import { Product } from '../models/Product.js';
import { StockAudit } from '../models/StockAudit.js';

/**
 * Single stock authority. Every path (admin status change, payment webhook,
 * payment sync, manual confirmation, bulk actions) calls syncStock - the
 * browser is never trusted.
 *
 * Rules:
 *  - COD: deducted when the order is SHIPPED (or DELIVERED if it skipped shipped).
 *  - Online (card / Fawry / valU): deducted when payment status becomes PAID.
 *  - Deduct is claimed with an atomic flag (stockDeducted false->true), so
 *    repeated callbacks never double-deduct.
 *  - Stock never goes below 0: a shortage takes what is available and flags
 *    the order for review, never silently ignored.
 *  - Cancel / returned_shipment (and COD going back to new/confirmed) restock
 *    only what this order actually deducted (stockLines).
 */

const isCod = (o: OrderDoc) => o.payment.method === 'cod';

export function wantsDeduct(o: OrderDoc): boolean {
  if (['canceled', 'returned_shipment', 'returned_customer'].includes(o.status)) return false;
  return isCod(o) ? ['shipped', 'delivered'].includes(o.status) : o.payment.status === 'paid';
}

export function wantsRestock(o: OrderDoc): boolean {
  if (['canceled', 'returned_shipment'].includes(o.status)) return true;
  return isCod(o) && ['new', 'confirmed'].includes(o.status);
}

async function movement(
  productId: string,
  delta: number,
  trigger: string,
  orderId: OrderDoc['_id'],
  by: string,
  before: number,
  after: number,
) {
  await StockAudit.create({ product: productId, order: orderId, delta, trigger, by, before, after });
}

export async function deductOrder(orderId: string, by = 'system'): Promise<{ done: boolean; short: boolean }> {
  // Atomic claim: only the caller that flips the flag proceeds.
  const order = await Order.findOneAndUpdate(
    { _id: orderId, stockDeducted: false },
    { $set: { stockDeducted: true } },
    { new: true },
  );
  if (!order) return { done: false, short: false };

  const lines: { product: string; qty: number }[] = [];
  let short = false;
  for (const item of order.items) {
    const product = await Product.findById(item.product);
    if (!product) {
      short = true;
      continue;
    }
    // Re-check live stock at the deduction moment; take what exists, floor at 0.
    const take = Math.min(Math.max(product.stock, 0), item.qty);
    if (take > 0) {
      const updated = await Product.findOneAndUpdate(
        { _id: item.product, stock: { $gte: take } },
        { $inc: { stock: -take } },
        { new: true },
      );
      if (updated) {
        await movement(String(item.product), -take, 'paid_or_shipped', order._id, by, updated.stock + take, updated.stock);
      }
    }
    if (take < item.qty) short = true;
    lines.push({ product: String(item.product), qty: take });
  }

  const update: Record<string, unknown> = { stockLines: lines };
  if (short) {
    update.stockIssue = true;
    await Order.updateOne(
      { _id: orderId },
      {
        $set: update,
        $push: {
          timeline: {
            status: 'stock_short',
            by,
            note: 'مراجعة عاجلة: المخزون لا يكفي لهذا الطلب بعد الدفع/الشحن',
          },
        },
      },
    );
  } else {
    update.stockIssue = false;
    await Order.updateOne({ _id: orderId }, { $set: update });
  }
  return { done: true, short };
}

export async function restockOrder(orderId: string, by = 'system', trigger = 'restock'): Promise<{ done: boolean }> {
  const order = await Order.findOneAndUpdate(
    { _id: orderId, stockDeducted: true },
    { $set: { stockDeducted: false } },
    { new: true },
  );
  if (!order) return { done: false }; // nothing was deducted -> nothing to restock

  const lines =
    order.stockLines && order.stockLines.length
      ? order.stockLines
      : order.items.map((i) => ({ product: String(i.product), qty: i.qty }));

  for (const line of lines) {
    if (!(line.qty > 0)) continue;
    const updated = await Product.findByIdAndUpdate(line.product, { $inc: { stock: line.qty } }, { new: true });
    await movement(
      String(line.product),
      line.qty,
      trigger,
      order._id,
      by,
      (updated?.stock ?? line.qty) - line.qty,
      updated?.stock ?? line.qty,
    );
  }
  await Order.updateOne({ _id: orderId }, { $set: { stockLines: [], stockIssue: false } });
  return { done: true };
}

/** The one entry point: look at the order's current state and move stock if needed. */
export async function syncStock(orderId: string, by = 'system'): Promise<{ action: string; short?: boolean }> {
  const order = await Order.findById(orderId);
  if (!order) return { action: 'missing' };
  if (wantsRestock(order) && order.stockDeducted) {
    await restockOrder(orderId, by, `restock_${order.status}`);
    return { action: 'restocked' };
  }
  if (wantsDeduct(order) && !order.stockDeducted) {
    const r = await deductOrder(orderId, by);
    return { action: 'deducted', short: r.short };
  }
  return { action: 'none' };
}
