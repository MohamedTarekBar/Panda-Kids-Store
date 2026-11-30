import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

// axe-core, WCAG 2.2 AA rule set. Serious and critical problems fail the run.
const PAGES = ['/', '/shop', '/cart', '/login', '/track', '/contact'];
for (const path of PAGES) {
  test(`accessibility (axe, WCAG 2.2 AA): ${path}`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState('networkidle');
    const r = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
    const bad = r.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
    if (bad.length) console.log(path, JSON.stringify(bad.map((v) => ({ id: v.id, impact: v.impact, n: v.nodes.length, sample: v.nodes[0]?.html?.slice(0, 120) })), null, 1));
    expect(bad.map((v) => v.id)).toEqual([]);
  });
}
