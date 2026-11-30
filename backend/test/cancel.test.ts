import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, tearDown, UA, type TestContext } from './helpers.js';
import { makeStaffToken } from '../src/lib/live.js';
import { Order, OrderItem, Product, Staff, OrderEvent } from '../src/models.js';

let ctx: TestContext; let owner: Record<string, string>;
const T1 = 'A'.repeat(22), T2 = 'B'.repeat(22), T3 = 'C'.repeat(22), T4 = 'D'.repeat(22);
beforeAll(async () => {
  ctx = await makeApp();
  await Staff.create({ id: 1, username: 'admin', role: 'owner', active: 1, display_name: 'Owner' });
  owner = { 'user-agent': UA, authorization: 'Bearer ' + (await makeStaffToken(process.env.ADMIN_PASSWORD!, 'admin', 'owner')), 'content-type': 'application/json' };
  const mk = (id: number, t: string, extra: any = {}) => Order.create({ id, code: `P-20260101-${9000 + id}`, status: 'new', track_token: t, total: 300, subtotal: 300, created_at: '2026-01-01 10:00:00', payment_method: 'cod', ...extra });
  await mk(701, T1); await mk(702, T2, { status: 'confirmed' }); await mk(703, T3, { payment_method: 'xpay', payment_status: 'awaiting' }); await mk(704, T4);
});
afterAll(async () => { await tearDown(ctx); });
const post = (payload: any, raw?: string) => ctx.app.inject({ method: 'POST', url: '/api/cancel-order', headers: { 'user-agent': UA, 'content-type': 'application/json' }, payload: raw ?? payload });

describe('customer cancel-order', () => {
  it('track exposes can_cancel only for a new unpaid COD order', async () => {
    const g = async (t: string) => (await ctx.app.inject({ method: 'GET', url: '/api/track?t=' + t, headers: { 'user-agent': UA } })).json();
    expect((await g(T1)).can_cancel).toBe(true);
    expect((await g(T2)).can_cancel).toBe(false);
    expect((await g(T3)).can_cancel).toBe(false);
  });
  it('rejects abnormal input', async () => {
    expect((await post(null, '{bad')).statusCode).toBe(400);
    expect((await post(null, '[]')).statusCode).toBe(400);
    expect((await post({ t: T1, reason: 'nonsense' })).json().error).toBe('reason_required');
    expect((await post({ t: T1, reason: 'أخرى', details: 'abc' })).json().error).toBe('reason_required');
    expect((await post({ t: 'short', reason: 'أخرى', details: 'x'.repeat(5) })).statusCode).toBe(404);
    expect((await post({ t: { $ne: 1 }, reason: 'لم أعد بحاجة إلى الطلب' })).statusCode).toBe(404);
    expect((await post({ t: 'Z'.repeat(22), reason: 'لم أعد بحاجة إلى الطلب' })).statusCode).toBe(404);
    expect((await post({ code: 'P-20260101-9701', reason: 'لم أعد بحاجة إلى الطلب' })).statusCode).toBe(404); // code without login
  });
  it('refuses confirmed and online orders', async () => {
    const r2 = await post({ t: T2, reason: 'لم أعد بحاجة إلى الطلب' }); expect(r2.statusCode).toBe(409); expect(r2.json().error).toBe('already_confirmed');
    const r3 = await post({ t: T3, reason: 'لم أعد بحاجة إلى الطلب' }); expect(r3.statusCode).toBe(409); expect(r3.json().error).toBe('online_payment');
  });
  it('cancels once; a double press and concurrent presses write a single event', async () => {
    const res = await Promise.all([1, 2, 3].map(() => post({ t: T1, reason: 'أخرى', details: 'y'.repeat(900) })));
    expect(res.every((r) => r.statusCode === 200)).toBe(true);
    expect(res.filter((r) => !r.json().already).length).toBe(1);
    const o: any = await Order.findOne({ id: 701 }).lean();
    expect(o.status).toBe('canceled'); expect(o.cancel_details.length).toBe(300);
    expect(await OrderEvent.countDocuments({ order_id: 701, kind: 'status', value: 'canceled' })).toBe(1);
    expect((await post({ t: T1, reason: 'لم أعد بحاجة إلى الطلب' })).json()).toMatchObject({ ok: true, already: true });
  });
});

