import { test, expect } from '@playwright/test';

/** Public pages that must render on an empty database with no outside service. Runs in CI. */
for (const path of ['/', '/restaurants', '/login', '/faq', '/terms']) {
  test(`${path} renders`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    const res = await page.goto(path);
    expect(res?.status()).toBe(200);
    await expect(page.locator('h1').first()).toBeVisible();
    expect(errors).toEqual([]);
  });
}
