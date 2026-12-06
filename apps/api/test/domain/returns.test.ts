import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, tearDown, type TestContext } from '../helpers.js';
import { ReturnService } from '../../src/application/ReturnService.js';
import { ReturnRequest } from '../../src/supplierModels.js';
import { Order, nowUtc } from '../../src/models.js';

let ctx: TestContext;
const svc = new ReturnService();
let retId = 0;

beforeAll(async () => {
  ctx = await makeApp();
  const now = nowUtc();
  await Order.create([
    { id: 900, code: 'P-RET-1', status: 'delivered', lifecycle_state: 'delivered', total: 300, governorate: 'القاهرة', created_at: now },
    { id: 901, code: 'P-RET-2', status: 'shipped', total: 200, governorate: 'القاهرة', created_at: now },
    { id: 902, code: 'P-RET-3', status: 'delivered', lifecycle_state: 'delivered', total: 100, governorate: 'القاهرة', created_at: now },
  ]);
});

afterAll(async () => { await tearDown(ctx); });

describe('returns', () => {
  it('refuses a return on an order that was not delivered', async () => {
    const r = await svc.request({ orderId: 901, reason: 'damaged', condition: 'new', amount: 50, by: 'customer' });
    expect(r.status).toBe(409);
    expect((r.body as { error: string }).error).toBe('not_delivered');
  });

  it('refuses a refund larger than the order', async () => {
    const r = await svc.request({ orderId: 900, reason: 'damaged', condition: 'opened', amount: 400, by: 'customer' });
    expect(r.status).toBe(409);
    expect((r.body as { error: string }).error).toBe('amount_over_order_total');
  });

  it('opens one return case per order and refuses a second open one', async () => {
    const r = await svc.request({ orderId: 900, reason: 'damaged', condition: 'opened', amount: 150, by: 'customer' });
    expect(r.status).toBe(200);
    const body = r.body as { id: number; state: string };
    expect(body.state).toBe('requested');
    retId = body.id;
    const again = await svc.request({ orderId: 900, reason: 'wrong_item', condition: 'opened', amount: 50, by: 'customer' });
    expect(again.status).toBe(409);
    expect((again.body as { error: string }).error).toBe('return_already_open');
  });

  it('rejects an unknown reason', async () => {
    const r = await svc.request({ orderId: 902, reason: 'because', condition: 'x', amount: 10, by: 'customer' });
    expect(r.status).toBe(400);
  });

  it('walks requested -> authorized -> received -> inspected', async () => {
    expect((await svc.move(retId, 'authorized', 'agent')).status).toBe(200);
    expect((await svc.move(retId, 'received', 'agent')).status).toBe(200);
    const inspected = await svc.move(retId, 'inspected', 'agent', { liable: 'supplier', note: 'العلبة تالفة' });
    expect(inspected.status).toBe(200);
    const row: any = await ReturnRequest.findOne({ id: retId }).lean();
    expect(row.state).toBe('inspected');
    expect(row.liable).toBe('supplier');
    expect(row.authorized_at).toBeTruthy();
    expect(row.inspected_at).toBeTruthy();
  });

  it('refuses a step out of order', async () => {
    const r = await svc.move(retId, 'requested', 'agent');
    expect(r.status).toBe(409);
    expect((r.body as { error: string }).error).toBe('bad_transition');
  });

  it('refunds only after inspection, and the order carries the refunded total', async () => {
    const refund = await svc.move(retId, 'refunded', 'finance', { refund: 150 });
    expect(refund.status).toBe(200);
    const order: any = await Order.findOne({ id: 900 }).lean();
    expect(order.refund_amount).toBe(150);
    const row: any = await ReturnRequest.findOne({ id: retId }).lean();
    expect(row.refunded_amount).toBe(150);
    expect(row.refunded_at).toBeTruthy();
    expect((await svc.move(retId, 'closed', 'finance')).status).toBe(200);
  });

  it('refuses a refund above the requested amount', async () => {
    await svc.request({ orderId: 902, reason: 'changed_mind', condition: 'sealed', amount: 40, by: 'customer' });
    const open: any = await ReturnRequest.findOne({ order_id: 902 }).lean();
    await svc.move(open.id, 'authorized', 'agent');
    await svc.move(open.id, 'received', 'agent');
    await svc.move(open.id, 'inspected', 'agent');
    const r = await svc.move(open.id, 'refunded', 'finance', { refund: 80 });
    expect(r.status).toBe(409);
    expect((r.body as { error: string }).error).toBe('refund_over_request');
  });

  it('reports return reasons and money by supplier', async () => {
    const report = await svc.reasonReport(null, null) as any;
    expect(report.total).toBe(2);
    expect(report.by_reason.damaged.count).toBe(1);
    expect(report.by_reason.damaged.amount).toBe(150);
  });

  it('shows the returns of one order with its refunded total', async () => {
    const r = await svc.forOrder(900);
    expect(r.returns.length).toBe(1);
    expect(r.refunded_total).toBe(150);
  });
});
