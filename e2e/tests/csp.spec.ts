import { expect, test } from '@playwright/test';

// The storefront policy has no 'unsafe-inline' for scripts: no page may trigger a CSP violation.
test('no CSP violations on main pages; script-src has hashes, not unsafe-inline', async ({ page, request }) => {
  const bad: string[] = [];
  page.on('console', (m) => { if (/content security policy/i.test(m.text())) bad.push(m.text().slice(0, 160)); });
  page.on('pageerror', (e) => bad.push(e.message));
  const csp = (await request.get('/')).headers()['content-security-policy'] || '';
  const script = csp.split(';').find((d) => d.trim().startsWith('script-src')) || '';
  expect(script).not.toContain("'unsafe-inline'");
  expect(script).toContain("'sha256-");
  for (const p of ['/', '/shop', '/cart', '/login', '/track', '/contact', '/faq']) { await page.goto(p); await page.waitForLoadState('networkidle'); }
  expect(bad).toEqual([]);
});
test('admin page keeps working (its own policy)', async ({ page }) => {
  const bad: string[] = [];
  page.on('console', (m) => { if (/content security policy/i.test(m.text())) bad.push(m.text().slice(0, 160)); });
  await page.goto('/admin'); await page.waitForLoadState('networkidle');
  expect(bad).toEqual([]);
});
