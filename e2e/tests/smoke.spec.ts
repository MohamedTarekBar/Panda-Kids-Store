import { expect, test } from '@playwright/test';

test('storefront loads in Arabic RTL with products', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('a[href^="/product?id="]').first()).toBeVisible({ timeout: 20_000 });
  expect(errors).toEqual([]);
});

test('every main route renders without script errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  for (const route of ['/', '/cart', '/checkout', '/account', '/track', '/shipping', '/contact']) {
    await page.goto(route);
    await expect(page.locator('body')).not.toBeEmpty();
  }
  expect(errors).toEqual([]);
});

test('product page opens from the catalogue', async ({ page }) => {
  await page.goto('/');
  const link = page.locator('a[href^="/product?id="]').first();
  await link.waitFor({ timeout: 20_000 });
  await link.click();
  await expect(page).toHaveURL(/\/product\?id=/);
  await expect(page.locator('h1').first()).toBeVisible();
});

test('API: catalogue, order validation and docs', async ({ request }) => {
  const ua = { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1' };
  const products = await request.get('/api/products', { headers: ua });
  expect(products.ok()).toBeTruthy();
  expect((await products.json()).products.length).toBeGreaterThan(0);
  const bad = await request.post('/api/orders', { headers: ua, data: { items: [] } });
  expect(bad.status()).toBe(400);
  expect((await request.get('/api/openapi.json')).ok()).toBeTruthy();
  expect((await request.get('/readyz')).ok()).toBeTruthy();
});

test('admin rejects a wrong password and the console loads', async ({ page, request }) => {
  const r = await request.post('/api/admin/login', { data: { username: 'admin', password: 'definitely-wrong-password' } });
  expect(r.status()).toBe(401);
  await page.goto('/admin');
  await expect(page.locator('input[type="password"]').first()).toBeVisible({ timeout: 15_000 });
});

test('a COD order with synthetic data can be placed and tracked', async ({ request }) => {
  const ua = { 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1' };
  const list = (await (await request.get('/api/products', { headers: ua })).json()).products;
  const p = list.find((x: any) => (x.variants?.length ? x.variants.some((v: any) => v.stock > 0) : x.stock > 0)) || list[0];
  const v = p.variants?.find((x: any) => x.stock > 0);
  const res = await request.post('/api/orders', {
    headers: ua,
    data: { customer_name: 'e2e synthetic', phone: '0100' + String(Date.now()).slice(-7), governorate: 'القاهرة', address: 'e2e test address 1', items: [{ product_id: p.id, variant_id: v?.id, qty: 1 }], payment_method: 'cod', device_id: 'e2e-' + Date.now(), t: 99999 },
  });
  expect(res.status()).toBe(201);
  const o = await res.json();
  expect(o.code).toMatch(/^P-\d{8}-\d{4}$/);
  const t = await request.get(`/api/track?t=${o.track_token}`, { headers: ua });
  expect(t.ok()).toBeTruthy();
});
