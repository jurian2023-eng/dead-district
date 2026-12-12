import * as fs from 'node:fs';
import { test, expect, type Page } from '@playwright/test';
import { boot, waitState, waitSimTime } from './helpers';

/**
 * Phase 02 – combat & progression in the real browser (Chromium + Playwright WebKit, desktop).
 * Software-rendered WebGL: timings here are NOT representative of real smartphone performance.
 */

const sess = (page: Page) =>
  page.evaluate(() => {
    const s = window.__DD__!.session;
    const b = s.boss;
    return {
      state: s.fsm.state,
      phase: s.phase,
      t: s.stats.time,
      shots: s.stats.shots,
      x: s.player.x,
      z: s.player.z,
      hp: s.player.hp,
      level: s.xp.level,
      weapon: s.player.weapon.def.id,
      special: s.player.special?.def.id ?? null,
      boss: b && b.alive ? { x: b.x, z: b.z, hp: b.hp } : null,
    };
  });

/** Press the swap key and wait for the weapon; false if a level-up (or anything else) prevented it. */
async function pressSwap(page: Page, want: string): Promise<boolean> {
  if ((await sess(page)).state !== 'playing') return false;
  await page.keyboard.press('KeyQ');
  for (let i = 0; i < 20; i++) {
    const st = await sess(page);
    if (st.weapon === want) {
      await expect(page.locator('#weapon-name')).toHaveText(want === 'sidearm' ? 'M-19 SIDEARM' : 'SENTINEL');
      return true;
    }
    if (st.state !== 'playing') return false;
    await page.waitForTimeout(100);
  }
  return false;
}

