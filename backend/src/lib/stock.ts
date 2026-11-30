import crypto from 'node:crypto';
import type { FastifyRequest } from 'fastify';
import {
  RateLog, Customer, Order, OrderItem, Coupon, CouponRedemption, SocialUser, Staff,
  CustomerAddress, Product, ProductVariant, Coupon as CouponModel, nextId, nowUtc,
  BlockedCustomer, DeliveryZone, Affiliate, AffOrder, Setting, settingGet, settingSet,
  ActivityLog, Review,
} from '../models.js';
import { tgNotify } from './notify.js';

// --- stock holds (from _hold.js). Deduct happens at ship/paid; open orders HOLD stock. ---
export const CARD_HOLD_MIN = 30;
export const FAWRY_HOLD_H = 25;
const DONE_STATUSES = ['canceled', 'returned', 'returned_shipment', 'returned_customer'];
// Mongo translation of the live HOLD_SQL
function holdFilter(now = new Date()): any {
  const cardCutoff = new Date(now.getTime() - CARD_HOLD_MIN * 60000);
  const cardCutoffStr = cardCutoff.toISOString().slice(0, 19).replace('T', ' ');
  const fawryCutoffStr = new Date(now.getTime() - FAWRY_HOLD_H * 3600000).toISOString().slice(0, 19).replace('T', ' ');
  const nowIso = now.toISOString();
  return {
    status: { $in: ['new', 'confirmed'] },
    $or: [{ stock_deducted: 0 }, { stock_deducted: null }, { stock_deducted: { $exists: false } }],
    $and: [{
      $or: [
        // COD holds only once the team confirmed it (a new COD order stays cancellable and holds nothing)
        { status: 'confirmed', $or: [{ payment_method: null }, { payment_method: 'cod' }, { payment_method: { $exists: false } }] },
        { payment_status: 'paid' },
        // fawry pending: until pay_expires_at, else 25h from creation
        { payment_status: 'pending_fawry', $or: [{ pay_expires_at: { $gt: nowIso } }, { pay_expires_at: null, created_at: { $gt: fawryCutoffStr } }] },
        // card awaiting: 30 min window (pay_expires_at overrides when set)
        { $or: [{ payment_status: 'awaiting' }, { payment_status: null }], payment_method: { $nin: [null, 'cod'] }, created_at: { $gt: cardCutoffStr } },
        { $or: [{ payment_status: 'awaiting' }, { payment_status: null }], payment_method: { $nin: [null, 'cod'] }, pay_expires_at: { $gt: nowIso } },
      ],
    }],
  };
}
export async function heldQty(productId: number, variantId: number | null, excludeOrderId?: number): Promise<number> {
  try {
    const orders = await Order.find(holdFilter()).select({ id: 1 }).lean();
    const ids = orders.map((o: any) => o.id).filter((x: number) => x !== (excludeOrderId || -1));
    const match: any = { product_id: productId, order_id: { $in: ids } };
    if (variantId == null) match.$or = [{ variant_id: null }, { variant_id: { $exists: false } }];
    else match.variant_id = variantId;
    const rows = await OrderItem.aggregate([{ $match: match }, { $group: { _id: null, n: { $sum: '$qty' } } }]);
    return rows.length ? Number(rows[0].n) || 0 : 0;
  } catch { return 0; }
}
export async function heldMap(): Promise<{ p: Record<number, number>; v: Record<number, number> }> {
  const out: { p: Record<number, number>; v: Record<number, number> } = { p: {}, v: {} };
  try {
    const orders = await Order.find(holdFilter()).select({ id: 1 }).lean();
    const ids = orders.map((o: any) => o.id);
    const rows = await OrderItem.aggregate([
      { $match: { order_id: { $in: ids } } },
      { $group: { _id: { pid: '$product_id', vid: '$variant_id' }, n: { $sum: '$qty' } } },
    ]);
    for (const r of rows) {
      if (r._id.vid == null) out.p[r._id.pid] = (out.p[r._id.pid] || 0) + Number(r.n);
      else out.v[r._id.vid] = (out.v[r._id.vid] || 0) + Number(r.n);
    }
  } catch { /* ignore */ }
  return out;
}
// mark unpaid online orders whose window is over as expired (releases their hold)
export async function sweepHolds(): Promise<void> {
  try {
    const cands: any[] = await Order.find({
      payment_method: { $nin: [null, 'cod'] }, status: { $in: ['new', 'confirmed'] },
      $or: [{ payment_status: 'awaiting' }, { payment_status: 'pending_fawry' }, { payment_status: null }],
    }).select({ id: 1, payment_status: 1, pay_expires_at: 1, created_at: 1, payment_method: 1, pay_note: 1 }).limit(50).lean();
    const now = new Date();
    for (const r of cands) {
      const exp = r.pay_expires_at ? Date.parse(r.pay_expires_at) : NaN;
      let stale = false;
      if (r.payment_status === 'pending_fawry') stale = Number.isFinite(exp) ? exp < now.getTime() : (now.getTime() - Date.parse(String(r.created_at).replace(' ', 'T') + 'Z')) > FAWRY_HOLD_H * 3600000;
      else stale = Number.isFinite(exp) ? exp < now.getTime() : (now.getTime() - Date.parse(String(r.created_at).replace(' ', 'T') + 'Z')) > CARD_HOLD_MIN * 60000;
      if (!stale) continue;
      const note = 'انتهت مهلة الدفع وتم تحرير المخزون المحجوز لهذا الطلب';
      await Order.updateOne({ id: r.id, payment_status: { $ne: 'paid' } }, { $set: { payment_status: 'expired', pay_note: (r.pay_note ? r.pay_note + ' | ' : '') + note } });
      const { OrderEvent } = await import('../models.js');
      await OrderEvent.create({ id: await nextId('order_events'), order_id: r.id, kind: 'stock_release', value: note, by: 'system', created_at: nowUtc() });
    }
  } catch { /* best effort */ }
}
export async function orderStillFits(orderId: number): Promise<boolean> {
  const rows = await OrderItem.aggregate([{ $match: { order_id: orderId } }, { $group: { _id: { pid: '$product_id', vid: '$variant_id' }, n: { $sum: '$qty' } } }]);
  for (const r of rows) {
    let stock: number | null = null;
    if (r._id.vid != null) { const v: any = await ProductVariant.findOne({ id: r._id.vid }).lean(); stock = v ? v.stock : 0; }
    else { const p: any = await Product.findOne({ id: r._id.pid }).lean(); stock = p ? p.stock : 0; }
    if (stock == null) continue;
    const held = await heldQty(r._id.pid, r._id.vid == null ? null : r._id.vid, orderId);
    if (Number(stock) - held < Number(r.n)) return false;
  }
  return true;
}

