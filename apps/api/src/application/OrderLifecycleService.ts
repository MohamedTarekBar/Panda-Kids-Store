// Manual order status changes, checked by the state machine.
//
// The legacy admin PATCH still exists and keeps working, but anything new goes
// through here: a move is only allowed if the machine allows it, the rich state
// and the legacy status are written together, and the change is recorded with the
// actor and the reason. That is what makes the timeline trustworthy.
import { Order, OrderEvent, nextId, nowUtc } from '../models.js';
import {
  assertTransition, canAssignToSupplier, isOrderState, legacyStatus, stateOfLegacy,
  type OrderState,
} from '../domain/orderLifecycle.js';

export interface RouteResult { status: number; body: unknown }

const clip = (v: unknown, n = 300) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, n);

/** Who may set which state by hand. Everything else needs the supplier or the courier. */
const AGENT_STATES: readonly OrderState[] = [
  'pending_confirmation', 'confirmed', 'assignment_pending', 'out_of_stock',
  'customer_unreachable', 'delivery_failed', 'returned', 'partially_returned',
  'customer_cancelled', 'completed',
];
/** Money-moving or final states stay with the owner. */
const OWNER_STATES: readonly OrderState[] = ['refunded'];

export class OrderLifecycleService {
  /** The rich state of an order, deriving it from the legacy status when needed. */
  stateOf(order: { lifecycle_state?: string | null; status?: string | null }): OrderState {
    const rich = order.lifecycle_state;
    if (isOrderState(rich)) return rich;
    return stateOfLegacy(order.status);
  }

  async transition(
    orderId: number, to: OrderState, actor: string, opts: { reason?: string; isOwner?: boolean } = {},
  ): Promise<RouteResult> {
    if (!isOrderState(to)) return { status: 400, body: { error: 'bad state' } };
    if (OWNER_STATES.includes(to) && !opts.isOwner) return { status: 403, body: { error: 'state_needs_owner' } };
    // An agent cannot mark a parcel shipped or delivered; that comes from the
    // supplier or the courier. The owner may correct it, but the machine still rules.
    if (!opts.isOwner && !AGENT_STATES.includes(to)) {
      return { status: 403, body: { error: 'state_follows_the_supplier' } };
    }
    const order: any = await Order.findOne({ id: orderId }).lean();
    if (!order) return { status: 404, body: { error: 'not found' } };
    const from = this.stateOf(order);
    if (to === 'assigned' && !canAssignToSupplier(from)) {
      return { status: 409, body: { error: 'not_assignable', from } };
    }
    try {
      assertTransition(from, to);
    } catch (e) {
      return { status: 409, body: { error: 'bad_transition', from, to, message: (e as Error).message } };
    }
    const now = nowUtc();
    const legacy = legacyStatus(to);
    await Order.updateOne({ id: orderId }, { $set: { status: legacy, lifecycle_state: to, updated_at: now } });
    await OrderEvent.create({
      id: await nextId('order_events'),
      order_id: orderId,
      kind: 'status',
      value: `${from} -> ${to}${opts.reason ? `: ${clip(opts.reason, 200)}` : ''}`.slice(0, 500),
      by: clip(actor, 60),
      created_at: now,
    });
    return { status: 200, body: { ok: true, from, to, status: legacy } };
  }

  /** The order timeline, newest first, exactly as it was written. */
  async timeline(orderId: number): Promise<unknown[]> {
    const rows: any[] = await OrderEvent.find({ order_id: orderId }).sort({ id: -1 }).limit(200).lean();
    return rows.map(({ _id, __v, ...rest }) => rest);
  }
}