describe('admin cancel info, reopen and stock fit', () => {
  it('shows who cancelled and why in the list', async () => {
    const l = (await ctx.app.inject({ method: 'GET', url: '/api/admin/orders?q=9701', headers: owner })).json();
    expect(l.orders[0]).toMatchObject({ cancel_by_type: 'customer' });
    expect(l.orders[0].cancel_reason).toContain('yyy');
  });
  it('reopen needs a valid target and a reason, COD only', async () => {
    const p = (payload: any) => ctx.app.inject({ method: 'PATCH', url: '/api/admin/orders', headers: owner, payload });
    expect((await p({ id: 701, status: 'shipped', reopen_reason: 'x' })).json().error).toBe('reopen_target');
    expect((await p({ id: 701, status: 'new' })).json().error).toBe('reopen_reason_required');
    expect((await p({ id: 701, status: 'new', reopen_reason: 'العميل طلب إعادة الفتح' })).statusCode).toBe(200);
    expect(((await Order.findOne({ id: 701 }).lean()) as any).status).toBe('new');
    expect(await OrderEvent.countDocuments({ order_id: 701, value: /إعادة فتح الطلب/ })).toBe(1);
    expect((await p({ id: 701, status: 'canceled', cancel_reason: 'اختبار' })).statusCode).toBe(200);
    const l = (await ctx.app.inject({ method: 'GET', url: '/api/admin/orders?q=9701', headers: owner })).json();
    expect(l.orders[0]).toMatchObject({ cancel_by_type: 'staff', cancel_by: 'Owner' });
  });
  it('confirming a COD order is refused with stock_insufficient when lines no longer fit; new COD holds nothing', async () => {
    await Product.updateOne({ id: 1 }, { $set: { stock: 2 } });
    await OrderItem.create({ id: 8801, order_id: 704, product_id: 1, qty: 5, price: 60, name: 'x' });
    const r = await ctx.app.inject({ method: 'PATCH', url: '/api/admin/orders', headers: owner, payload: { id: 704, status: 'confirmed', confirm_via: 'call' } });
    expect(r.statusCode).toBe(409); expect(r.json().error).toBe('stock_insufficient');
    expect(((await Order.findOne({ id: 704 }).lean()) as any).status).toBe('new');
    await Product.updateOne({ id: 1 }, { $set: { stock: 9 } });
    expect((await ctx.app.inject({ method: 'PATCH', url: '/api/admin/orders', headers: owner, payload: { id: 704, status: 'confirmed', confirm_via: 'call' } })).statusCode).toBe(200);
  });
});

describe('cancel details shown to the customer', () => {
  it('track returns who cancelled, when and why; null when not cancelled', async () => {
    const g = async (t: string) => (await ctx.app.inject({ method: 'GET', url: '/api/track?t=' + t, headers: { 'user-agent': UA } })).json();
    const T5 = 'E'.repeat(22);
    await Order.create({ id: 711, code: 'P-20260101-9711', status: 'new', track_token: T5, total: 100, subtotal: 100, created_at: '2026-01-01 10:00:00', payment_method: 'cod' });
    expect((await g(T5)).cancel).toBeNull();
    expect((await post({ t: T5, reason: 'أرغب في تغيير المنتجات' })).statusCode).toBe(200);
    const c = (await g(T5)).cancel;
    expect(c.by).toBe('customer'); expect(c.reason).toBe('أرغب في تغيير المنتجات'); expect(c.at).toMatch(/^\d{4}-\d\d-\d\d /);
  });
  it('an order cancelled by staff is labelled staff', async () => {
    await Order.create({ id: 710, code: 'P-20260101-9710', status: 'canceled', track_token: 'S'.repeat(22), total: 100, subtotal: 100, created_at: '2026-01-01 10:00:00', payment_method: 'cod', canceled_by: 'staff', canceled_at: '2026-01-02 09:00:00', cancel_reason: 'نفد المخزون' });
    const j = (await ctx.app.inject({ method: 'GET', url: '/api/track?t=' + 'S'.repeat(22), headers: { 'user-agent': UA } })).json();
    expect(j.cancel).toEqual({ by: 'staff', at: '2026-01-02 09:00:00', reason: 'نفد المخزون' });
  });
});
