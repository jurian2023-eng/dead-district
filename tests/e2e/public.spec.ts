import { test, expect } from '@playwright/test';
import { VERSION } from '../../src/config';

/** Runs against the PUBLIC build served under /dead-district/ (same layout as GitHub Pages). */
test.describe('public production build (GitHub Pages layout)', () => {
  test('loads all assets under the sub-path, no debug hook, menu works', async ({ page }) => {
    const failed: string[] = [];
    const errors: string[] = [];
    page.on('requestfailed', (r) => failed.push(r.url()));
    page.on('response', (r) => {
      if (r.status() >= 400) failed.push(`${r.status()} ${r.url()}`);
    });
    page.on('pageerror', (e) => errors.push(e.message));
    await page.goto('./');
    await expect(page.locator('#menu')).toBeVisible({ timeout: 45_000 });
    await expect(page.locator('#loading')).toBeHidden();
    await expect(page.locator('#version')).toContainText(`v${VERSION}`);
    expect(await page.evaluate(() => typeof (window as unknown as { __DD__?: unknown }).__DD__)).toBe('undefined');
    for (const p of ['icon.svg', 'manifest.webmanifest']) {
      const r = await page.request.get(p);
      expect(r.status(), p).toBe(200);
    }
    // start a round through the real UI (tap on touch devices, click otherwise)
    const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
    if (touch) await page.tap('#btn-start');
    else await page.click('#btn-start');
    await expect(page.locator('#hud')).toBeVisible();
    await expect(page.locator('#timer')).toHaveText(/^[45]:\d\d$/);
    expect(failed).toEqual([]);
    expect(errors).toEqual([]);
  });

  test('diagnostics view shows metrics and copies a compact report', async ({ page, browserName, context }) => {
    if (browserName === 'chromium') await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.goto('./');
    await expect(page.locator('#menu')).toBeVisible({ timeout: 45_000 });
    const touch = await page.evaluate(() => navigator.maxTouchPoints > 0);
    const press = (sel: string) => (touch ? page.tap(sel) : page.click(sel));
    await press('#btn-settings');
    await press('#btn-diag');
    await expect(page.locator('#diag')).toBeVisible();
    const text = (await page.locator('#diag-text').textContent()) ?? '';
    for (const s of [`v${VERSION}`, 'fps:', 'draw calls', 'triangles', 'zombies:', 'quality:', 'scale: render', 'viewport:', 'webgl: WebGL 2'])
      expect(text).toContain(s);
    await press('#btn-diag-copy');
    await expect(page.locator('#diag-copied')).not.toBeEmpty();
    const msg = await page.locator('#diag-copied').textContent();
    if (browserName === 'chromium') {
      expect(msg).toContain('Copied');
      const clip = await page.evaluate(() => navigator.clipboard.readText());
      expect(clip).toContain(`DEAD DISTRICT diagnostics v${VERSION}`);
    } else {
      // WebKit in automation may refuse clipboard access; the UI must then explain the manual fallback
      expect(msg).toMatch(/Copied|Copy failed/);
    }
    await press('#btn-diag-back');
    await expect(page.locator('#settings')).toBeVisible();
  });
});
