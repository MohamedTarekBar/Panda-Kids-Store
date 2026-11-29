import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeApp, tearDown, type TestContext } from './helpers.js';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await makeApp();
});
afterAll(async () => {
  await tearDown(ctx);
});

describe('auth', () => {
  it('registers, logs in and serves /me', async () => {
    const reg = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { name: 'محمد طارق', phone: '01012345678', password: 'secret1234' },
    });
    expect(reg.statusCode).toBe(201);
    const { token, user } = reg.json();
    expect(token).toBeTruthy();
    expect(user.role).toBe('customer');

    const me = await ctx.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: { authorization: `Bearer ${token}` } });
    expect(me.statusCode).toBe(200);
    expect(me.json().user.phone).toBe('01012345678');

    const login = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { phone: '01012345678', password: 'secret1234' },
    });
    expect(login.statusCode).toBe(200);
  });

  it('rejects duplicate phone, bad password and invalid phone format', async () => {
    const dup = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { name: 'محمد طارق', phone: '01012345678', password: 'secret1234' },
    });
    expect(dup.statusCode).toBe(409);

    const bad = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/login',
      payload: { phone: '01012345678', password: 'wrong-password' },
    });
    expect(bad.statusCode).toBe(401);

    const badPhone = await ctx.app.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: { name: 'X Y', phone: '12345', password: 'secret1234' },
    });
    expect(badPhone.statusCode).toBe(400);
  });

  it('rejects invalid config at boot (config validation)', async () => {
    const { loadConfig } = await import('../src/config.js');
    expect(() => loadConfig({ NODE_ENV: 'production', JWT_SECRET: 'dev-only-secret-0123456789', MONGODB_URI: 'mongodb://x' })).toThrow(/Invalid configuration/);
    expect(() => loadConfig({ PORT: 'not-a-number', MONGODB_URI: 'mongodb://x' })).toThrow(/Invalid configuration/);
  });
});
