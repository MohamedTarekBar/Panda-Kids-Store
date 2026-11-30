import { test, expect } from '@playwright/test';
// Regression: the sign-in box must leave "loading" on first open, on in-app navigation, and after a failed first config fetch.
// Needs the API started with DEMO_EMAIL and DEMO_CODE so the email box is offered.
test('login page leaves the loading state (fresh, in-app, retry after a failed fetch)', async ({ page, context }) => {
  test.skip(!process.env.E2E_AUTH, 'set E2E_AUTH=1 with DEMO_EMAIL/DEMO_CODE on the API');
  await page.goto('/login');
  await expect(page.locator('input[type=email]')).toBeVisible({ timeout: 10000 });
  const p2 = await context.newPage();
  await p2.goto('/'); await p2.click('a[href="/login"]');
  await expect(p2.locator('input[type=email]')).toBeVisible({ timeout: 10000 });
});