// --- single stock authority (from _stock.js). stock_v2 setting OFF => legacy deduct-at-delivered (admin handles it). ---
export async function stockV2(): Promise<boolean> {
  try { return String(await settingGet('stock_v2')) === '1'; } catch { return false; }
}
const isCod = (o: any) => !o.payment_method || o.payment_method === 'cod';
export function wantsDeduct(o: any): boolean {
  if (DONE_STATUSES.includes(o.status)) return false;
  return isCod(o) ? ['shipped', 'delivered'].includes(o.status) : o.payment_status === 'paid';
}
export function wantsRestock(o: any): boolean {
  if (['canceled', 'returned_shipment'].includes(o.status)) return true;
  return isCod(o) && ['new', 'confirmed'].includes(o.status);
}
async function movement(pid: number, delta: number, reason: string, oid: number, note: string, by: string) {
  const { InventoryMovement } = await import('../models.js');
  await InventoryMovement.create({ id: await nextId('inventory_movements'), product_id: pid, delta, reason, order_id: oid, note, by, created_at: nowUtc() });
}
export async function deductOrder(oid: number, by: string): Promise<{ done: boolean; short?: boolean }> {
  const o: any = await Order.findOne({ id: oid }).lean();
  if (!o || o.stock_deducted) return { done: false };
  const claim = await Order.updateOne({ id: oid, $or: [{ stock_deducted: 0 }, { stock_deducted: null }, { stock_deducted: { $exists: false } }] }, { $set: { stock_deducted: 1 } });
  if (!claim.modifiedCount) return { done: false };
  const items: any[] = await OrderItem.find({ order_id: oid }).lean();
  const lines: any[] = []; let short = false;
  for (const it of items) {
    if (it.product_id == null) continue;
    const row: any = it.variant_id != null
      ? await ProductVariant.findOne({ id: it.variant_id }).lean()
      : await Product.findOne({ id: it.product_id }).lean();
    if (!row || row.stock == null) continue;
    const take = Math.min(Number(row.stock), Number(it.qty));
    const upd = [{ $set: { stock: { $max: [{ $subtract: ['$stock', take] }, 0] } } }] as any;
    if (it.variant_id != null) await ProductVariant.updateOne({ id: it.variant_id, stock: { $ne: null } }, upd);
    else await Product.updateOne({ id: it.product_id, stock: { $ne: null } }, upd);
    if (take < it.qty) short = true;
    lines.push({ p: it.product_id, v: it.variant_id ?? null, n: take });
    await movement(it.product_id, -take, 'paid_or_shipped', oid, it.variant_id != null ? 'v#' + it.variant_id : '', by);
  }
  await Order.updateOne({ id: oid }, { $set: { stock_lines: JSON.stringify(lines) } });
  if (short) {
    const msg = 'مراجعة عاجلة: المخزون لا يكفي لهذا الطلب بعد الدفع/الشحن';
    const { OrderEvent } = await import('../models.js');
    await Order.updateOne({ id: oid }, { $set: { flag: msg } });
    await OrderEvent.create({ id: await nextId('order_events'), order_id: oid, kind: 'stock_short', value: msg, by, created_at: nowUtc() });
    await tgNotify('⚠️ ' + msg + ' (طلب #' + oid + ')');
  }
  return { done: true, short };
}
export async function restockOrder(oid: number, by: string, reason?: string): Promise<{ done: boolean }> {
  const claim = await Order.updateOne({ id: oid, stock_deducted: 1 }, { $set: { stock_deducted: 0 } });
  if (!claim.modifiedCount) return { done: false };
  const o: any = await Order.findOne({ id: oid }).lean();
  let lines: any[] | null = null;
  try { lines = o && o.stock_lines ? JSON.parse(o.stock_lines) : null; } catch { lines = null; }
  if (!lines) lines = (await OrderItem.find({ order_id: oid }).lean()).map((r: any) => ({ p: r.product_id, v: r.variant_id ?? null, n: r.qty }));
  for (const l of lines) {
    if (l.p == null || !(l.n > 0)) continue;
    if (l.v != null) await ProductVariant.updateOne({ id: l.v, stock: { $ne: null } }, { $inc: { stock: l.n } });
    else await Product.updateOne({ id: l.p, stock: { $ne: null } }, { $inc: { stock: l.n } });
    await movement(l.p, l.n, reason || 'restock', oid, l.v != null ? 'v#' + l.v : '', by);
  }
  await Order.updateOne({ id: oid }, { $set: { stock_lines: null } });
  return { done: true };
}
export async function syncStock(oid: number, by: string): Promise<unknown> {
  if (!(await stockV2())) return null; // legacy mode: admin deducts at delivered (see admin routes)
  const o: any = await Order.findOne({ id: oid }).lean();
  if (!o) return null;
  if (wantsRestock(o)) return restockOrder(oid, by, 'restock_' + o.status);
  if (wantsDeduct(o)) return deductOrder(oid, by);
  return null;
}

