import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, tearDown, UA, type TestContext } from './helpers.js';
import { issueProof } from '../src/lib/phoneproof.js';
import { Order, OtpCode } from '../src/models.js';

let ctx: TestContext;
beforeAll(async () => {
  process.env.OTP_ORDER_OVER = '200'; process.env.RESEND_API_KEY = 'test-key-not-real'; process.env.OTP_EMAIL_FROM = 'a@example.test';
  ctx = await makeApp();
});
afterAll(async () => { delete process.env.OTP_ORDER_OVER; delete process.env.RESEND_API_KEY; delete process.env.OTP_EMAIL_FROM; await tearDown(ctx); });
const place = (phone: string, qty: number, extra: any = {}) => ctx.app.inject({
  method: 'POST', url: '/api/orders', headers: { 'user-agent': UA, 'content-type': 'application/json' },
  payload: { customer_name: 'اختبار', phone, governorate: 'القاهرة', address: 'شارع الاختبار 1', items: [{ product_id: 1, qty }], device_id: 'd' + phone, ...extra },
});

describe('risk-based phone check at checkout', () => {
  it('a small cash order needs no code', async () => {
    expect((await place('01000000101', 1)).statusCode).toBe(201);
  });
  it('a large order is refused without proof, and nothing is stored', async () => {
    const before = await Order.countDocuments({});
    const r = await place('01000000102', 3);
    expect(r.statusCode).toBe(403); expect(r.json().error).toBe('otp_required');
    expect(await Order.countDocuments({})).toBe(before);
  });
  it('a proof for another phone, another purpose, or reused is refused; a good one works once', async () => {
    const mk = async (ph: string, purpose: any) => { const id = 777000 + Math.floor(Math.random() * 99999); await OtpCode.create({ id, phone: ph, code_hash: 'x', channel: 'email', exp: 9999999999, created: 1, used: 1 }); return issueProof(process.env.TOKEN_SECRET!, ph, purpose, id); };
    expect((await place('01000000103', 3, { phone_proof: await mk('01000000199', 'order') })).statusCode).toBe(403);
    expect((await place('01000000103', 3, { phone_proof: await mk('01000000103', 'login') })).statusCode).toBe(403);
    const good = await mk('01000000103', 'order');
    expect((await place('01000000103', 3, { phone_proof: good })).statusCode).toBe(201);
    expect((await place('01000000103', 3, { phone_proof: good, device_id: 'x2' })).statusCode).not.toBe(201);
  });
});
