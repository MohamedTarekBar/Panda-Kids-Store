// Supplier assignment: choose which supplier fulfils each line of a confirmed order.
//
// The rules the business actually needs:
// - a supplier is only a candidate while it is active, covers the governorate and
//   is not out of stock on the line;
// - availability and reliability come before price, so the cheapest supplier is
//   never picked when it is unreliable or unsure it has the item;
// - an order whose lines come from more than one supplier is a split order and is
//   reported as one, because it means two parcels and two shipping costs;
// - the purchase cost is locked into the fulfillment request when it is created,
//   so a later price change does not rewrite an order's margin.
import {
  FulfillmentRequest, Supplier, SupplierProduct,
} from '../supplierModels.js';
import { Order, OrderEvent, OrderItem, VendorSubOrder, nextId, nowUtc } from '../models.js';
import { canAssignToSupplier, type OrderState } from '../domain/orderLifecycle.js';

/** Below this reliability a supplier is only used when nothing better exists. */
export const RELIABILITY_FLOOR = 60;

export interface Candidate {
  supplier_id: number;
  name: string;
  cost_price: number;
  availability: string;
  reliability: number;
  prep_hours: number;
  is_primary: boolean;
  score: number;
}

export interface PlanLine {
  order_item_id: number;
  product_id: number;
  variant_id: number | null;
  name: string;
  qty: number;
  cost_price: number;
}

export interface PlanGroup {
  supplier_id: number;
  supplier_name: string;
  lines: PlanLine[];
  expected_cost: number;
}

export interface UnassignableLine {
  product_id: number;
  name: string;
  reason: string;
}

export interface AssignmentPlan {
  groups: PlanGroup[];
  /** True when the order needs more than one parcel. */
  split: boolean;
  unassignable: UnassignableLine[];
}

export interface AssignResult { status: number; body: unknown }

const AVAILABILITY_SCORE: Record<string, number> = {
  available: 100,
  low_stock: 70,
  confirmation_required: 40,
};

/** Statuses the existing admin and storefront use, mapped to the rich state. */
const STATE_OF_LEGACY: Record<string, OrderState> = {
  new: 'new',
  confirmed: 'confirmed',
  shipped: 'shipped',
  delivered: 'delivered',
  canceled: 'customer_cancelled',
  returned: 'returned',
  returned_shipment: 'returned',
  returned_customer: 'returned',
};

const scoreOf = (row: {
  availability: string; reliability: number; is_primary: number; prep_hours: number; cost_price: number;
}): number => {
  const availability = AVAILABILITY_SCORE[row.availability] ?? 0;
  const reliability = Math.max(0, Math.min(100, row.reliability)) * 0.3;
  const primary = row.is_primary ? 10 : 0;
  const prep = Math.min(72, Math.max(0, row.prep_hours)) * 0.2;
  // Price breaks ties and nudges, it never outweighs availability or reliability.
  const cost = Math.max(0, row.cost_price) * 0.01;
  return availability + reliability + primary - prep - cost;
};

export class SupplierAssignmentService {
  /** Every supplier that could ship this line, best first. */
  async candidates(productId: number, variantId: number | null, governorate: string): Promise<Candidate[]> {
    const rows: any[] = await SupplierProduct.find({
      product_id: productId,
      $or: [{ variant_id: variantId }, { variant_id: null }],
    }).lean();
    if (!rows.length) return [];
    const suppliers: any[] = await Supplier.find({ id: { $in: rows.map((r) => r.supplier_id) } }).lean();
    const byId = new Map(suppliers.map((s) => [s.id, s]));
    const out: Candidate[] = [];
    for (const row of rows) {
      const s = byId.get(row.supplier_id);
      if (!s || s.status !== 'active') continue;
      if (row.availability === 'out_of_stock' || row.availability === 'discontinued') continue;
      const coverage: string[] = Array.isArray(s.coverage) ? s.coverage : [];
      if (coverage.length && governorate && !coverage.includes(governorate)) continue;
      out.push({
        supplier_id: s.id,
        name: s.name,
        cost_price: Number(row.cost_price) || 0,
        availability: row.availability,
        reliability: Number(s.reliability ?? 100),
        prep_hours: Number(row.prep_hours ?? s.avg_prep_hours ?? 24),
        is_primary: !!row.is_primary,
        score: scoreOf({
          availability: row.availability,
          reliability: Number(s.reliability ?? 100),
          is_primary: Number(row.is_primary) || 0,
          prep_hours: Number(row.prep_hours ?? s.avg_prep_hours ?? 24),
          cost_price: Number(row.cost_price) || 0,
        }),
      });
    }
    // Reliable suppliers first; an unreliable one stays on the list as a last
    // resort the admin can still pick by hand, never as the automatic choice.
    const reliableFirst = (c: Candidate) => (c.reliability >= RELIABILITY_FLOOR ? 1 : 0);
    return out.sort((a, b) => reliableFirst(b) - reliableFirst(a) || b.score - a.score || a.cost_price - b.cost_price);
  }

