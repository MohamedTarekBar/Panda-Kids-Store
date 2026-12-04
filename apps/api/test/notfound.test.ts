import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { makeApp, tearDown, UA, type TestContext } from './helpers.js';
import { SPA_ROUTES } from '../src/lib/spa-routes.js';

let ctx: TestContext;
beforeAll(async () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'dist-'));
  fs.writeFileSync(path.join(d, 'index.html'), '<html>store</html>'); fs.writeFileSync(path.join(d, 'admin.html'), '<html>panel</html>');
  fs.writeFileSync(path.join(d, '.env'), 'SECRET=should-never-be-served');
  process.env.FRONTEND_DIST = d; process.env.PANEL_HOST = 'cpandapanel.example.test';
  ctx = await makeApp();
});
afterAll(async () => { delete process.env.PANEL_HOST; delete process.env.FRONTEND_DIST; await tearDown(ctx); });
const get = (url: string, host = 'www.example.test') => ctx.app.inject({ method: 'GET', url, headers: { 'user-agent': UA, host } });

const PROBES = ['/wp-admin', '/wp-admin/setup.php', '/wp-login.php', '/xmlrpc.php', '/.env', '/.git/config', '/.git/HEAD', '/phpmyadmin/', '/phpMyAdmin/index.php',
  '/cgi-bin/test', '/vendor/phpunit/x', '/backup.sql', '/db.zip', '/config.yml', '/a/.htaccess', '/api/nope', '/api/admin-nope/x', '/admin', '/admin/', '/admin.html'];

describe('probed and unknown paths', () => {
  it('all answer the same bare 404 with no hint that anything exists', async () => {
    const seen = new Set<string>();
    for (const u of PROBES) {
      const r = await get(u);
      expect(r.statusCode, u).toBe(404);
      expect(r.body, u).toBe('Not Found');
      seen.add(`${r.headers['content-type']}|${r.headers['cache-control']}`);
      expect(r.headers['x-robots-tag'], u).toBeUndefined();
    }
    expect(seen.size).toBe(1);
  });
  it('never serves a dotfile that exists in the build folder', async () => {
    const r = await get('/.env');
    expect(r.statusCode).toBe(404); expect(r.body).not.toContain('SECRET');
  });
  it('a missing file with an extension is the bare 404, not the storefront', async () => {
    const r = await get('/assets/missing.js'); expect(r.statusCode).toBe(404); expect(r.body).toBe('Not Found');
  });
  it('an unknown page renders the Angular app (branded 404) with a real 404 status and noindex', async () => {
    const r = await get('/no-such-page');
    expect(r.statusCode).toBe(404); expect(r.body).toContain('store'); expect(r.headers['x-robots-tag']).toContain('noindex');
  });
  it('real pages stay 200 and indexable', async () => {
    for (const u of ['/', '/shop', '/cart', '/faq', '/about', '/track/']) {
      const r = await get(u); expect(r.statusCode, u).toBe(200); expect(r.headers['x-robots-tag'], u).toBeUndefined();
    }
  });
  it('on the panel host /admin is not a hint either, and the panel still opens at /', async () => {
    expect((await get('/wp-login.php', 'cpandapanel.example.test')).body).toBe('Not Found');
    expect((await get('/', 'cpandapanel.example.test')).body).toContain('panel');
  });
});

describe('SPA route list', () => {
  it('matches the Angular router', () => {
    const src = fs.readFileSync(path.join(__dirname, '../../../frontend/src/app/app.routes.ts'), 'utf8');
    const paths = new Set<string>();
    for (const m of src.matchAll(/\{ path: '([^'*]*)'/g)) paths.add(m[1]);
    for (const m of src.matchAll(/(?:staticRoute|seo)\('([^']*)'/g)) paths.add(m[1]);
    expect([...paths].sort()).toEqual([...SPA_ROUTES].sort());
  });
  it('is mirrored in the Cloudflare Pages worker', () => {
    const w = fs.readFileSync(path.join(__dirname, '../../../deploy/cloudflare-pages/_worker.js'), 'utf8');
    const m = /const SPA_ROUTES = \[([^\]]*)\]/.exec(w)!;
    const list = [...m[1].matchAll(/'([^']*)'/g)].map((x) => x[1]).filter((x) => x !== 'admin');
    expect(list.sort()).toEqual([...SPA_ROUTES].sort());
  });
});
