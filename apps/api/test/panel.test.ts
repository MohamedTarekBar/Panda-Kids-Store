import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { makeApp, tearDown, UA, type TestContext } from './helpers.js';

let ctx: TestContext;
beforeAll(async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dist-'));
  fs.writeFileSync(path.join(d, 'index.html'), '<html>store</html>'); fs.writeFileSync(path.join(d, 'admin.html'), '<html>panel</html>');
  process.env.FRONTEND_DIST = d; process.env.PANEL_HOST = 'cpandapanel.example.test';
  ctx = await makeApp();
});
afterAll(async () => { delete process.env.PANEL_HOST; delete process.env.FRONTEND_DIST; await tearDown(ctx); });
const get = (url: string, host: string) => ctx.app.inject({ method: 'GET', url, headers: { 'user-agent': UA, host } });

describe('dedicated admin host', () => {
  it('serves the panel at / on the panel host with noindex and a disallow-all robots.txt', async () => {
    const r = await get('/', 'cpandapanel.example.test');
    expect(r.body).toContain('panel'); expect(r.headers['x-robots-tag']).toContain('noindex');
    expect((await get('/robots.txt', 'cpandapanel.example.test')).body).toContain('Disallow: /');
  });
  it('404s /admin, /admin/ and /admin.html on every other host, and / is the storefront there', async () => {
    for (const u of ['/admin', '/admin/', '/admin.html']) expect((await get(u, 'www.example.test')).statusCode).toBe(404);
    expect((await get('/', 'www.example.test')).body).toContain('store');
  });
});
