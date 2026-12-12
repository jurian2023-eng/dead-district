import { test, expect } from '@playwright/test';
import { boot, waitState, waitSimTime } from './helpers';

/**
 * Phase 02 touch flows. Runs in Chromium device emulation and Playwright WebKit with an iPhone
 * profile – neither is a real iPhone / Android device.
 */
test.describe('Phase 02 (touch, landscape)', () => {
  test('tapping an upgrade card chooses it without moving, aiming or firing', async ({ page }) => {
    const errors = await boot(page);
    await page.tap('#btn-start');
    await waitState(page, 'playing');
    await page.evaluate(() => {
      const s = window.__DD__!.session;
      s.player.invuln = 1e9;
      s.director.capOverride = 0;
      s.xp.add(s.xp.needed + s.xp.needed + 3); // two level-ups at once
    });
    await waitState(page, 'levelup');
    const vp = page.viewportSize()!;
    for (let i = 0; i < 3; i++) {
      const box = (await page.locator('#cards .card').nth(i).boundingBox())!;
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(vp.width);
      expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
      expect(box.height).toBeGreaterThanOrEqual(44); // comfortable touch target
    }
    const before = await page.evaluate(() => ({ shots: window.__DD__!.session.stats.shots, x: window.__DD__!.session.player.x }));
    // the right-hand card lies where the aim/fire stick would start
    await page.tap('#cards .card >> nth=2');
    await expect.poll(() => page.evaluate(() => window.__DD__!.session.xp.pending)).toBe(1);
    expect(await page.evaluate(() => window.__DD__!.session.fsm.state)).toBe('levelup');
    await page.tap('#cards .card >> nth=0');
    await waitState(page, 'playing');
    await waitSimTime(page, 0.5);
    const after = await page.evaluate(() => ({
      shots: window.__DD__!.session.stats.shots,
      x: window.__DD__!.session.player.x,
      right: window.__DD__!.input.right.active,
      left: window.__DD__!.input.left.active,
    }));
    expect(after.shots).toBe(before.shots);
    expect(Math.abs(after.x - before.x)).toBeLessThan(0.01);
    expect(after.right).toBe(false);
    expect(after.left).toBe(false);
    expect(await page.evaluate(() => window.__DD__!.session.stats.upgrades.length)).toBe(2);
    expect(errors).toEqual([]);
  });

  test('weapon button switches weapons by tap and never fires', async ({ page }) => {
    const errors = await boot(page);
    await page.tap('#btn-start');
    await waitState(page, 'playing');
    await page.evaluate(() => {
      const s = window.__DD__!.session;
      s.player.invuln = 1e9;
      s.director.capOverride = 0;
      s.player.giveWeapon('breacher');
    });
    await expect(page.locator('#weapon-name')).toHaveText('BREACHER');
    const vp = page.viewportSize()!;
    const box = (await page.locator('#btn-weapon').boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(vp.height);
    expect(box.height).toBeGreaterThanOrEqual(44);
    const shots = await page.evaluate(() => window.__DD__!.session.stats.shots);
    await page.tap('#btn-weapon');
    await expect(page.locator('#weapon-name')).toHaveText('M-19 SIDEARM');
    await page.tap('#btn-weapon');
    await expect(page.locator('#weapon-name')).toHaveText('BREACHER');
    await waitSimTime(page, 0.3);
    expect(await page.evaluate(() => window.__DD__!.session.stats.shots)).toBe(shots);
    expect(await page.evaluate(() => window.__DD__!.input.right.active)).toBe(false);
    expect(errors).toEqual([]);
  });
});
