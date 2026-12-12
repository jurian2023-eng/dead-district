import { test } from '@playwright/test';
import { boot, waitState, waitSimTime } from './helpers';

/** Captures documentation screenshots of the real rendered game (software WebGL in CI). */
test.use({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });

test('documentation screenshots @docs', async ({ page }) => {
  test.setTimeout(180_000);
  await boot(page);
  await page.evaluate(() => window.__DD__!.applySettings({ quality: 'high' }));
  await page.waitForTimeout(1500);
  await page.screenshot({ path: 'docs/screenshots/01-menu.jpg', type: 'jpeg', quality: 82 });
  await page.click('#btn-start');
  await waitState(page, 'playing');
  await page.evaluate(() => {
    const s = window.__DD__!.session;
    s.player.invuln = 1e9;
    s.director.capOverride = 0;
  });
  await page.mouse.move(900, 240);
  await page.keyboard.down('KeyD');
  await waitSimTime(page, 1.5);
  await page.keyboard.up('KeyD');
  await page.screenshot({ path: 'docs/screenshots/02-street.jpg', type: 'jpeg', quality: 82 });
  await page.evaluate(() => window.__DD__!.session.debugSpawn(22, 6, 15));
  await waitSimTime(page, 2.5);
  await page.mouse.move(640, 200);
  await page.mouse.down();
  await waitSimTime(page, 1.2);
  await page.screenshot({ path: 'docs/screenshots/03-combat.jpg', type: 'jpeg', quality: 82 });
  await page.mouse.up();
  // parking lot / different part of the district
  await page.evaluate(() => {
    const s = window.__DD__!.session;
    s.player.x = s.player.px = -24;
    s.player.z = s.player.pz = 22;
    s.enemies.clear();
    s.debugSpawn(8, 6, 12);
    window.__DD__!.rig.snapTo(-24, 22);
  });
  await waitSimTime(page, 2);
  await page.screenshot({ path: 'docs/screenshots/04-parking-lot.jpg', type: 'jpeg', quality: 82 });
  await page.evaluate(() => window.__DD__!.session.debugKillPlayer());
  await waitState(page, 'gameover');
  await page.waitForTimeout(500);
  await page.screenshot({ path: 'docs/screenshots/05-game-over.jpg', type: 'jpeg', quality: 82 });
});

test.describe('mobile screenshot', () => {
  test.use({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  test('emulated phone landscape HUD @docs', async ({ page }) => {
    test.setTimeout(120_000);
    await boot(page);
    await page.tap('#btn-start');
    await waitState(page, 'playing');
    await page.evaluate(() => {
      const s = window.__DD__!.session;
      s.player.invuln = 1e9;
      s.debugSpawn(10, 7, 14);
    });
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 150, y: 290, id: 1 }, { x: 700, y: 290, id: 2 }] });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 190, y: 270, id: 1 }, { x: 700, y: 240, id: 2 }] });
    await waitSimTime(page, 1.5);
    await page.screenshot({ path: 'docs/screenshots/06-mobile-landscape.jpg', type: 'jpeg', quality: 82 });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  });
});