test.describe('Phase 02 (desktop)', () => {
  test('complete round: level-ups via cards, weapon pickup + switch, boss fight, victory @fullround', async ({ page }) => {
    test.setTimeout(600_000);
    const errors = await boot(page, [], '/?seed=7');
    await page.evaluate(() => window.__DD__!.applySettings({ quality: 'low', autoFire: false }));
    await page.click('#btn-start');
    await waitState(page, 'playing');
    await page.click('#btn-auto'); // real UI toggle → auto-aim fire on
    expect(await page.evaluate(() => window.__DD__!.session.autoFire)).toBe(true);
    // test harness: invulnerable player (a passive bot would die) and accelerated simulation clock
    await page.evaluate(() => {
      const g = window.__DD__!;
      g.session.player.invuln = 1e9;
      g.loop.timeScale = 6;
    });
    const t0 = Date.now();
    let cards = 0, swapStep = 0, gaveWeapon = false, switched = false, mouseHeld = false, bossSeenAt = -1;
    const deadline = Date.now() + 540_000;
    while (Date.now() < deadline) {
      const st = await sess(page);
      if (st.state === 'victory' || st.state === 'gameover') break;
      if (st.state === 'levelup') {
        if (mouseHeld) {
          await page.mouse.up();
          mouseHeld = false;
        }
        await expect(page.locator('#levelup')).toBeVisible();
        await page.locator('#cards .card').nth(cards % 3).click(); // real mouse click on a card
        cards++;
        continue;
      }
      if (!gaveWeapon && st.t > 15) {
        // drop a Sentinel pickup on the player: collected through the normal pickup path
        await page.evaluate(() => {
          const s = window.__DD__!.session;
          s.pickups.spawnItem('w_sentinel', s.player.x, s.player.z, s.nav);
        });
        gaveWeapon = true;
      }
      if (gaveWeapon && !switched && st.special === 'sentinel') {
        // KeyQ there and back; a level-up popping up in between (input disabled) just retries next loop
        const want = st.weapon === 'sentinel' && swapStep === 0 ? 'sidearm' : 'sentinel';
        if (await pressSwap(page, want)) {
          swapStep++;
          if (swapStep >= 2) switched = true;
        }
        continue;
      }
      if (st.phase === 'boss' && st.boss) {
        if (bossSeenAt < 0) {
          bossSeenAt = st.t;
          await expect(page.locator('#bossbar')).toBeVisible();
          // slower clock in the boss fight: the 100 ms aim updates track the moving boss more closely
          await page.evaluate(() => (window.__DD__!.loop.timeScale = 3));
        }
        // manual aim with the real mouse at the moving boss (manual aim overrides auto-aim)
        const pos = await page.evaluate(({ x, z }) => window.__DD__!.rig.worldToScreen(x, 1.2, z, window.innerWidth, window.innerHeight), st.boss);
        await page.mouse.move(Math.max(5, Math.min(1275, pos.x)), Math.max(5, Math.min(715, pos.y)));
        if (!mouseHeld) {
          await page.mouse.down();
          mouseHeld = true;
        }
      }
      await page.waitForTimeout(100);
    }
    if (mouseHeld) await page.mouse.up();
    await waitState(page, 'victory', 30_000);
    const r = await page.evaluate(() => window.__DD__!.session.lastResult!);
    const summary = `wall ${Math.round((Date.now() - t0) / 1000)} s, sim ${r.time.toFixed(0)} s, boss fight ${(r.time - bossSeenAt).toFixed(0)} s, level ${r.level}, cards ${cards}, kills ${JSON.stringify(r.killsByType)}, weapons ${r.weaponsUsed.join('/')}`;
    test.info().annotations.push({ type: 'full-round', description: summary });
    console.log(`[full-round] ${test.info().project.name}: ${summary}`);
    expect(r.outcome).toBe('victory');
    expect(r.bossDefeated).toBe(true);
    expect(r.killsByType.butcher).toBe(1);
    expect(r.time).toBeGreaterThanOrEqual(300);
    expect(cards).toBeGreaterThanOrEqual(3);
    expect(r.level).toBeGreaterThanOrEqual(4);
    expect(r.upgrades.length).toBeGreaterThan(0);
    expect(switched).toBe(true);
    expect(r.weaponsUsed).toContain('Sentinel');
    expect(r.weaponsUsed).toContain('M-19 Sidearm');
    await expect(page.locator('#result')).toBeVisible();
    await expect(page.locator('#result-title')).toHaveText('DISTRICT CLEARED');
    await expect(page.locator('#result-stats')).toContainText('Boss defeated');
    expect(errors).toEqual([]);
  });

  test('upgrade menu pauses the game and swallows mouse / keyboard input; app switch keeps it open', async ({ page }) => {
    const errors = await boot(page);
    await page.click('#btn-start');
    await waitState(page, 'playing');
    await page.evaluate(() => {
      const s = window.__DD__!.session;
      s.player.invuln = 1e9;
      s.director.capOverride = 0;
      s.xp.add(s.xp.needed);
    });
    await waitState(page, 'levelup');
    await expect(page.locator('#cards .card')).toHaveCount(3);
    const a = await sess(page);
    // hammer the game with input while the menu is open
    await page.mouse.move(1000, 200);
    await page.mouse.down();
    await page.keyboard.down('KeyD');
    await page.keyboard.press('KeyQ');
    await page.keyboard.press('KeyR');
    await page.waitForTimeout(700);
    const b = await sess(page);
    expect(b.state).toBe('levelup');
    expect(b.t).toBe(a.t);
    expect(b.shots).toBe(a.shots);
    expect(b.x).toBe(a.x);
    await page.mouse.up();
    await page.keyboard.up('KeyD');
    // app switch while choosing: the offer survives, nothing advances
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    await page.waitForTimeout(300);
    await page.evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, get: () => false });
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect((await sess(page)).state).toBe('levelup');
    await expect(page.locator('#levelup')).toBeVisible();
    // keyboard choice
    const id = await page.locator('#cards .card').nth(1).getAttribute('data-id');
    await page.keyboard.press('Digit2');
    await waitState(page, 'playing');
    await expect(page.locator('#levelup')).toBeHidden();
    expect(await page.evaluate((id) => window.__DD__!.session.stats.upgrades.includes(id!), id)).toBe(true);
    await waitSimTime(page, 0.5);
    const c = await sess(page);
    expect(c.shots).toBe(a.shots); // no stray shot from the menu click / keys
    expect(Math.abs(c.x - a.x)).toBeLessThan(0.01); // no stray movement
    expect(errors).toEqual([]);
  });

  test('loot: pickups are collected, HUD shows level, boosts, weapon and reserve ammo', async ({ page }) => {
    const errors = await boot(page);
    await page.click('#btn-start');
    await waitState(page, 'playing');
    await page.evaluate(() => {
      const s = window.__DD__!.session;
      s.player.invuln = 1e9;
      s.director.capOverride = 0;
      s.player.hp = 40;
      const p = s.player;
      for (const k of ['heal_s', 'dmg', 'speed', 'w_viper'] as const) s.pickups.spawnItem(k, p.x, p.z, s.nav);
      for (let i = 0; i < 6; i++) s.pickups.spawnXp(p.x + 2 + i * 0.3, p.z, 1);
    });
    // XP orbs cause level-ups (which pause the clock): resolve them by clicking cards
    const until = Date.now() + 30_000;
    let st = await sess(page);
    while (Date.now() < until) {
      st = await sess(page);
      if (st.state === 'levelup') await page.locator('#cards .card').first().click();
      else if (st.special === 'viper' && st.hp > 40 && (await page.evaluate(() => window.__DD__!.session.pickups.xpCount)) === 0) break;
      else await page.waitForTimeout(100);
    }
    expect(st.hp).toBeGreaterThan(40);
    expect(st.special).toBe('viper');
    expect(st.level).toBeGreaterThanOrEqual(2);
    await expect(page.locator('#boost-dmg')).toBeVisible();
    await expect(page.locator('#boost-speed')).toBeVisible();
    await expect(page.locator('#weapon-name')).toHaveText('VIPER');
    await expect(page.locator('#reserve')).toHaveText('/ 96');
    await expect(page.locator('#lvl')).toHaveText(String(st.level));
    // the weapon panel is a button too (mouse / touch)
    await page.click('#btn-weapon');
    await expect(page.locator('#weapon-name')).toHaveText('M-19 SIDEARM');
    await expect(page.locator('#reserve')).toHaveText('/ ∞');
    expect(errors).toEqual([]);
  });

  test('boss intro, telegraphs and boss bar; result screen after the kill', async ({ page }) => {
    const errors = await boot(page);
    await page.click('#btn-start');
    await waitState(page, 'playing');
    await page.evaluate(() => {
      const s = window.__DD__!.session;
      s.player.invuln = 1e9;
      s.debugSkipToBoss();
    });
    await expect(page.locator('#toast')).toHaveText('THE BUTCHER IS COMING');
    await page.waitForFunction(() => window.__DD__!.session.phase === 'boss', null, { timeout: 40_000 });
    await expect(page.locator('#bossbar')).toBeVisible();
    await expect(page.locator('#wave-label')).toHaveText('BOSS FIGHT');
    const b = await page.evaluate(() => {
      const s = window.__DD__!.session;
      return { walkable: s.nav.isWalkable(s.boss!.x, s.boss!.z), d: Math.hypot(s.boss!.x - s.player.x, s.boss!.z - s.player.z) };
    });
    expect(b.walkable).toBe(true);
    expect(b.d).toBeGreaterThanOrEqual(13);
    // a telegraphed special happens within a few seconds
    await page.waitForFunction(() => ['slam', 'charge'].includes(window.__DD__!.session.boss!.special), null, { timeout: 40_000 });
    await page.evaluate(() => {
      const s = window.__DD__!.session;
      s.debugKill(s.boss!);
    });
    await waitState(page, 'victory', 30_000);
    await expect(page.locator('#result-title')).toHaveText('DISTRICT CLEARED');
    expect(errors).toEqual([]);
  });

  test('Phase 02 load: mixed horde + 90 XP orbs + 10 items + boss (software WebGL – NOT phone FPS) @perf', async ({ page }) => {
    test.setTimeout(240_000);
    await boot(page, [], '/?seed=3');
    const results: Record<string, unknown>[] = [];
    for (const quality of ['low', 'medium', 'high'] as const) {
      await page.evaluate((q) => window.__DD__!.applySettings({ quality: q }), quality);
      for (const scenario of ['150 walkers', '150 mixed + loot + boss'] as const) {
        await page.evaluate((sc) => {
          const g = window.__DD__!;
          if (g.session.fsm.state !== 'menu') g.quitToMenu();
          g.startRound();
          const s = g.session;
          s.player.invuln = 1e9;
          s.director.capOverride = 0;
          g.perf.adaptive = false;
          g.renderer.setRenderScale(1);
          s.xp.level = 60; // max level: collected orbs never open the upgrade menu mid-measurement
          if (sc === '150 walkers') s.debugSpawn(150, 5, 18);
          else {
            s.debugSpawn(100, 5, 18, 'walker');
            s.debugSpawn(40, 5, 18, 'runner');
            s.debugSpawn(10, 6, 18, 'brute');
            const p = s.player;
            for (let i = 0; i < 400; i++) s.pickups.spawnXp(p.x + Math.sin(i * 2.4) * (6 + (i % 9) * 1.6), p.z + Math.cos(i * 2.4) * (6 + (i % 9) * 1.6), 1);
            const kinds = ['heal_s', 'heal_l', 'ammo', 'dmg', 'speed', 'w_breacher', 'w_viper', 'w_sentinel', 'heal_s', 'ammo'] as const;
            kinds.forEach((k, i) => s.pickups.spawnItem(k, p.x + Math.sin(i) * 7, p.z + Math.cos(i) * 7, s.nav));
            s.debugSkipToBoss();
            s.player.giveWeapon('viper');
          }
        }, scenario);
        if (scenario !== '150 walkers') await page.waitForFunction(() => window.__DD__!.session.phase === 'boss', null, { timeout: 60_000 });
        await page.waitForTimeout(600);
        const r = await page.evaluate(async () => {
          const g = window.__DD__!;
          const frames: number[] = [];
          let last = performance.now();
          const t0 = last;
          await new Promise<void>((res) => {
            const f = () => {
              const now = performance.now();
              frames.push(now - last);
              last = now;
              if (now - t0 < 2500) requestAnimationFrame(f);
              else res();
            };
            requestAnimationFrame(f);
          });
          frames.sort((a, b) => a - b);
          const avg = frames.reduce((a, b) => a + b, 0) / frames.length;
          const s = g.session;
          return {
            avgMs: +avg.toFixed(1),
            fps: +(1000 / avg).toFixed(1),
            p95Ms: +frames[Math.floor(frames.length * 0.95)].toFixed(1),
            drawCalls: g.renderer.gl.info.render.calls,
            triangles: g.renderer.gl.info.render.triangles,
            alive: s.enemies.aliveCount,
            xpOrbs: s.pickups.xpCount,
            items: s.pickups.itemCount,
            boss: !!s.boss,
          };
        });
        results.push({ quality, scenario, ...r });
      }
    }
    console.log(JSON.stringify(results, null, 1));
    fs.mkdirSync('test-results', { recursive: true });
    fs.writeFileSync('test-results/perf-phase02-swiftshader.json', JSON.stringify(results, null, 2));
    expect(results.length).toBe(6);
    for (const r of results) expect((r as { xpOrbs: number }).xpOrbs).toBeLessThanOrEqual(90);
  });
});
