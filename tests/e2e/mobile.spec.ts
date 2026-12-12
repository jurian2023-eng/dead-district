import { test, expect, type Page, type CDPSession } from '@playwright/test';
import { boot, ddState, waitState, waitSimTime } from './helpers';

/**
 * Runs in Playwright DEVICE EMULATION (Chromium with mobile viewport, DPR, touch and UA).
 * This is NOT a test on real iOS Safari / real Android hardware.
 */
// One CDP session per page: touch state (active touch points) lives in the session.
const sessions = new WeakMap<Page, CDPSession>();
async function touch(page: Page, type: 'touchStart' | 'touchMove' | 'touchEnd', points: { x: number; y: number; id: number }[]) {
  let cdp = sessions.get(page);
  if (!cdp) sessions.set(page, (cdp = await page.context().newCDPSession(page)));
  await cdp.send('Input.dispatchTouchEvent', { type, touchPoints: points.map((p) => ({ x: p.x, y: p.y, id: p.id })) });
}

test.describe('emulated mobile (touch, landscape)', () => {
  test('touch start shows twin-stick controls and HUD inside the viewport', async ({ page }) => {
    await boot(page);
    await page.tap('#btn-start');
    await waitState(page, 'playing');
    await expect(page.locator('#touch-layer')).toBeVisible();
    const vp = page.viewportSize()!;
    for (const id of ['.hp', '#timer', '#btn-pause', '#btn-auto', '#stick-left', '#stick-right']) {
      const b = (await page.locator(id).boundingBox())!;
      expect(b.x).toBeGreaterThanOrEqual(0);
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.x + b.width).toBeLessThanOrEqual(vp.width + 1);
      expect(b.y + b.height).toBeLessThanOrEqual(vp.height + 1);
    }
  });

  test('simultaneous multitouch: left thumb moves while right thumb aims and fires', async ({ page }) => {
    await boot(page);
    await page.tap('#btn-start');
    await waitState(page, 'playing');
    await page.evaluate(() => {
      window.__DD__!.session.player.invuln = 1e9;
      window.__DD__!.session.director.capOverride = 0;
    });
    const vp = page.viewportSize()!;
    const L = { x: vp.width * 0.2, y: vp.height * 0.7 }, R = { x: vp.width * 0.8, y: vp.height * 0.7 };
    const before = await ddState(page);
    await touch(page, 'touchStart', [{ ...L, id: 1 }, { ...R, id: 2 }]);
    await touch(page, 'touchMove', [{ x: L.x + 70, y: L.y, id: 1 }, { x: R.x, y: R.y - 70, id: 2 }]);
    const sticks = await page.evaluate(() => ({ l: window.__DD__!.input.left.active, r: window.__DD__!.input.right.active, dev: window.__DD__!.input.device }));
    expect(sticks).toEqual({ l: true, r: true, dev: 'touch' });
    await waitSimTime(page, 1.0);
    // keep fingers down (re-send move so the pointers stay "live")
    await touch(page, 'touchMove', [{ x: L.x + 72, y: L.y, id: 1 }, { x: R.x, y: R.y - 72, id: 2 }]);
    const mid = await ddState(page);
    const yaw = await page.evaluate(() => window.__DD__!.session.player.yaw); // read while still aiming
    await touch(page, 'touchEnd', []);
    expect(mid.x).toBeGreaterThan(before.x + 1.5); // moved right
    expect(mid.shots).toBeGreaterThan(0); // fired while moving
    expect(Math.abs(Math.abs(yaw) - Math.PI)).toBeLessThan(0.3); // facing up-screen (-Z)
    await page.waitForTimeout(300);
    const after = await page.evaluate(() => ({ l: window.__DD__!.input.left.active, r: window.__DD__!.input.right.active }));
    expect(after).toEqual({ l: false, r: false });
  });

  test('no browser scroll / zoom gestures while playing', async ({ page }) => {
    await boot(page);
    await page.tap('#btn-start');
    await waitState(page, 'playing');
    const vp = page.viewportSize()!;
    for (let i = 0; i < 3; i++) {
      await touch(page, 'touchStart', [{ x: vp.width * 0.3, y: vp.height * 0.3, id: 5 }, { x: vp.width * 0.6, y: vp.height * 0.6, id: 6 }]);
      await touch(page, 'touchMove', [{ x: vp.width * 0.2, y: vp.height * 0.1, id: 5 }, { x: vp.width * 0.8, y: vp.height * 0.9, id: 6 }]);
      await touch(page, 'touchEnd', []);
    }
    const m = await page.evaluate(() => ({ sx: window.scrollX, sy: window.scrollY, scale: window.visualViewport?.scale ?? 1 }));
    expect(m).toEqual({ sx: 0, sy: 0, scale: 1 });
    expect((await ddState(page)).state).toBe('playing');
  });

  test('auto-fire toggle shoots at nearby zombies without aiming', async ({ page }) => {
    await boot(page);
    await page.tap('#btn-start');
    await waitState(page, 'playing');
    await page.tap('#btn-auto');
    await expect(page.locator('#btn-auto')).toHaveClass(/on/);
    await page.evaluate(() => {
      const s = window.__DD__!.session;
      s.player.invuln = 1e9;
      s.director.capOverride = 0;
      s.debugSpawn(3, 6, 9);
    });
    await page.waitForFunction(() => window.__DD__!.session.stats.kills >= 1, null, { timeout: 45_000 });
    expect((await ddState(page)).shots).toBeGreaterThan(0);
  });

  test('portrait orientation shows rotate hint and pauses', async ({ page }) => {
    await boot(page);
    await page.tap('#btn-start');
    await waitState(page, 'playing');
    const vp = page.viewportSize()!;
    // the game requests fullscreen on touch devices; leave it so the test can resize the window
    await page.evaluate(() => (document.fullscreenElement ? document.exitFullscreen() : undefined));
    await page.waitForTimeout(300);
    await page.setViewportSize({ width: vp.height, height: vp.width });
    await expect(page.locator('#rotate')).toBeVisible();
    await waitState(page, 'paused');
    await page.setViewportSize(vp);
    await expect(page.locator('#rotate')).toBeHidden();
  });
});
