/**
 * The order state machine.
 *
 * One place decides which status changes are legal, who may make them and what
 * the change means for money and stock. Routes call these functions instead of
 * writing `order.status = 'x'` directly, so a transition can never skip a step
 * (an order cannot be assigned before the customer confirmed it) and every
 * change can be recorded with its actor and time.
 *
 * The legacy statuses the storefront and the admin console already use (new,
 * confirmed, shipped, delivered, canceled, returned*) are kept as a projection:
 * `legacyStatus()` maps a rich state back to the value the existing UI expects,
 * so nothing on screen breaks while the richer states come online.
 */

export const ORDER_STATES = [
  'new',
  'pending_confirmation',
  'confirmed',
  'assignment_pending',
  'assigned',
  'supplier_accepted',
  'preparing',
  'ready_for_pickup',
  'shipped',
  'out_for_delivery',
  'delivered',
  'completed',
  'customer_cancelled',
  'supplier_rejected',
  'out_of_stock',
  'delivery_failed',
  'customer_unreachable',
  'returned',
  'partially_returned',
  'refunded',
] as const;

export type OrderState = (typeof ORDER_STATES)[number];

/** Statuses the storefront and the old admin console already understand. */
export const LEGACY_ORDER_STATUSES = [
  'new', 'confirmed', 'shipped', 'delivered', 'returned_shipment', 'returned_customer', 'returned', 'canceled',
] as const;

export type LegacyOrderStatus = (typeof LEGACY_ORDER_STATUSES)[number];

const TRANSITIONS: Record<OrderState, readonly OrderState[]> = {
  new: ['pending_confirmation', 'confirmed', 'customer_cancelled', 'out_of_stock'],
  pending_confirmation: ['confirmed', 'customer_unreachable', 'customer_cancelled'],
  confirmed: ['assignment_pending', 'customer_cancelled', 'out_of_stock'],
  assignment_pending: ['assigned', 'out_of_stock', 'customer_cancelled'],
  assigned: ['supplier_accepted', 'supplier_rejected', 'customer_cancelled'],
  supplier_rejected: ['assignment_pending', 'out_of_stock', 'customer_cancelled'],
  supplier_accepted: ['preparing', 'out_of_stock'],
  preparing: ['ready_for_pickup', 'out_of_stock'],
  ready_for_pickup: ['shipped', 'out_of_stock'],
  shipped: ['out_for_delivery', 'delivery_failed', 'customer_unreachable'],
  out_for_delivery: ['delivered', 'delivery_failed', 'customer_unreachable'],
  delivery_failed: ['shipped', 'customer_unreachable', 'returned'],
  customer_unreachable: ['shipped', 'returned'],
  delivered: ['completed', 'returned', 'partially_returned'],
  returned: ['refunded', 'completed'],
  partially_returned: ['refunded', 'completed'],
  completed: [],
  refunded: [],
  customer_cancelled: [],
  out_of_stock: ['assignment_pending', 'customer_cancelled'],
};

const LEGACY_OF: Record<OrderState, LegacyOrderStatus> = {
  new: 'new',
  pending_confirmation: 'new',
  confirmed: 'confirmed',
  assignment_pending: 'confirmed',
  assigned: 'confirmed',
  supplier_accepted: 'confirmed',
  preparing: 'confirmed',
  ready_for_pickup: 'confirmed',
  shipped: 'shipped',
  out_for_delivery: 'shipped',
  delivery_failed: 'shipped',
  customer_unreachable: 'shipped',
  delivered: 'delivered',
  completed: 'delivered',
  returned: 'returned',
  partially_returned: 'returned',
  refunded: 'returned',
  customer_cancelled: 'canceled',
  supplier_rejected: 'confirmed',
  out_of_stock: 'confirmed',
};

/** The states in which the order counts as finished for reporting. */
const TERMINAL: readonly OrderState[] = ['completed', 'refunded', 'customer_cancelled'];

/** The states in which the customer has confirmed the order. */
const CONFIRMED_FOR_ASSIGNMENT: readonly OrderState[] = ['confirmed', 'assignment_pending'];

/** The rich state behind a legacy status, for orders written before the machine existed. */
const STATE_OF_LEGACY: Record<LegacyOrderStatus, OrderState> = {
  new: 'new',
  confirmed: 'confirmed',
  shipped: 'shipped',
  delivered: 'delivered',
  returned: 'returned',
  returned_shipment: 'returned',
  returned_customer: 'returned',
  canceled: 'customer_cancelled',
};

export const stateOfLegacy = (status: unknown): OrderState =>
  STATE_OF_LEGACY[String(status) as LegacyOrderStatus] ?? 'new';

export const isOrderState = (value: unknown): value is OrderState =>
  typeof value === 'string' && (ORDER_STATES as readonly string[]).includes(value);

/** The status the existing storefront and admin console expect for this state. */
export const legacyStatus = (state: OrderState): LegacyOrderStatus => LEGACY_OF[state];

/** Every state this one may move to. Empty means the order is finished. */
export const nextStates = (state: OrderState): readonly OrderState[] => TRANSITIONS[state];

export const canTransition = (from: OrderState, to: OrderState): boolean =>
  TRANSITIONS[from].includes(to);

export const isTerminal = (state: OrderState): boolean => TERMINAL.includes(state);

/** An order may only be sent to a supplier after the customer confirmed it. */
export const canAssignToSupplier = (state: OrderState): boolean =>
  CONFIRMED_FOR_ASSIGNMENT.includes(state);

/** Money is only realized once the order is delivered or completed and paid. */
export const isRevenueRealized = (state: OrderState, paymentStatus: string | null | undefined): boolean =>
  (state === 'delivered' || state === 'completed') && String(paymentStatus || '') === 'paid';

/** States a customer service agent may set by hand without a supplier action. */
export const AGENT_OVERRIDABLE: readonly OrderState[] = [
  'pending_confirmation', 'confirmed', 'assignment_pending', 'out_of_stock',
  'customer_unreachable', 'delivery_failed', 'returned', 'partially_returned', 'refunded',
  'customer_cancelled', 'completed',
];

export class OrderTransitionError extends Error {
  constructor(readonly from: OrderState, readonly to: OrderState, message: string) {
    super(message);
    this.name = 'OrderTransitionError';
  }
}

/** Throws unless `from -> to` is a legal step. Use before writing a status. */
export function assertTransition(from: OrderState, to: OrderState): void {
  if (!canTransition(from, to)) {
    throw new OrderTransitionError(from, to, `order cannot move from ${from} to ${to}`);
  }
}
