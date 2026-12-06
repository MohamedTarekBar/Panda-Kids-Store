// Supplier portal API: the work a supplier has been given, and the moves it is
// allowed to make on it.
//
// Scoping is server side and absolute: a supplier only ever sees the fulfillment
// requests addressed to its own supplier record, and a request that belongs to
// another supplier answers 404, not 403, so nothing leaks about what exists.
// Customer name, phone and full address never appear in these responses; a
// supplier gets the lines to prepare and the governorate to ship to.
import type { Router } from 'express';
import { FulfillmentRequest, Supplier, SupplierInvoice } from '../supplierModels.js';
import { Order, OrderItem, OrderEvent, nextId, nowUtc } from '../models.js';
import { authRole } from '../lib/live.js';
import {
  assertTransition, legacySubStatus, needsReassignment, type FulfillmentState,
} from '../domain/supplierLifecycle.js';
import { legacyStatus } from '../domain/orderLifecycle.js';

const send = (res: any, data: unknown, status = 200) => res.set('Cache-Control', 'no-store').status(status).send(data);
const clip = (v: unknown, n = 300) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, n);

/** The supplier record behind the signed-in staff user, or null. */
async function supplierOf(username: string) {
  return Supplier.findOne({ $or: [{ staff_user: username }, { name: username }] }).lean();
}

/** The order status this set of requests implies, once one of them moves. */
function orderStateFor(states: FulfillmentState[]): 'shipped' | 'delivered' | 'confirmed' | 'assignment_pending' {
  if (states.every((s) => s === 'delivered')) return 'delivered';
  if (states.some((s) => needsReassignment(s))) return 'assignment_pending';
  if (states.some((s) => s === 'shipped')) return 'shipped';
  return 'confirmed';
}

