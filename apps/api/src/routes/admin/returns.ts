// Admin API: return cases, the moves an agent may make on them, and the refund
// decision, which belongs to the owner because it moves money.
import type { Router } from 'express';
import { ReturnRequest } from '../../supplierModels.js';
import { Order } from '../../models.js';
import { area, auth, body, json, owner, query, type Env } from './_shared.js';
import { ReturnService } from '../../application/ReturnService.js';
import { isReturnState, type ReturnState } from '../../domain/returnLifecycle.js';

const clip = (v: unknown, n = 300) => String(v ?? '').replace(/[\u0000-\u001f<>]/g, ' ').trim().slice(0, n);
const returns = new ReturnService();

/** States an agent may set; refunding and closing are the owner's. */
const AGENT_STATES: ReturnState[] = ['authorized', 'rejected', 'in_transit', 'received', 'inspected'];

export async function returnsAdminRoutes(app: Router, env: Env) {
  app.get('/api/admin/returns', async (req, res) => {
    if (!(await area(req, env, 'orders'))) return json(res, { error: 'unauthorized' }, 401);
    const q = query(req);
    const filter: Record<string, unknown> = {};
    if (Number(q.order_id)) filter.order_id = Number(q.order_id);
    if (isReturnState(q.state)) filter.state = q.state;
    if (q.open) filter.state = { $in: ['requested', 'authorized', 'in_transit', 'received', 'inspected'] };
    const rows: any[] = await ReturnRequest.find(filter).sort({ id: -1 }).limit(200).lean();
    const orders: any[] = await Order.find({ id: { $in: rows.map((r) => r.order_id) } }).select('id code total customer_name phone').lean();
    const byId = new Map(orders.map((o) => [o.id, o]));
    return json(res, {
      returns: rows.map(({ _id, __v, ...r }) => ({
        ...r,
        order_code: byId.get(r.order_id)?.code || null,
        order_total: byId.get(r.order_id)?.total ?? null,
        customer: byId.get(r.order_id)?.customer_name || null,
        phone: byId.get(r.order_id)?.phone || null,
      })),
    });
  });

  app.get('/api/admin/returns/one', async (req, res) => {
    if (!(await area(req, env, 'orders'))) return json(res, { error: 'unauthorized' }, 401);
    const id = Number(query(req).id) || 0;
    if (!id) return json(res, { error: 'id required' }, 400);
    const row: any = await ReturnRequest.findOne({ id }).lean();
    if (!row) return json(res, { error: 'not found' }, 404);
    const order: any = await Order.findOne({ id: row.order_id }).select('id code total customer_name phone governorate').lean();
    const { _id, __v, ...rest } = row;
    return json(res, { return: rest, order });
  });

  app.post('/api/admin/returns', async (req, res) => {
    const staff = await area(req, env, 'orders');
    if (!staff) return json(res, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(res, { error: 'bad json' }, 400);
    const orderId = Number(b.order_id) || 0;
    if (!orderId) return json(res, { error: 'order_id required' }, 400);
    const r = await returns.request({
      orderId,
      reason: String(b.reason || 'other'),
      condition: clip(b.condition, 300),
      amount: Number(b.amount) || 0,
      lines: b.lines,
      note: clip(b.note, 500),
      by: String(staff.user || 'staff'),
    });
    return json(res, r.body, r.status);
  });

  app.post('/api/admin/returns/move', async (req, res) => {
    // Authorisation comes before anything else, so an anonymous caller learns nothing.
    const who = await auth(req, env);
    if (!who) return json(res, { error: 'unauthorized' }, 401);
    const b = await body(req);
    if (!b) return json(res, { error: 'bad json' }, 400);
    const id = Number(b.id) || 0;
    const to = String(b.state || '');
    if (!id || !isReturnState(to)) return json(res, { error: 'id and state required' }, 400);
    const money = to === 'refunded' || to === 'closed';
    const staff = money ? await owner(req, env) : await area(req, env, 'orders');
    if (!staff) return json(res, { error: 'unauthorized' }, 401);
    if (!money && !AGENT_STATES.includes(to)) return json(res, { error: 'state_needs_owner' }, 403);
    const r = await returns.move(id, to, String(staff.user || 'staff'), {
      note: clip(b.note, 300),
      liable: b.liable ? String(b.liable) : undefined,
      refund: b.refund !== undefined ? Number(b.refund) : undefined,
    });
    return json(res, r.body, r.status);
  });

  app.get('/api/admin/returns/report', async (req, res) => {
    if (!(await owner(req, env))) return json(res, { error: 'unauthorized' }, 401);
    const q = query(req);
    const from = q.from ? clip(q.from, 30) : null;
    const to = q.to ? clip(q.to, 30) : null;
    return json(res, await returns.reasonReport(from, to));
  });
}
