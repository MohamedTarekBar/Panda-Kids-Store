/**
 * Return lifecycle.
 *
 * A return is its own case with its own paper trail: the customer asks, the store
 * authorises, the parcel comes back, someone inspects it, and only then is money
 * refunded or a replacement sent. Keeping it separate from the order means the
 * order's own status stays truthful (it was delivered; the return is a later
 * event), and it gives the supplier a clear place to be held liable.
 */

export const RETURN_STATES = [
  'requested',
  'authorized',
  'rejected',
  'in_transit',
  'received',
  'inspected',
  'refunded',
  'replaced',
  'closed',
] as const;

export type ReturnState = (typeof RETURN_STATES)[number];

/** Who carries the cost of this return. */
export const LIABLE_PARTIES = ['supplier', 'store', 'customer', 'courier'] as const;
export type LiableParty = (typeof LIABLE_PARTIES)[number];

/** Why the item came back. Used for reporting per product and per supplier. */
export const RETURN_REASONS = [
  'damaged',
  'wrong_item',
  'not_as_described',
  'changed_mind',
  'late_delivery',
  'refused_on_delivery',
  'other',
] as const;
export type ReturnReason = (typeof RETURN_REASONS)[number];

const TRANSITIONS: Record<ReturnState, readonly ReturnState[]> = {
  requested: ['authorized', 'rejected'],
  authorized: ['in_transit', 'received', 'rejected'],
  in_transit: ['received'],
  received: ['inspected'],
  inspected: ['refunded', 'replaced', 'rejected'],
  refunded: ['closed'],
  replaced: ['closed'],
  rejected: [],
  closed: [],
};

export const isReturnState = (value: unknown): value is ReturnState =>
  typeof value === 'string' && (RETURN_STATES as readonly string[]).includes(value);

export const canTransition = (from: ReturnState, to: ReturnState): boolean => TRANSITIONS[from].includes(to);
export const nextStates = (state: ReturnState): readonly ReturnState[] => TRANSITIONS[state];
export const isTerminal = (state: ReturnState): boolean => TRANSITIONS[state].length === 0;

/** Only an inspected parcel can be refunded or replaced. */
export const canSettle = (state: ReturnState): boolean => state === 'inspected';

export class ReturnTransitionError extends Error {
  constructor(readonly from: ReturnState, readonly to: ReturnState, message: string) {
    super(message);
    this.name = 'ReturnTransitionError';
  }
}

export function assertTransition(from: ReturnState, to: ReturnState): void {
  if (!canTransition(from, to)) {
    throw new ReturnTransitionError(from, to, `return cannot move from ${from} to ${to}`);
  }
}