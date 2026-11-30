import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, tearDown, UA, type TestContext } from './helpers.js';
import { makeSocToken, mac } from '../src/lib/auth.js';
import { SocialUser } from '../src/models.js';

let ctx: TestContext; const S = () => process.env.TOKEN_SECRET!;
beforeAll(async () => { ctx = await makeApp(); await SocialUser.create({ id: 100, provider: 'email', sub: 'a@b.co', email: 'a@b.co', name: 'A' }); });
afterAll(async () => { await tearDown(ctx); });
const call = (method: 'GET' | 'POST', url: string, token?: string, payload?: any) => ctx.app.inject({ method, url, payload, headers: { 'user-agent': UA, 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) } });

describe('customer sessions', () => {
  it('tokens expire in 30 days or less', async () => {
    const t = await makeSocToken(S(), 100); const exp = Number(t.split('.')[1]);
    expect(exp - Date.now() / 1000).toBeLessThanOrEqual(30 * 86400 + 5);
  });
  it('logout revokes every earlier token (token_version)', async () => {
    const t1 = await makeSocToken(S(), 100), t2 = await makeSocToken(S(), 100);
    expect((await call('GET', '/api/auth/me', t1)).statusCode).toBe(200);
    expect((await call('POST', '/api/auth/logout', t1)).statusCode).toBe(200);
    expect((await call('GET', '/api/auth/me', t1)).statusCode).toBe(401);
    expect((await call('GET', '/api/auth/me', t2)).statusCode).toBe(401);
    expect((await call('GET', '/api/auth/me', await makeSocToken(S(), 100))).statusCode).toBe(200);
  });
  it('old 3-part tokens and tampered versions are rejected', async () => {
    const exp = Math.floor(Date.now() / 1000) + 600;
    const old = `100.${exp}.${await mac(S(), 'customer', `100|${exp}`)}`;
    expect((await call('GET', '/api/auth/me', old)).statusCode).toBe(401);
    const t = (await makeSocToken(S(), 100)).split('.'); t[2] = String(Number(t[2]) + 1);
    expect((await call('GET', '/api/auth/me', t.join('.'))).statusCode).toBe(401);
  });
});

describe('phone login', () => {
  it('needs a proof from /api/otp/verify', async () => {
    expect((await call('POST', '/api/auth/phone-login', undefined, { verified_token: '01012345678.9999999999.bad' })).statusCode).toBe(400);
    expect((await call('POST', '/api/auth/phone-login', undefined, {})).statusCode).toBe(400);
  });
  it('a valid proof signs the phone in and marks it verified; an expired proof is refused', async () => {
    const exp = Math.floor(Date.now() / 1000) + 600;
    const proof = `01012345678.${exp}.${await mac(S(), 'ptok', `01012345678|${exp}`)}`;
    const r = await call('POST', '/api/auth/phone-login', undefined, { verified_token: proof });
    expect(r.statusCode).toBe(200); expect(r.json().user.provider).toBe('phone');
    expect((await call('GET', '/api/auth/me', r.json().token)).statusCode).toBe(200);
    expect((await SocialUser.findOne({ sub: '01012345678' }).lean() as any).phone_verified).toBe(1);
    const e = Math.floor(Date.now() / 1000) - 5;
    const old = `01012345678.${e}.${await mac(S(), 'ptok', `01012345678|${e}`)}`;
    expect((await call('POST', '/api/auth/phone-login', undefined, { verified_token: old })).statusCode).toBe(400);
  });
});