export async function supplierRoutes(app: Router, env: Record<string, string>) {
  const supplierOnly = async (req: any) => {
    const a = await authRole(req, env.TOKEN_SECRET || '');
    if (!a || a.role !== 'vendor') return null;
    const s: any = await supplierOf(a.user);
    return s ? { auth: a, supplier: s } : null;
  };

  // GET /api/supplier/orders?status=&page=
  app.get('/api/supplier/orders', async (req, res) => {
    const who = await supplierOnly(req);
    if (!who) return send(res, { error: 'unauthorized' }, 401);
    const q = (req.query ?? {}) as Record<string, any>;
    const page = Math.max(1, Number(q.page) || 1);
    const limit = 20;
    const filter: Record<string, unknown> = { supplier_id: who.supplier.id };
    const status = String(q.status || '');
    if (status && ['assigned', 'accepted', 'preparing', 'ready_for_pickup', 'shipped', 'delivered', 'rejected', 'out_of_stock'].includes(status)) {
      filter.status = status;
    }
    const rows: any[] = await FulfillmentRequest.find(filter).sort({ id: -1 }).skip((page - 1) * limit).limit(limit).lean();
    const orders: any[] = await Order.find({ id: { $in: rows.map((r) => r.order_id) } }).select('id code governorate status created_at').lean();
    const byId = new Map(orders.map((o) => [o.id, o]));
    const requests = rows.map((r) => {
      const o = byId.get(r.order_id) || {};
      return {
        id: r.id,
        order_code: o.code || null,
        governorate: o.governorate || null,
        order_status: o.status || null,
        status: r.status,
        legacy_status: legacySubStatus(r.status as FulfillmentState),
        lines: r.lines,
        expected_cost: r.expected_cost,
        assigned_at: r.assigned_at,
        accepted_at: r.accepted_at,
        ready_at: r.ready_at,
        shipped_at: r.shipped_at,
        delivered_at: r.delivered_at,
        tracking_number: r.tracking_number || null,
        rejection_reason: r.rejection_reason || null,
      };
    });
    const total = await FulfillmentRequest.countDocuments(filter);
    const open = await FulfillmentRequest.countDocuments({ supplier_id: who.supplier.id, status: { $in: ['assigned', 'accepted', 'preparing', 'ready_for_pickup'] } });
    return send(res, { requests, total, open, page, limit, supplier: { id: who.supplier.id, name: who.supplier.name } });
  });

  // POST /api/supplier/orders { id, action, reason?, tracking_number?, courier? }
  app.post('/api/supplier/orders', async (req, res) => {
    const who = await supplierOnly(req);
    if (!who) return send(res, { error: 'unauthorized' }, 401);
    const b: any = req.body && typeof req.body === 'object' ? req.body : null;
    if (!b) return send(res, { error: 'bad json' }, 400);
    const id = Number(b.id) || 0;
    const action = String(b.action || '');
    if (!id) return send(res, { error: 'id required' }, 400);
    const request: any = await FulfillmentRequest.findOne({ id }).lean();
    if (!request || request.supplier_id !== who.supplier.id) return send(res, { error: 'not found' }, 404);
    const next: Record<string, FulfillmentState> = {
      accept: 'accepted',
      reject: 'rejected',
      prepare: 'preparing',
      ready: 'ready_for_pickup',
      ship: 'shipped',
      deliver: 'delivered',
      out_of_stock: 'out_of_stock',
    };
    const target = next[action];
    if (!target) return send(res, { error: 'bad action' }, 400);
    try {
      assertTransition(request.status as FulfillmentState, target);
    } catch (e) {
      return send(res, { error: 'bad_transition', from: request.status, to: target, message: (e as Error).message }, 409);
    }
    const now = nowUtc();
    const sets: Record<string, unknown> = { status: target, updated_at: now };
    if (target === 'accepted') sets.accepted_at = now;
    if (target === 'rejected') {
      sets.rejected_at = now;
      sets.rejection_reason = clip(b.reason, 300);
    }
    if (target === 'preparing') sets.preparing_at = now;
    if (target === 'ready_for_pickup') sets.ready_at = now;
    if (target === 'shipped') {
      sets.shipped_at = now;
      sets.tracking_number = clip(b.tracking_number, 60);
      sets.courier = clip(b.courier, 60);
    }
    if (target === 'delivered') sets.delivered_at = now;
    if (target === 'out_of_stock') sets.rejection_reason = clip(b.reason, 300) || 'out of stock';
    await FulfillmentRequest.updateOne({ id }, { $set: sets });

    // The order follows its requests: shipped when one parcel moves, delivered
    // only when every request is delivered, back to assignment when one fails.
    const all: any[] = await FulfillmentRequest.find({ order_id: request.order_id }).lean();
    const state = orderStateFor(all.map((r) => (r.id === id ? target : r.status) as FulfillmentState));
    const legacy = legacyStatus(state === 'assignment_pending' ? 'assignment_pending' : state);
    await Order.updateOne({ id: request.order_id }, { $set: { status: legacy, lifecycle_state: state, updated_at: now } });
    await OrderEvent.create({
      id: await nextId('order_events'),
      order_id: request.order_id,
      kind: 'status',
      value: `${target} (supplier ${who.supplier.name})`.slice(0, 500),
      by: `supplier:${who.auth.user}`,
      created_at: now,
    });
    return send(res, { ok: true, status: target, order_status: legacy });
  });

  // GET /api/supplier/statement - what we owe this supplier and what has been paid.
  app.get('/api/supplier/statement', async (req, res) => {
    const who = await supplierOnly(req);
    if (!who) return send(res, { error: 'unauthorized' }, 401);
    const requests: any[] = await FulfillmentRequest.find({ supplier_id: who.supplier.id }).lean();
    const delivered = requests.filter((r) => r.status === 'delivered');
    const pending = requests.filter((r) => r.status !== 'delivered' && !['rejected', 'cancelled', 'out_of_stock'].includes(r.status));
    const invoices: any[] = await SupplierInvoice.find({ supplier_id: who.supplier.id }).sort({ id: -1 }).limit(100).lean();
    const sum = (list: any[]) => list.reduce((t, r) => t + (Number(r.expected_cost) || 0) + (Number(r.supplier_shipping_cost) || 0), 0);
    const paid = invoices.reduce((t, i) => t + (Number(i.paid_amount) || 0), 0);
    return send(res, {
      supplier: { id: who.supplier.id, name: who.supplier.name, payment_terms: who.supplier.payment_terms },
      delivered_orders: delivered.length,
      delivered_value: sum(delivered),
      in_progress_orders: pending.length,
      in_progress_value: sum(pending),
      invoiced: invoices.reduce((t, i) => t + (Number(i.amount) || 0), 0),
      paid,
      outstanding: Math.max(0, sum(delivered) - paid),
      invoices: invoices.map(({ _id, __v, ...rest }) => rest),
    });
  });

  // GET /api/supplier/orders/:id/lines - the exact lines, never the customer.
  app.get('/api/supplier/orders/:id/lines', async (req, res) => {
    const who = await supplierOnly(req);
    if (!who) return send(res, { error: 'unauthorized' }, 401);
    const id = Number(req.params.id) || 0;
    const request: any = await FulfillmentRequest.findOne({ id }).lean();
    if (!request || request.supplier_id !== who.supplier.id) return send(res, { error: 'not found' }, 404);
    const order: any = await Order.findOne({ id: request.order_id }).select('code governorate delivery_window notes').lean();
    const itemIds = (request.lines || []).map((l: any) => l.order_item_id);
    const items: any[] = itemIds.length ? await OrderItem.find({ id: { $in: itemIds } }).lean() : [];
    const byId = new Map(items.map((i) => [i.id, i]));
    return send(res, {
      order_code: order?.code || null,
      governorate: order?.governorate || null,
      delivery_window: order?.delivery_window || null,
      lines: (request.lines || []).map((l: any) => {
        const it = byId.get(l.order_item_id);
        return {
          name: it?.name || l.name, code: it?.code || null, size: it?.size || null, color: it?.color || null,
          qty: l.qty, cost_price: l.cost_price,
        };
      }),
    });
  });
}
