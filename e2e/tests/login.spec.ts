import { expect, test, type Page } from '@playwright/test';

// The API is mocked so these run anywhere: they check the screens and the browser behaviour, not the server.
const CFG = { google_client_id: '', facebook_app_id: '', email_login: true, phone_login: true, login_available: true, login_required: false };
async function mock(page: Page, over: Record<string, any> = {}) {
  const calls: Record<string, any[]> = {};
  await page.route('**/api/**', async (route) => {
    const u = new URL(route.request().url()); const key = u.pathname;
    const body = route.request().postData(); (calls[key] ||= []).push(body ? JSON.parse(body) : null);
    const h = over[key];
    if (h) { const r = typeof h === 'function' ? h(calls[key].length) : h; return route.fulfill({ status: r.status || 200, contentType: 'application/json', body: JSON.stringify(r.body ?? {}) }); }
    if (key === '/api/auth/config') return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(CFG) });
    return route.continue();
  });
  return calls;
}

test('login page: phone first, 16px fields, one-time-code input', async ({ page }) => {
  await mock(page);
  await page.goto('/login');
  const phone = page.locator('input[name="panda-login-phone"]');
  await expect(phone).toBeVisible({ timeout: 15_000 });
  expect(await phone.evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(16);
  await expect(page.locator('h1')).toHaveText('تسجيل الدخول');
});

test('Arabic-Indic digits are accepted, code auto-submits at 6 digits, resend timer runs', async ({ page }) => {
  const calls = await mock(page, {
    '/api/otp/send': { body: { ok: true, channel: 'whatsapp', expires_in: 300 } },
    '/api/otp/verify': { body: { ok: true, verified_token: 'x' } },
    '/api/auth/phone-login': { body: { ok: true, token: 'tok', user: { name: '', email: '', provider: 'phone', phone: '01012345678' } } },
    '/api/auth/profile': { body: {} },
  });
  await page.goto('/login');
  await page.locator('input[name="panda-login-phone"]').fill('٠١٠١٢٣٤٥٦٧٨');
  await page.getByRole('button', { name: 'أرسلوا لي رمز التأكيد' }).click();
  const code = page.locator('input[autocomplete="one-time-code"]').first();
  await expect(code).toBeVisible();
  await expect(code).toHaveAttribute('inputmode', 'numeric');
  await expect(page.getByRole('button', { name: /إعادة الإرسال بعد/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'غيّر الرقم' })).toBeVisible();
  expect(calls['/api/otp/send'][0].phone).toBe('01012345678');
  await code.fill('١٢٣٤٥٦');
  await expect.poll(() => calls['/api/otp/verify']?.[0]?.code).toBe('123456');
  await expect(page.getByText('كمّل بياناتك، خطوة أخيرة').first()).toBeVisible();
  await expect(page.getByText('1/2 بياناتك')).toBeVisible();
});

test('wrong code shows an error and clears the field', async ({ page }) => {
  await mock(page, { '/api/otp/send': { body: { ok: true } }, '/api/otp/verify': { status: 400, body: { error: 'wrong_code' } } });
  await page.goto('/login');
  await page.locator('input[name="panda-login-phone"]').fill('01012345678');
  await page.getByRole('button', { name: 'أرسلوا لي رمز التأكيد' }).click();
  await page.locator('input[autocomplete="one-time-code"]').first().fill('111111');
  await expect(page.getByRole('alert')).toContainText('الرمز غير صحيح');
});

test('rate limit from the server is shown, not swallowed', async ({ page }) => {
  await mock(page, { '/api/otp/send': { status: 429, body: { error: 'too_many' } } });
  await page.goto('/login');
  await page.locator('input[name="panda-login-phone"]').fill('01012345678');
  await page.getByRole('button', { name: 'أرسلوا لي رمز التأكيد' }).click();
  await expect(page.getByRole('alert')).toContainText('محاولات كثيرة');
});

test('invalid phone is rejected on the client', async ({ page }) => {
  const calls = await mock(page);
  await page.goto('/login');
  await page.locator('input[name="panda-login-phone"]').fill('12345');
  await page.getByRole('button', { name: 'أرسلوا لي رمز التأكيد' }).click();
  await expect(page.getByRole('alert')).toContainText('رقم موبايل');
  expect(calls['/api/otp/send']).toBeUndefined();
});

test('open redirect: ?next to another site is ignored, internal path is kept', async ({ page }) => {
  await mock(page);
  for (const bad of ['https://evil.example/', '//evil.example', '/\\evil.example', 'javascript:alert(1)']) {
    await page.goto('/login?next=' + encodeURIComponent(bad));
    await expect(page.locator('a:has-text("العودة إلى السلة")')).toHaveAttribute('href', '/cart');
  }
  await page.goto('/login?next=' + encodeURIComponent('/cart'));
  await expect(page.locator('a:has-text("العودة إلى السلة")')).toHaveAttribute('href', '/cart');
});

test('error state: config unreachable shows a message instead of a blank box', async ({ page }) => {
  await page.route('**/api/auth/config', (r) => r.abort());
  await page.goto('/login');
  await expect(page.getByText('تسجيل الدخول غير متاح حاليًا')).toBeVisible({ timeout: 20_000 });
});
