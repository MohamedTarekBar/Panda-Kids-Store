/**
 * The supplier fulfillment state machine.
 *
 * A fulfillment request is the unit of work sent to one supplier for one order
 * (or for the lines of an order that belong to that supplier when an order is
 * split). It has its own lifecycle, separate from the customer-facing order
 * state, because a supplier can accept, prepare, ship or reject while the order
 * itself is still in one state.
 *
 * Legacy vendor sub-orders already use new / accepted / ready / picked_up /
 * oos_flagged; `legacySubStatus()` keeps that portal working.
 */

export const FULFILLMENT_STATES = [
  'pending',
  'assigned',
  'accepted',
  'rejected',
  'preparing',
  'ready_for_pickup',
  'shipped',
  'delivered',
  'out_of_stock',
  'cancelled',
] as const;

export type FulfillmentState = (typeof FULFILLMENT_STATES)[number];

export const LEGACY_SUB_STATUSES = ['new', 'accepted', 'ready', 'picked_up', 'oos_flagged'] as const;
export type LegacySubStatus = (typeof LEGACY_SUB_STATUSES)[number];

const TRANSITIONS: Record<FulfillmentState, readonly FulfillmentState[]> = {
  pending: ['assigned', 'cancelled'],
  assigned: ['accepted', 'rejected', 'out_of_stock', 'cancelled'],
  accepted: ['preparing', 'out_of_stock', 'cancelled'],
  preparing: ['ready_for_pickup', 'out_of_stock'],
  ready_for_pickup: ['shipped', 'out_of_stock'],
  shipped: ['delivered', 'cancelled'],
  delivered: [],
  rejected: [],
  out_of_stock: [],
  cancelled: [],
};

const LEGACY_OF: Record<FulfillmentState, LegacySubStatus | null> = {
  pending: 'new',
  assigned: 'new',
  accepted: 'accepted',
  preparing: 'accepted',
  ready_for_pickup: 'ready',
  shipped: 'picked_up',
  delivered: 'picked_up',
  out_of_stock: 'oos_flagged',
  rejected: null,
  cancelled: null,
};

export const isFulfillmentState = (value: unknown): value is FulfillmentState =>
  typeof value === 'string' && (FULFILLMENT_STATES as readonly string[]).includes(value);

export const nextStates = (state: FulfillmentState): readonly FulfillmentState[] => TRANSITIONS[state];

export const canTransition = (from: FulfillmentState, to: FulfillmentState): boolean =>
  TRANSITIONS[from].includes(to);

export const isTerminal = (state: FulfillmentState): boolean => TRANSITIONS[state].length === 0;

/** The status the existing supplier portal expects, or null when it has no equivalent. */
export const legacySubStatus = (state: FulfillmentState): LegacySubStatus | null => LEGACY_OF[state];

/** A rejection or an out-of-stock report means the order needs another supplier. */
export const needsReassignment = (state: FulfillmentState): boolean =>
  state === 'rejected' || state === 'out_of_stock';

export class FulfillmentTransitionError extends Error {
  constructor(readonly from: FulfillmentState, readonly to: FulfillmentState, message: string) {
    super(message);
    this.name = 'FulfillmentTransitionError';
  }
}

export function assertTransition(from: FulfillmentState, to: FulfillmentState): void {
  if (!canTransition(from, to)) {
    throw new FulfillmentTransitionError(from, to, `fulfillment cannot move from ${from} to ${to}`);
  }
}
