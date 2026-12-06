import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, tearDown, UA, type TestContext } from '../helpers.js';
import { makeStaffToken } from '../../src/lib/live.js';
import { Order, OrderEvent, Staff, nowUtc } from '../../src/models.js';
import { OrderLifecycleService } from '../../src/application/OrderLifecycleService.js';

let ctx: TestContext;
let ownerH: Record<string, string>, agentH: Record<string, string>, vendorH: Record<string, string>;
const svc = new OrderLifecycleService();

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
  const now = nowUtc();
  await Order.create([
    { id: 960, code: 'P-LC-1', status: 'new', total: 100, governorate: 'القاهرة', created_at: now },
    { id: 961, code: 'P-LC-2', status: 'confirmed', total: 100, governorate: 'القاهرة', created_at: now },
    { id: 962, code: 'P-LC-3', status: 'delivered', total: 100, governorate: 'القاهرة', created_at: now },
  ]);
});

afterAll(async () => { await tearDown(ctx); });

const call = (method: string, url: string, headers: Record<string, string>, payload?: unknown) =>
  ctx.app.inject({ method: method as never, url, headers, payload: payload as never });

describe('manual order transitions', () => {
  it('moves a new order to confirmed and records it with the actor', async () => {
    const r = await call('POST', '/api/admin/orders/transition', agentH, { id: 960, state: 'confirmed', reason: 'اتأكدنا من العميل' });
    expect(r.statusCode).toBe(200);
    const body = JSON.parse(r.body);
    expect(body.from).toBe('new');
    expect(body.to).toBe('confirmed');
    expect(body.status).toBe('confirmed');
    const events: any[] = await OrderEvent.find({ order_id: 960 }).lean();
    expect(events.length).toBe(1);
    expect(events[0].by).toBe('agent1');
    expect(events[0].value).toContain('new -> confirmed');
  });

  it('refuses a jump the machine does not allow, even for the owner', async () => {
    const agent = await call('POST', '/api/admin/orders/transition', agentH, { id: 960, state: 'delivered' });
    expect(agent.statusCode).toBe(403);
    expect(JSON.parse(agent.body).error).toBe('state_follows_the_supplier');
    const owner = await call('POST', '/api/admin/orders/transition', ownerH, { id: 960, state: 'delivered' });
    expect(owner.statusCode).toBe(409);
    expect(JSON.parse(owner.body).error).toBe('bad_transition');
  });

  it('refuses assignment through the manual path when the order is not confirmed', async () => {
    await Order.create({ id: 963, code: 'P-LC-4', status: 'new', total: 100, governorate: 'القاهرة', created_at: nowUtc() });
    const r = await call('POST', '/api/admin/orders/transition', ownerH, { id: 963, state: 'assigned' });
    expect(r.statusCode).toBe(409);
    expect(JSON.parse(r.body).error).toBe('not_assignable');
  });

  it('keeps refund to the owner', async () => {
    await call('POST', '/api/admin/orders/transition', agentH, { id: 962, state: 'returned' });
    const denied = await call('POST', '/api/admin/orders/transition', agentH, { id: 962, state: 'refunded' });
    expect(denied.statusCode).toBe(403);
    expect(JSON.parse(denied.body).error).toBe('state_needs_owner');
    const ok = await call('POST', '/api/admin/orders/transition', ownerH, { id: 962, state: 'refunded', reason: 'مرتجع' });
    expect(ok.statusCode).toBe(200);
    const order: any = await Order.findOne({ id: 962 }).lean();
    expect(order.lifecycle_state).toBe('refunded');
    expect(order.status).toBe('returned');
  });

  it('refuses a vendor and an anonymous caller', async () => {
    expect((await call('POST', '/api/admin/orders/transition', vendorH, { id: 961, state: 'confirmed' })).statusCode).toBe(401);
    expect((await call('POST', '/api/admin/orders/transition', { 'user-agent': UA }, { id: 961, state: 'confirmed' })).statusCode).toBe(401);
  });

  it('reads the rich state back from a legacy-only order', async () => {
    const legacy: any = await Order.findOne({ id: 961 }).lean();
    expect(svc.stateOf(legacy)).toBe('confirmed');
    expect(svc.stateOf({ lifecycle_state: 'preparing', status: 'confirmed' })).toBe('preparing');
    expect(svc.stateOf({ status: 'canceled' })).toBe('customer_cancelled');
  });

  it('returns the timeline newest first', async () => {
    const rows = await svc.timeline(960) as any[];
    expect(rows.length).toBe(1);
    expect(rows[0].kind).toBe('status');
  });
});
