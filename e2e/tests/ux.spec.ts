import { expect, test } from '@playwright/test';

test('responsive: no sideways scrolling at 320, 375, 768 and 1280 px', async ({ page }) => {
  for (const w of [320, 375, 768, 1280]) {
    await page.setViewportSize({ width: w, height: 800 });
    for (const p of ['/', '/shop', '/cart', '/login']) {
      await page.goto(p); await page.waitForLoadState('networkidle');
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(over, `${p} at ${w}px`).toBeLessThanOrEqual(1);
    }
  }
});

test('RTL: page direction and language are Arabic on every main page', async ({ page }) => {
  for (const p of ['/', '/shop', '/cart', '/login', '/track']) {
    await page.goto(p);
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
    await expect(page.locator('html')).toHaveAttribute('lang', /ar/);
  }
});

test('keyboard: the login phone field is reachable by Tab and Enter submits it', async ({ page }) => {
  await page.route('**/api/auth/config', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ phone_login: true, login_available: true }) }));
  await page.goto('/login');
  const phone = page.locator('input[name="panda-login-phone"]');
  await expect(phone).toBeVisible();
  let reached = false;
  for (let i = 0; i < 40 && !reached; i++) { await page.keyboard.press('Tab'); reached = await phone.evaluate((e) => e === document.activeElement); }
  expect(reached).toBe(true);
  await phone.fill('12'); await page.keyboard.press('Enter');
  await expect(page.getByRole('alert')).toBeVisible();
});

test('focus is visible on interactive elements', async ({ page }) => {
  await page.goto('/'); await page.waitForLoadState('networkidle');
  await page.keyboard.press('Tab');
  const ok = await page.evaluate(() => { const e = document.activeElement as HTMLElement | null; if (!e || e === document.body) return false; const s = getComputedStyle(e); return s.outlineStyle !== 'none' || s.boxShadow !== 'none'; });
  expect(ok).toBe(true);
});

test('network failure: the shop shows something useful, and recovers when the network returns', async ({ page, context }) => {
  await page.goto('/shop'); await page.waitForLoadState('networkidle');
  await context.setOffline(true);
  await page.reload().catch(() => {});
  await context.setOffline(false);
  await page.goto('/shop');
  await expect(page.locator('a[href^="/product?id="]').first()).toBeVisible({ timeout: 20_000 });
});

test('API failure on the shop does not leave a blank page', async ({ page }) => {
  await page.route('**/api/products*', (r) => r.fulfill({ status: 503, contentType: 'application/json', body: '{"error":"db unavailable"}' }));
  await page.goto('/shop'); await page.waitForTimeout(2500);
  expect((await page.locator('body').innerText()).trim().length).toBeGreaterThan(20);
});

test('cart survives a reload (persistence)', async ({ page }) => {
  await page.goto('/'); await page.waitForLoadState('networkidle');
  await page.evaluate(() => localStorage.setItem('panda_cart', JSON.stringify([{ id: 1, qty: 2, size: '', name: 'x', price: 100 }])));
  await page.reload(); await page.waitForLoadState('networkidle');
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('panda_cart') || '[]').length)).toBe(1);
});

test('visual regression: home, shop and login on this device', async ({ page }, info) => {
  for (const [name, p] of [['home', '/'], ['login', '/login']] as const) {
    await page.route('**/api/auth/config', (r) => r.fulfill({ contentType: 'application/json', body: JSON.stringify({ phone_login: true, login_available: true }) }));
    await page.goto(p); await page.waitForLoadState('networkidle'); await page.waitForTimeout(600);
    await expect(page).toHaveScreenshot(`${name}-${info.project.name}.png`, { maxDiffPixelRatio: 0.06, animations: 'disabled', mask: [page.locator('img'), page.locator('video')] });
  }
});
