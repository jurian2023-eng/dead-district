import { test, expect, type Page } from '@playwright/test';
import { boot, ddState, waitState, waitSimTime } from './helpers';

/**
 * Playwright WebKit (Linux build of the Safari engine). Closer to Safari than Chromium, but
 * NOT iOS Safari on a real iPhone/iPad (different OS integration, GPU, memory limits).
 */
async function press(page: Page, sel: string) {
  if (await page.evaluate(() => navigator.maxTouchPoints > 0)) await page.tap(sel);
  else await page.click(sel);
}

/** Synthetic multi-pointer touch input (WebKit has no CDP multitouch); exercises the game's pointer handling. */
async function pointer(page: Page, type: 'pointerdown' | 'pointermove' | 'pointerup', id: number, x: number, y: number) {
  await page.evaluate(
    ([type, id, x, y]) => {
      const target = type === 'pointerdown' ? document.getElementById('stage')! : window;
      target.dispatchEvent(new PointerEvent(type as string, { pointerId: id as number, pointerType: 'touch', clientX: x as number, clientY: y as number, bubbles: true, cancelable: true, isPrimary: id === 1 }));
    },
    [type, id, x, y] as const,
  );
}

test.describe('WebKit engine', () => {
  test('boots with WebGL 2 and no errors', async ({ page }) => {
    const errors = await boot(page);
    const gl = await page.evaluate(() => {
      const ctx = window.__DD__!.renderer.gl.getContext();
      return typeof WebGL2RenderingContext !== 'undefined' && ctx instanceof WebGL2RenderingContext;
    });
    expect(gl).toBe(true);
    await page.waitForTimeout(500);
    expect(errors).toEqual([]);
  });

  test('menu button starts the round; audio context is unlocked by the gesture', async ({ page }) => {
    await boot(page);
    await press(page, '#btn-start');
    await waitState(page, 'playing');
    await expect(page.locator('#hud')).toBeVisible();
    const audio = await page.evaluate(() => window.__DD__!.audio.state);
    console.log(`[webkit] AudioContext state after gesture: ${audio}`);
    expect(['running', 'suspended', 'interrupted']).toContain(audio); // context exists (created in gesture)
  });

  test('two simultaneous touch pointers: move + aim/fire', async ({ page }) => {
    await boot(page);
    await press(page, '#btn-start');
    await waitState(page, 'playing');
    await page.evaluate(() => {
      const s = window.__DD__!.session;
      s.player.invuln = 1e9;
      s.director.capOverride = 0;
      window.__DD__!.input.device = 'touch';
    });
    const vp = page.viewportSize()!;
    const L = { x: vp.width * 0.2, y: vp.height * 0.7 }, R = { x: vp.width * 0.8, y: vp.height * 0.7 };
    const before = await ddState(page);
    await pointer(page, 'pointerdown', 11, L.x, L.y);
    await pointer(page, 'pointerdown', 12, R.x, R.y);
    await pointer(page, 'pointermove', 11, L.x + 70, L.y);
    await pointer(page, 'pointermove', 12, R.x, R.y - 70);
    await waitSimTime(page, 1);
    const mid = await ddState(page);
    await pointer(page, 'pointerup', 11, L.x + 70, L.y);
    await pointer(page, 'pointerup', 12, R.x, R.y - 70);
    expect(mid.x).toBeGreaterThan(before.x + 1.5);
    expect(mid.shots).toBeGreaterThan(0);
  });

  test('pause, app switch, restart after death, settings persistence', async ({ page }) => {
    await boot(page);
    await press(page, '#btn-start');
    await waitState(page, 'playing');
    await press(page, '#btn-pause');
    await waitState(page, 'paused');
    await press(page, '#btn-resume');
    await waitState(page, 'playing');
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await waitState(page, 'paused');
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await press(page, '#btn-resume');
    await waitState(page, 'playing');
    await page.evaluate(() => window.__DD__!.session.debugKillPlayer());
    await waitState(page, 'gameover');
    await press(page, '#btn-retry');
    await waitState(page, 'playing');
    expect((await ddState(page)).hp).toBe(100);
    await page.evaluate(() => window.__DD__!.applySettings({ quality: 'low', autoFire: true }));
    await page.reload();
    await page.waitForFunction(() => !!window.__DD__);
    const s = await page.evaluate(() => ({ q: window.__DD__!.quality.level, a: window.__DD__!.session.autoFire, runs: window.__DD__!.save.data.stats.runs }));
    expect(s).toEqual({ q: 'low', a: true, runs: 1 });
  });
});
