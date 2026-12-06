import { describe, expect, it } from 'vitest';
import {
  ORDER_STATES, canAssignToSupplier, canTransition, isRevenueRealized, isTerminal,
  legacyStatus, nextStates, assertTransition, OrderTransitionError, isOrderState,
} from '../../src/domain/orderLifecycle.js';
import {
  FULFILLMENT_STATES, canTransition as canFulfil, legacySubStatus, needsReassignment,
  assertTransition as assertFulfil, isTerminal as fulfilmentDone,
} from '../../src/domain/supplierLifecycle.js';

describe('order lifecycle', () => {
  it('walks the happy path from a new order to a completed one', () => {
    const path = [
      'new', 'pending_confirmation', 'confirmed', 'assignment_pending', 'assigned',
      'supplier_accepted', 'preparing', 'ready_for_pickup', 'shipped', 'out_for_delivery',
      'delivered', 'completed',
    ] as const;
    for (let i = 0; i < path.length - 1; i++) {
      expect(canTransition(path[i], path[i + 1]), `${path[i]} -> ${path[i + 1]}`).toBe(true);
    }
  });

  it('refuses to assign an order the customer has not confirmed', () => {
    expect(canAssignToSupplier('new')).toBe(false);
    expect(canAssignToSupplier('pending_confirmation')).toBe(false);
    expect(canTransition('new', 'assigned')).toBe(false);
    expect(() => assertTransition('new', 'assigned')).toThrow(OrderTransitionError);
    expect(canAssignToSupplier('confirmed')).toBe(true);
    expect(canAssignToSupplier('assignment_pending')).toBe(true);
  });

  it('never moves backwards or out of a finished state', () => {
    expect(canTransition('delivered', 'shipped')).toBe(false);
    expect(canTransition('completed', 'returned')).toBe(false);
    expect(canTransition('customer_cancelled', 'new')).toBe(false);
    expect(isTerminal('completed')).toBe(true);
    expect(isTerminal('refunded')).toBe(true);
    expect(isTerminal('customer_cancelled')).toBe(true);
    expect(isTerminal('shipped')).toBe(false);
  });

  it('sends a rejected order back for reassignment, and out of stock can retry', () => {
    expect(nextStates('supplier_rejected')).toContain('assignment_pending');
    expect(nextStates('out_of_stock')).toContain('assignment_pending');
  });

  it('recognises revenue only when delivered or completed and paid', () => {
    expect(isRevenueRealized('delivered', 'paid')).toBe(true);
    expect(isRevenueRealized('completed', 'paid')).toBe(true);
    expect(isRevenueRealized('delivered', 'pending')).toBe(false);
    expect(isRevenueRealized('shipped', 'paid')).toBe(false);
  });

  it('keeps the statuses the existing admin and storefront read', () => {
    expect(legacyStatus('assigned')).toBe('confirmed');
    expect(legacyStatus('out_for_delivery')).toBe('shipped');
    expect(legacyStatus('completed')).toBe('delivered');
    expect(legacyStatus('customer_cancelled')).toBe('canceled');
    expect(legacyStatus('partially_returned')).toBe('returned');
  });

  it('guards unknown status values', () => {
    expect(isOrderState('shipped')).toBe(true);
    expect(isOrderState('delivered_to_customer')).toBe(false);
    expect(ORDER_STATES.length).toBe(20);
  });
});

describe('supplier fulfillment lifecycle', () => {
  it('walks accept -> prepare -> ready -> ship -> deliver', () => {
    const path = ['assigned', 'accepted', 'preparing', 'ready_for_pickup', 'shipped', 'delivered'] as const;
    for (let i = 0; i < path.length - 1; i++) {
      expect(canFulfil(path[i], path[i + 1]), `${path[i]} -> ${path[i + 1]}`).toBe(true);
    }
  });

  it('lets a supplier reject or report out of stock before shipping', () => {
    expect(canFulfil('assigned', 'rejected')).toBe(true);
    expect(canFulfil('assigned', 'out_of_stock')).toBe(true);
    expect(canFulfil('preparing', 'out_of_stock')).toBe(true);
    expect(needsReassignment('rejected')).toBe(true);
    expect(needsReassignment('out_of_stock')).toBe(true);
    expect(needsReassignment('preparing')).toBe(false);
  });

  it('stops a supplier from shipping before the parcel is ready, or unshipping', () => {
    expect(canFulfil('accepted', 'shipped')).toBe(false);
    expect(canFulfil('shipped', 'preparing')).toBe(false);
    expect(() => assertFulfil('assigned', 'delivered')).toThrow();
    expect(fulfilmentDone('delivered')).toBe(true);
    expect(fulfilmentDone('rejected')).toBe(true);
    expect(fulfilmentDone('preparing')).toBe(false);
  });

  it('maps to the statuses the existing supplier portal uses', () => {
    expect(legacySubStatus('assigned')).toBe('new');
    expect(legacySubStatus('accepted')).toBe('accepted');
    expect(legacySubStatus('ready_for_pickup')).toBe('ready');
    expect(legacySubStatus('shipped')).toBe('picked_up');
    expect(legacySubStatus('out_of_stock')).toBe('oos_flagged');
    expect(legacySubStatus('rejected')).toBe(null);
    expect(FULFILLMENT_STATES.length).toBe(10);
  });
});