  /** Work out which supplier takes which line, without writing anything. */
  async plan(orderId: number, manual: Record<number, number> = {}): Promise<AssignmentPlan | null> {
    const order: any = await Order.findOne({ id: orderId }).lean();
    if (!order) return null;
    const items: any[] = await OrderItem.find({ order_id: orderId }).lean();
    const groups = new Map<number, PlanGroup>();
    const unassignable: UnassignableLine[] = [];
    for (const item of items) {
      const forced = manual[item.product_id];
      let chosen: Candidate | undefined;
      if (forced) {
        chosen = (await this.candidates(item.product_id, item.variant_id ?? null, order.governorate))
          .find((c) => c.supplier_id === forced);
      } else {
        chosen = (await this.candidates(item.product_id, item.variant_id ?? null, order.governorate))[0];
      }
      if (!chosen) {
        unassignable.push({
          product_id: item.product_id,
          name: item.name,
          reason: forced ? 'the chosen supplier cannot ship this line' : 'no active supplier has this line',
        });
        continue;
      }
      const group = groups.get(chosen.supplier_id) ?? {
        supplier_id: chosen.supplier_id, supplier_name: chosen.name, lines: [], expected_cost: 0,
      };
      group.lines.push({
        order_item_id: item.id,
        product_id: item.product_id,
        variant_id: item.variant_id ?? null,
        name: item.name,
        qty: Number(item.qty) || 0,
        cost_price: chosen.cost_price,
      });
      group.expected_cost += chosen.cost_price * (Number(item.qty) || 0);
      groups.set(chosen.supplier_id, group);
    }
    const list = [...groups.values()];
    return { groups: list, split: list.length > 1, unassignable };
  }

  /**
   * Assign a confirmed order to its suppliers. Creates one fulfillment request per
   * supplier, mirrors it into the legacy vendor sub-order the old portal reads, and
   * records the change on the order timeline.
   */
  async assign(orderId: number, actor: string, manual: Record<number, number> = {}): Promise<AssignResult> {
    const order: any = await Order.findOne({ id: orderId }).lean();
    if (!order) return { status: 404, body: { error: 'not found' } };
    const state = STATE_OF_LEGACY[String(order.status)] ?? 'new';
    if (!canAssignToSupplier(state)) {
      return {
        status: 409,
        body: { error: 'not_assignable', status: order.status, reason: 'the order must be confirmed before it can go to a supplier' },
      };
    }
    const plan = await this.plan(orderId, manual);
    if (!plan) return { status: 404, body: { error: 'not found' } };
    if (plan.unassignable.length) {
      return { status: 409, body: { error: 'unassignable', lines: plan.unassignable, plan } };
    }
    const now = nowUtc();
    const created: number[] = [];
    for (const group of plan.groups) {
      const existing = await FulfillmentRequest.findOne({ order_id: orderId, supplier_id: group.supplier_id }).lean();
      if (existing) continue;
      const id = await nextId('fulfillment_requests');
      await FulfillmentRequest.create({
        id,
        order_id: orderId,
        supplier_id: group.supplier_id,
        status: 'assigned',
        lines: group.lines,
        expected_cost: group.expected_cost,
        supplier_shipping_cost: 0,
        assigned_by: actor,
        assigned_at: now,
        created_at: now,
        updated_at: now,
      });
      created.push(id);
      // The old supplier portal still reads vendor sub-orders, so keep one in step.
      const sub = await VendorSubOrder.findOne({ order_id: orderId, vendor: group.supplier_name }).lean();
      if (!sub) {
        await VendorSubOrder.create({
          id: await nextId('vendor_suborders'),
          order_id: orderId,
          vendor: group.supplier_name,
          status: 'new',
          created_at: now,
        });
      }
    }
    await Order.updateOne({ id: orderId }, { $set: { lifecycle_state: 'assigned', updated_at: now } });
    await OrderEvent.create({
      id: await nextId('order_events'),
      order_id: orderId,
      kind: 'assign',
      value: plan.groups.map((g) => `${g.supplier_name}: ${g.lines.length} line(s)`).join(' | ').slice(0, 500),
      by: actor,
      created_at: now,
    });
    return {
      status: 200,
      body: { ok: true, split: plan.split, requests: created, groups: plan.groups },
    };
  }
}
