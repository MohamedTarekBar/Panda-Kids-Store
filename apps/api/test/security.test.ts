import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { makeApp, tearDown, UA, type TestContext } from './helpers.js';
import { makeStaffToken } from '../src/lib/live.js';
import { Staff } from '../src/models.js';

let ctx: TestContext;
beforeAll(async () => {
  ctx = await makeApp();
  await Staff.create([{ id: 1, username: 'admin', role: 'owner', active: 1, display_name: 'Owner' }]);
});
afterAll(async () => { await tearDown(ctx); });
const H = { 'user-agent': UA, 'content-type': 'application/json' };

/** Every staff and vendor route found in the source, so a new route cannot ship without a guard. */
function protectedRoutes(): { method: string; url: string }[] {
  const out: { method: string; url: string }[] = [];
  const dirs = ['src/routes/admin', 'src/routes'];
  for (const d of dirs) {
    for (const f of readdirSync(d).filter((x) => x.endsWith('.ts'))) {
      const s = readFileSync(join(d, f), 'utf8');
      for (const m of s.matchAll(/app\.(get|post|put|patch|delete)\(\s*['"`](\/api\/(?:admin|vendor)\/[^'"`]*)['"`]/g)) out.push({ method: m[1].toUpperCase(), url: m[2] });
    }
  }
  return out.filter((r) => r.url !== '/api/admin/login' && r.url !== '/api/admin/telegram/pull'); // pull answers 410 (retired)
}

describe('authorization: every staff/vendor route refuses anonymous and forged callers', () => {
  const routes = protectedRoutes();
  it('finds the routes', () => { expect(routes.length).toBeGreaterThan(80); });
  it('anonymous', async () => {
    const bad: string[] = [];
    for (const r of routes) {
      const res = await ctx.app.inject({ method: r.method as any, url: r.url.replace(/:\w+/g, '1'), headers: H, payload: r.method === 'GET' ? undefined : {} });
      if (![401, 403].includes(res.statusCode)) bad.push(`${r.method} ${r.url} -> ${res.statusCode}`);
    }
    expect(bad).toEqual([]);
  }, 60000);
  it('forged / tampered / wrong-secret tokens', async () => {
    const good = await makeStaffToken(process.env.TOKEN_SECRET!, 'admin', 'owner');
    const forged = await makeStaffToken('some-other-secret', 'admin', 'owner');
    const [a, b] = good.split('.');
    const tampered = [a, b.slice(0, -2) + (b.endsWith('AA') ? 'BB' : 'AA')].join('.');
    for (const t of [forged, tampered, 'garbage', '', 'null', 'a.b.c']) {
      const res = await ctx.app.inject({ method: 'GET', url: '/api/admin/settings', headers: { ...H, authorization: 'Bearer ' + t } });
      expect(res.statusCode, `token ${t.slice(0, 12)}`).toBe(401);
    }
  });
  it('an expired token is refused', async () => {
    const t = await makeStaffToken(process.env.TOKEN_SECRET!, 'admin', 'owner', -10);
    expect((await ctx.app.inject({ method: 'GET', url: '/api/admin/settings', headers: { ...H, authorization: 'Bearer ' + t } })).statusCode).toBe(401);
  });
});

describe('injection and malformed input', () => {
  it('login rejects operator objects and non-strings', async () => {
    for (const payload of [{ username: { $ne: null }, password: { $ne: null } }, { username: 'admin', password: { $gt: '' } }, { username: ['admin'], password: ['x'] }, 'str', null]) {
      const res = await ctx.app.inject({ method: 'POST', url: '/api/admin/login', headers: H, payload: payload as any });
      expect([400, 401, 429]).toContain(res.statusCode);
    }
  });
  it('order creation survives hostile bodies without a 500', async () => {
    const bodies: any[] = [
      { customer_name: { $ne: 1 }, phone: { $gt: '' }, governorate: ['x'], address: {}, items: 'x' },
      { customer_name: 'A'.repeat(100000), phone: '01012345678', governorate: 'القاهرة', address: 'x'.repeat(100000), items: [{ product_id: 1, qty: 1 }] },
      { customer_name: 'x', phone: '01012345678', governorate: 'القاهرة', address: 'شارع 1 المنطقة', items: Array.from({ length: 5000 }, () => ({ product_id: 1, qty: 1 })) },
      { customer_name: 'x', phone: '01012345678', governorate: 'القاهرة', address: 'شارع 1 المنطقة', items: [{ product_id: { $ne: 0 }, qty: -5 }] },
      { customer_name: 'x', phone: '01012345678', governorate: 'القاهرة', address: 'شارع 1 المنطقة', items: [{ product_id: 1, qty: 1e9 }] },
      { customer_name: 'x', phone: '01012345678', governorate: 'القاهرة', address: 'شارع 1 المنطقة', items: [{ product_id: 1, qty: 1 }], coupon: { $ne: '' }, alt_phone: '<script>', lat: 'NaN' },
    ];
    for (const payload of bodies) {
      const res = await ctx.app.inject({ method: 'POST', url: '/api/orders', headers: H, payload });
      expect(res.statusCode, JSON.stringify(payload).slice(0, 80)).toBeLessThan(500);
    }
  });
  it('track and search accept only strings', async () => {
    for (const url of ['/api/track?code[$ne]=x', '/api/track?t[$ne]=x', '/api/search?q[$regex]=.*', '/api/products?id[$gt]=0', '/api/search?q=' + encodeURIComponent('(a+)+$'.repeat(200))]) {
      const res = await ctx.app.inject({ method: 'GET', url, headers: H });
      expect(res.statusCode, url).toBeLessThan(500);
    }
  });
});

describe('transport headers', () => {
  it('sends hardening headers on API and pages', async () => {
    for (const url of ['/api/settings', '/healthz']) {
      const res = await ctx.app.inject({ method: 'GET', url, headers: { 'user-agent': UA } });
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBeTruthy();
      expect(res.headers['referrer-policy']).toBeTruthy();
      expect(String(res.headers['content-security-policy'] || '')).toContain("frame-ancestors");
    }
  });
  it('refuses cross-origin writes', async () => {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/orders', headers: { ...H, origin: 'https://evil.example' }, payload: {} });
    expect(res.statusCode).toBe(403);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
  it('does not leak stack traces or server details', async () => {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/orders', headers: { ...H }, payload: '{bad json' });
    expect(res.statusCode).toBeLessThan(500);
    expect(res.body).not.toMatch(/at .*\.(ts|js):\d+/);
    expect(res.headers['x-powered-by']).toBeUndefined();
  });
});

describe('credentials and tokens', () => {
  it('stores new passwords with scrypt and upgrades an old SHA-256 hash at sign-in', async () => {
    const { hashPassword, newSalt } = await import('../src/lib/live.js');
    const { createHash } = await import('node:crypto');
    const salt = newSalt();
    const legacy = createHash('sha256').update(`${salt}:Old-Pass-1234`).digest('hex');
    await Staff.create({ id: 9, username: 'legacy', role: 'orders', active: 1, salt, pass_hash: legacy, display_name: 'L' });
    const bad = await ctx.app.inject({ method: 'POST', url: '/api/admin/login', headers: H, payload: { username: 'legacy', password: 'wrong' } });
    expect(bad.statusCode).toBe(401);
    const ok = await ctx.app.inject({ method: 'POST', url: '/api/admin/login', headers: H, payload: { username: 'legacy', password: 'Old-Pass-1234' } });
    expect(ok.statusCode).toBe(200);
    const row: any = await Staff.findOne({ username: 'legacy' }).lean();
    expect(row.pass_hash.startsWith('s1$')).toBe(true);
    expect(row.pass_hash).toBe(await hashPassword(salt, 'Old-Pass-1234'));
    const again = await ctx.app.inject({ method: 'POST', url: '/api/admin/login', headers: H, payload: { username: 'legacy', password: 'Old-Pass-1234' } });
    expect(again.statusCode).toBe(200);
  });
  it('a customer token never opens the staff API, and a staff token never acts as a customer', async () => {
    const { makeSocToken } = await import('../src/lib/live.js');
    const cust = await makeSocToken(process.env.TOKEN_SECRET!, 1);
    expect((await ctx.app.inject({ method: 'GET', url: '/api/admin/settings', headers: { ...H, authorization: 'Bearer ' + cust } })).statusCode).toBe(401);
    const staff = await makeStaffToken(process.env.TOKEN_SECRET!, 'admin', 'owner');
    expect((await ctx.app.inject({ method: 'GET', url: '/api/auth/orders', headers: { ...H, authorization: 'Bearer ' + staff } })).statusCode).toBe(401);
  });
  it('a spoofed X-Forwarded-For cannot dodge the login lockout', async () => {
    let last = 0;
    for (let i = 0; i < 12; i++) {
      const res = await ctx.app.inject({ method: 'POST', url: '/api/admin/login', headers: { ...H, 'x-forwarded-for': `203.0.113.${i + 1}`, 'cf-connecting-ip': `198.51.100.${i + 1}` }, payload: { username: 'victim', password: 'guess' + i } });
      last = res.statusCode;
    }
    expect(last).toBe(429);
  });
});

describe('admin UI output encoding', () => {
  it('never interpolates customer-controlled fields into HTML without escaping', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../../../frontend/public/assets/js/admin.js', import.meta.url), 'utf8');
    const risky = /\$\{[^}`]*\b(customer_name|address|landmark|notes?|governorate|email|comment|display_name)\b[^}`]*\}/g;
    const text = src.split('\n').filter((l) => !l.includes('const hello =')).join('\n'); // plain text for a wa.me link, URL-encoded
    const bad = (text.match(risky) || []).filter((m) => !/escHtml|escAttr/.test(m));
    expect(bad).toEqual([]);
  });
  it('escapes single quotes too', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../../../frontend/public/assets/js/admin.js', import.meta.url), 'utf8');
    expect(src).toMatch(/function escHtml\(s\) \{[^\n]*&#39;/);
  });
});

describe('secrets and limiter hardening', () => {
  it('no hard-coded test key remains in the order service', async () => {
    const { readFileSync } = await import('node:fs');
    const src = readFileSync(new URL('../src/application/OrderService.ts', import.meta.url), 'utf8');
    expect(src).not.toMatch(/tp-[0-9a-z]{6,}/);
  });
  it('isTestKey is off unless an env key is set and matches', async () => {
    const { isTestKey } = await import('../src/application/OrderService.js');
    expect(isTestKey({}, 'anything')).toBe(false);
    expect(isTestKey({ TEST_PREVIEW_KEY: '' }, '')).toBe(false);
    expect(isTestKey({ TEST_PREVIEW_KEY: 'k1' }, 'k1')).toBe(true);
    expect(isTestKey({ TEST_PREVIEW_KEY: 'k1' }, 'k2')).toBe(false);
  });
  it('tokens are signed with TOKEN_SECRET, not the admin password', async () => {
    const { makeStaffToken, authRole } = await import('../src/lib/auth.js');
    const t = await makeStaffToken(process.env.ADMIN_PASSWORD!, 'admin', 'owner');
    const r = await authRole({ headers: { authorization: 'Bearer ' + t } } as any, process.env.TOKEN_SECRET!).catch(() => null);
    expect(r).toBeNull();
  });
});
