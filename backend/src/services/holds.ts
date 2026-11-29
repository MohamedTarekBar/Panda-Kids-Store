import { Order, type OrderDoc } from '../models/Order.js';
import { Product } from '../models/Product.js';

/**
 * Stock holds. Stock is deducted when an order ships (COD) or is paid
 * (online), so every open order HOLDS its quantity when availability is
 * computed. An unpaid online order only holds while its payment window is
 * open; after the window it stops blocking stock even before the lazy sweep
 * marks it expired.
 */
export const CARD_HOLD_MIN = 30;
export const FAWRY_HOLD_H = 25;

export function orderHoldsStock(o: {
  status: string;
  stockDeducted: boolean;
  payment: { method: string; status: string };
  payExpiresAt?: Date | null;
  placedAt: Date;
}, now = new Date()): boolean {
  if (!['new', 'confirmed'].includes(o.status)) return false;
  if (o.stockDeducted) return false;
  const { method, status } = o.payment;
  if (method === 'cod' || status === 'paid') return true;
  if (status === 'failed' || status === 'expired') return false;
  const fallbackMs =
    status === 'pending_fawry' ? FAWRY_HOLD_H * 3600_000 : CARD_HOLD_MIN * 60_000;
  const deadline = o.payExpiresAt ?? new Date(o.placedAt.getTime() + fallbackMs);
  return deadline > now;
}

/** Quantity of one product held by open orders, optionally excluding one order. */
export async function heldQty(productId: string, excludeOrderId?: string): Promise<number> {
  const candidates = await Order.find({
    status: { $in: ['new', 'confirmed'] },
    stockDeducted: false,
    'items.product': productId,
    ...(excludeOrderId ? { _id: { $ne: excludeOrderId } } : {}),
  }).lean();
  const now = new Date();
  let held = 0;
  for (const o of candidates) {
    if (!orderHoldsStock(o as unknown as OrderDoc, now)) continue;
    for (const item of o.items) {
      if (String(item.product) === String(productId)) held += item.qty;
    }
  }
  return held;
}

/**
 * Mark unpaid online orders whose window is over as expired (releasing their
 * hold). No cron needed: callers run this lazily on order placement and admin
 * order lists.
 */
export async function sweepHolds(by = 'system'): Promise<number> {
  const candidates = await Order.find({
    status: { $in: ['new', 'confirmed'] },
    stockDeducted: false,
    'payment.method': { $in: ['card', 'fawry', 'valu'] },
    'payment.status': { $in: ['awaiting', 'pending_fawry'] },
  });
  const now = new Date();
  let swept = 0;
  for (const o of candidates) {
    if (orderHoldsStock(o, now)) continue;
    o.payment.status = 'expired';
    o.timeline.push({
      status: 'payment_expired',
      by,
      note: 'انتهت مهلة الدفع وتم تحرير المخزون المحجوز لهذا الطلب',
    });
    await o.save();
    swept += 1;
  }
  return swept;
}

/** Can this order's lines still be satisfied by what is free? Used for late payments and retries. */
export async function orderStillFits(orderId: string): Promise<boolean> {
  const order = await Order.findById(orderId).lean();
  if (!order) return false;
  for (const item of order.items) {
    const product = await Product.findById(item.product).lean();
    if (!product) return false;
    const held = await heldQty(String(item.product), orderId);
    if (product.stock - held < item.qty) return false;
  }
  return true;
}
