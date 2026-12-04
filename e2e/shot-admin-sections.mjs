import { chromium } from 'playwright';

const b = await chromium.launch();
const ctx = await b.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1.5, locale: 'ar-EG' });
const p = await ctx.newPage();
const errs = [];
p.on('pageerror', (e) => errs.push(String(e).slice(0, 200)));
await p.goto('http://localhost:5173/admin2', { waitUntil: 'networkidle' });
await p.fill('input[autocomplete="username"]', 'admin');
await p.fill('input[type="password"]', 'dev-admin-password');
await p.click('button[type="submit"]');
await p.waitForSelector('.adm-side nav button', { state: 'attached', timeout: 15000 });

const tabs = [['المخزون', 'inventory'], ['الشحن والمناطق', 'shipping'], ['الكوبونات', 'coupons'], ['العملاء', 'customers'], ['الفريق', 'staff'], ['الشكاوى والطلبات', 'requests']];
for (const [label, file] of tabs) {
  await p.locator('.adm-side nav button', { hasText: label }).first().click();
  await p.waitForTimeout(1600);
  await p.screenshot({ path: `/downloads/admin-${file}.png` });
  console.log(file, 'ok');
}
console.log('pageerrors', errs.length, errs.slice(0, 4));
await b.close();
