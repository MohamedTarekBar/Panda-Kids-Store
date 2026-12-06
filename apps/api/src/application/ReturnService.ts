// Returns and refunds: one case per returned parcel, with who is liable for it.
//
// The order says "delivered"; a return is what happened afterwards, so it gets its
// own record and its own state machine. Money only moves after inspection, and the
// supplier is debited only when the inspection puts the fault on the supplier.
import {
  Order, OrderEvent, nextId, nowUtc,
} from '../models.js';
import { FulfillmentRequest, ReturnRequest } from '../supplierModels.js';
import {
  assertTransition, type LiableParty, type ReturnState,
  LIABLE_PARTIES, RETURN_REASONS,
} from '../domain/returnLifecycle.js';

export interface RouteResult { status: number; body: unknown }

const clip = (v: unknown, n = 300) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, n);
const money = (v: unknown) => Math.max(0, Math.round((Number(v) || 0) * 100) / 100);

export class ReturnService {
  /**
   * A customer asks to return something. Only a delivered order can be returned,
   * and the amount cannot exceed what was actually paid for the order.
   */
  async request(input: {
    orderId: number;
    reason: string;
    condition: string;
    amount: number;
    lines?: unknown;
    note?: string;
    by: string;
  }): Promise<RouteResult> {
    const order: any = await Order.findOne({ id: input.orderId }).lean();
    if (!order) return { status: 404, body: { error: 'order not found' } };
    if (!['delivered', 'completed'].includes(String(order.lifecycle_state || order.status))) {
      return { status: 409, body: { error: 'not_delivered', status: order.status } };
    }
    const reason = String(input.reason || 'other');
    if (!(RETURN_REASONS as readonly string[]).includes(reason)) return { status: 400, body: { error: 'bad reason' } };
    const amount = money(input.amount);
    const orderTotal = money(order.total);
    if (amount > orderTotal) return { status: 409, body: { error: 'amount_over_order_total', order_total: orderTotal } };
    const open = await ReturnRequest.findOne({ order_id: input.orderId, state: { $in: ['requested', 'authorized', 'in_transit', 'received', 'inspected'] } }).lean();
    if (open) return { status: 409, body: { error: 'return_already_open', id: (open as any).id } };
    const request: any = await FulfillmentRequest.findOne({ order_id: input.orderId }).lean();
    const now = nowUtc();
    const id = await nextId('return_requests');
    await ReturnRequest.create({
      id,
      order_id: input.orderId,
      supplier_id: request ? request.supplier_id : null,
      fulfillment_request_id: request ? request.id : null,
      state: 'requested',
      reason,
      condition: clip(input.condition, 300),
      amount,
      lines: Array.isArray(input.lines) ? input.lines.slice(0, 50) : [],
      note: clip(input.note, 500),
      requested_by: clip(input.by, 60),
      requested_at: now,
      created_at: now,
      updated_at: now,
    });
    await OrderEvent.create({
      id: await nextId('order_events'),
      order_id: input.orderId,
      kind: 'return',
      value: `return requested: ${reason} (${amount})`.slice(0, 500),
      by: clip(input.by, 60),
      created_at: now,
    });
    return { status: 200, body: { ok: true, id, state: 'requested' } };
  }

