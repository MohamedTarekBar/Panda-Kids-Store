import { chromium } from 'playwright';

const base = 'http://localhost:5173';
const b = await chromium.launch();

async function run(name, viewport, isMobile) {
  const ctx = await b.newContext({ viewport, isMobile, deviceScaleFactor: 2, locale: 'ar-EG' });
  const p = await ctx.newPage();
  const errs = [];
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto(base + '/admin2', { waitUntil: 'networkidle' });
  await p.fill('input[autocomplete="username"]', 'admin');
  await p.fill('input[type="password"]', 'dev-admin-password');
  await p.click('button[type="submit"]');
  await p.waitForSelector('.adm-side nav button', { state: 'attached', timeout: 15000 });
  if (isMobile) { await p.click('.adm-burger'); await p.waitForTimeout(300); }
  await p.waitForTimeout(500);
  await p.locator('.adm-side nav button', { hasText: 'الطلبات' }).first().click();
  await p.waitForSelector('.ocard', { timeout: 15000 });
  await p.waitForTimeout(1200);
  await p.screenshot({ path: `/downloads/admin-orders-${name}.png` });
  if (isMobile) { await p.click('.adm-burger'); await p.waitForTimeout(400); await p.screenshot({ path: `/downloads/admin-menu-${name}.png` }); await p.click('.adm-burger'); await p.waitForTimeout(300); }
  await p.locator('.ocard .oc-f button', { hasText: 'السجل والملاحظات' }).first().click();
  await p.waitForTimeout(1200);
  await p.screenshot({ path: `/downloads/admin-orders-${name}-detail.png` });
  console.log(name, 'cards:', await p.locator('.ocard').count(), 'errors:', errs.length, errs.slice(0, 3));
  await ctx.close();
}

await run('desktop', { width: 1440, height: 1000 }, false);
await run('mobile', { width: 390, height: 844 }, true);
await b.close();
