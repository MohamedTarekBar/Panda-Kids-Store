import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, tearDown, UA, type TestContext } from '../helpers.js';
import { makeStaffToken } from '../../src/lib/live.js';
import { Order, Staff, nowUtc } from '../../src/models.js';

let ctx: TestContext;
let ownerH: Record<string, string>, agentH: Record<string, string>, vendorH: Record<string, string>;
let returnId = 0;

beforeAll(async () => {
  ctx = await makeApp();
  const secret = process.env.TOKEN_SECRET!;
  await Staff.create([
    { id: 1, username: 'admin', role: 'owner', active: 1, display_name: 'Owner' },
    { id: 2, username: 'agent1', role: 'orders', active: 1, display_name: 'Agent' },
    { id: 3, username: 'shop1', role: 'vendor', active: 1, display_name: 'Shop' },
  ]);
  const h = (t: string) => ({ 'user-agent': UA, authorization: 'Bearer ' + t, 'content-type': 'application/json' });
  ownerH = h(await makeStaffToken(secret, 'admin', 'owner'));
  agentH = h(await makeStaffToken(secret, 'agent1', 'orders'));
  vendorH = h(await makeStaffToken(secret, 'shop1', 'vendor'));
  await Order.create({
    id: 950, code: 'P-ADM-RET', status: 'delivered', lifecycle_state: 'delivered', total: 250,
    governorate: 'القاهرة', customer_name: 'عميل', phone: '01000000000', created_at: nowUtc(),
  });
});

afterAll(async () => { await tearDown(ctx); });

const call = (method: string, url: string, headers: Record<string, string>, payload?: unknown) =>
  ctx.app.inject({ method: method as never, url, headers, payload: payload as never });

describe('returns admin API', () => {
  it('lets an orders agent open a return case', async () => {
    const r = await call('POST', '/api/admin/returns', agentH, {
      order_id: 950, reason: 'damaged', condition: 'مفتوح', amount: 100, note: 'العلبة تالفة',
    });
    expect(r.statusCode).toBe(200);
    const body = JSON.parse(r.body);
    expect(body.state).toBe('requested');
    returnId = body.id;
  });

  it('refuses a vendor', async () => {
    const r = await call('POST', '/api/admin/returns', vendorH, { order_id: 950, reason: 'damaged', amount: 10 });
    expect(r.statusCode).toBe(401);
  });

  it('lists open cases with the order context', async () => {
    const r = await call('GET', '/api/admin/returns?open=1', agentH);
    expect(r.statusCode).toBe(200);
    const body = JSON.parse(r.body);
    expect(body.returns.length).toBe(1);
    expect(body.returns[0].order_code).toBe('P-ADM-RET');
    expect(body.returns[0].customer).toBe('عميل');
  });

  it('keeps the refund decision to the owner', async () => {
    await call('POST', '/api/admin/returns/move', agentH, { id: returnId, state: 'authorized' });
    await call('POST', '/api/admin/returns/move', agentH, { id: returnId, state: 'received' });
    await call('POST', '/api/admin/returns/move', agentH, { id: returnId, state: 'inspected', liable: 'supplier' });
    const denied = await call('POST', '/api/admin/returns/move', agentH, { id: returnId, state: 'refunded', refund: 100 });
    expect(denied.statusCode).toBe(401);
    const ok = await call('POST', '/api/admin/returns/move', ownerH, { id: returnId, state: 'refunded', refund: 100 });
    expect(ok.statusCode).toBe(200);
    const one = JSON.parse((await call('GET', `/api/admin/returns/one?id=${returnId}`, agentH)).body);
    expect(one.return.refunded_amount).toBe(100);
    expect(one.return.liable).toBe('supplier');
  });

  it('reports reasons and money to the owner only', async () => {
    expect((await call('GET', '/api/admin/returns/report', agentH)).statusCode).toBe(401);
    const r = await call('GET', '/api/admin/returns/report', ownerH);
    expect(r.statusCode).toBe(200);
    const body = JSON.parse(r.body);
    expect(body.total).toBe(1);
    expect(body.by_reason.damaged.amount).toBe(100);
  });
});