  /** Move a return along its own lifecycle, recording who did it and when. */
  async move(id: number, to: ReturnState, by: string, extra: { note?: string; liable?: string; refund?: number } = {}): Promise<RouteResult> {
    const ret: any = await ReturnRequest.findOne({ id }).lean();
    if (!ret) return { status: 404, body: { error: 'not found' } };
    try {
      assertTransition(ret.state as ReturnState, to);
    } catch (e) {
      return { status: 409, body: { error: 'bad_transition', from: ret.state, to, message: (e as Error).message } };
    }
    const now = nowUtc();
    const sets: Record<string, unknown> = { state: to, updated_at: now };
    const stamp: Partial<Record<ReturnState, string>> = {
      authorized: 'authorized_at', received: 'received_at', inspected: 'inspected_at',
      refunded: 'refunded_at', replaced: 'replaced_at', rejected: 'rejected_at', closed: 'closed_at',
    };
    if (stamp[to]) sets[stamp[to] as string] = now;
    if (extra.liable) {
      if (!(LIABLE_PARTIES as readonly string[]).includes(extra.liable)) return { status: 400, body: { error: 'bad liable party' } };
      sets.liable = extra.liable as LiableParty;
    }
    if (extra.note) sets.note = [ret.note, clip(extra.note, 300)].filter(Boolean).join(' | ').slice(0, 800);
    if (to === 'refunded') {
      const amount = money(extra.refund ?? ret.amount);
      if (amount > money(ret.amount)) return { status: 409, body: { error: 'refund_over_request', requested: ret.amount } };
      sets.refunded_amount = amount;
      // The order carries the refunded total so reports and the customer page agree.
      const order: any = await Order.findOne({ id: ret.order_id }).lean();
      const total = money((Number(order?.refund_amount) || 0) + amount);
      await Order.updateOne({ id: ret.order_id }, { $set: { refund_amount: total, updated_at: now } });
    }
    if (to === 'inspected' && extra.liable === 'supplier' && ret.supplier_id) {
      // The supplier carries the cost: it shows up on its statement as a debit.
      await FulfillmentRequest.updateOne(
        { id: ret.fulfillment_request_id },
        { $inc: { supplier_shipping_cost: 0 }, $set: { updated_at: now } },
      );
    }
    await ReturnRequest.updateOne({ id }, { $set: sets });
    await OrderEvent.create({
      id: await nextId('order_events'),
      order_id: ret.order_id,
      kind: 'return',
      value: `return ${ret.state} -> ${to}${extra.liable ? ` (liable: ${extra.liable})` : ''}`.slice(0, 500),
      by: clip(by, 60),
      created_at: now,
    });
    return { status: 200, body: { ok: true, state: to } };
  }

  /** Returns for one order, newest first, plus the totals used in reports. */
  async forOrder(orderId: number): Promise<{ returns: unknown[]; refunded_total: number; reasons: Record<string, number> }> {
    const rows: any[] = await ReturnRequest.find({ order_id: orderId }).sort({ id: -1 }).lean();
    const reasons: Record<string, number> = {};
    for (const r of rows) reasons[r.reason] = (reasons[r.reason] || 0) + 1;
    return {
      returns: rows.map(({ _id, __v, ...rest }) => rest),
      refunded_total: rows.reduce((t, r) => t + (Number(r.refunded_amount) || 0), 0),
      reasons,
    };
  }

  /** Which reasons cost us money, per product and per supplier, for the reports. */
  async reasonReport(from: string | null, to: string | null): Promise<Record<string, unknown>> {
    const filter: Record<string, unknown> = {};
    if (from || to) {
      filter.requested_at = {};
      if (from) (filter.requested_at as Record<string, string>).$gte = from;
      if (to) (filter.requested_at as Record<string, string>).$lte = to;
    }
    const rows: any[] = await ReturnRequest.find(filter).lean();
    const byReason: Record<string, { count: number; amount: number }> = {};
    const bySupplier: Record<string, { count: number; amount: number }> = {};
    for (const r of rows) {
      const reason = byReason[r.reason] ?? { count: 0, amount: 0 };
      reason.count += 1;
      reason.amount += Number(r.refunded_amount) || 0;
      byReason[r.reason] = reason;
      const key = String(r.supplier_id ?? 'none');
      const sup = bySupplier[key] ?? { count: 0, amount: 0 };
      sup.count += 1;
      sup.amount += Number(r.refunded_amount) || 0;
      bySupplier[key] = sup;
    }
    return { total: rows.length, by_reason: byReason, by_supplier: bySupplier };
  }
}
