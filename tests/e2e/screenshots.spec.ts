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

/** Phase 02 feature screenshots (real rendering, software WebGL). */
test.describe('phase 02 screenshots', () => {
  test.use({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 2 });
  test('enemy types, loot, level-up, boss telegraphs, victory @docs', async ({ page }) => {
    test.setTimeout(240_000);
    await boot(page, [], '/?seed=11');
    await page.evaluate(() => window.__DD__!.applySettings({ quality: 'high' }));
    await page.click('#btn-start');
    await waitState(page, 'playing');
    await page.evaluate(() => {
      const s = window.__DD__!.session;
      s.player.invuln = 1e9;
      s.director.capOverride = 0;
      s.xp.add(4);
      s.debugSpawn(5, 6, 10, 'runner');
      s.debugSpawn(2, 5, 7, 'brute');
      s.debugSpawn(5, 7, 12, 'walker');
      const p = s.player;
      for (let i = 0; i < 10; i++) s.pickups.spawnXp(p.x + Math.sin(i * 0.9) * 20, p.z + Math.cos(i * 0.9) * 20, 1);
      const kinds = ['heal_s', 'heal_l', 'ammo', 'dmg', 'speed', 'w_breacher', 'w_viper', 'w_sentinel'] as const;
      kinds.forEach((k, i) => s.pickups.spawnItem(k, p.x - 6.3 + i * 1.8, p.z + 4, s.nav));
      p.giveWeapon('sentinel');
      p.boosts.dmg = 9;
    });
    while ((await page.evaluate(() => window.__DD__!.session.fsm.state)) === 'levelup') await page.locator('#cards .card').first().click();
    await page.mouse.move(980, 260);
    await page.mouse.down();
    await waitSimTime(page, 1.0);
    await page.screenshot({ path: 'docs/screenshots/10-enemies-loot-hud.jpg', type: 'jpeg', quality: 84 });
    await page.mouse.up();
    // level-up menu
    await page.evaluate(() => {
      const s = window.__DD__!.session;
      s.xp.add(s.xp.needed + s.xp.needed);
    });
    await waitState(page, 'levelup');
    await page.waitForTimeout(500);
    await page.screenshot({ path: 'docs/screenshots/11-level-up.jpg', type: 'jpeg', quality: 84 });
    while ((await page.evaluate(() => window.__DD__!.session.fsm.state)) === 'levelup') await page.locator('#cards .card').first().click();
    // boss: slam and charge telegraphs
    await page.evaluate(() => {
      const s = window.__DD__!.session;
      s.enemies.clear();
      s.pickups.clear();
      s.debugSkipToBoss();
    });
    await page.waitForFunction(() => window.__DD__!.session.phase === 'boss', null, { timeout: 60_000 });
    await page.evaluate(() => {
      const s = window.__DD__!.session;
      const b = s.boss!;
      // bring him close for a slam
      b.x = b.px = s.player.x + 2.5;
      b.z = b.pz = s.player.z - 1;
      b.nextSpecial = 0.05;
      b.specialCount = 0;
    });
    await page.waitForFunction(() => { const b = window.__DD__!.session.boss!; return b.special === 'slam' && b.specialTime > 0.7; }, null, { timeout: 30_000 });
    await page.screenshot({ path: 'docs/screenshots/12-boss-slam-telegraph.jpg', type: 'jpeg', quality: 84 });
    await page.evaluate(() => {
      const s = window.__DD__!.session;
      const b = s.boss!;
      b.special = 'none';
      b.x = b.px = s.player.x - 9;
      b.z = b.pz = s.player.z + 1;
      b.nextSpecial = 0.05;
      b.specialCount = 2; // next one: charge
    });
    await page.waitForFunction(() => { const b = window.__DD__!.session.boss!; return b.special === 'charge' && b.specialTime > 0.6; }, null, { timeout: 30_000 });
    await page.screenshot({ path: 'docs/screenshots/13-boss-charge-telegraph.jpg', type: 'jpeg', quality: 84 });
    await page.evaluate(() => {
      const s = window.__DD__!.session;
      s.debugKill(s.boss!);
    });
    await waitState(page, 'victory', 30_000);
    await page.waitForTimeout(600);
    await page.screenshot({ path: 'docs/screenshots/14-victory-result.jpg', type: 'jpeg', quality: 84 });
  });

  test.describe('phone', () => {
    test.use({ viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
    test('emulated phone: HUD with weapon / XP and level-up cards @docs', async ({ page }) => {
      test.setTimeout(120_000);
      await boot(page, [], '/?seed=5');
      await page.tap('#btn-start');
      await waitState(page, 'playing');
      await page.evaluate(() => {
        const s = window.__DD__!.session;
        s.player.invuln = 1e9;
        s.director.capOverride = 0;
        s.player.giveWeapon('breacher');
        s.player.boosts.speed = 7;
        s.debugSpawn(4, 6, 10, 'runner');
        s.debugSpawn(1, 5, 7, 'brute');
        s.debugSpawn(4, 7, 11, 'walker');
        s.xp.add(1);
      });
      await waitSimTime(page, 1.2);
      await page.screenshot({ path: 'docs/screenshots/15-phone-hud.jpg', type: 'jpeg', quality: 84 });
      await page.evaluate(() => window.__DD__!.session.xp.add(10));
      await waitState(page, 'levelup');
      await page.waitForTimeout(500);
      await page.screenshot({ path: 'docs/screenshots/16-phone-level-up.jpg', type: 'jpeg', quality: 84 });
    });
  });
});
