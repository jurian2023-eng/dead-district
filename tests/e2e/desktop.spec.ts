import { test, expect } from '@playwright/test';
import { boot, ddState, waitState, waitSimTime } from './helpers';
import * as fs from 'node:fs';

test.describe('desktop gameplay (Chromium, SwiftShader software WebGL)', () => {
  test('boots to the start menu without errors', async ({ page }) => {
    const errors = await boot(page);
    await expect(page.locator('canvas#game-canvas')).toBeVisible();
    await expect(page.locator('h1')).toContainText('DEAD');
    await page.waitForTimeout(800);
    expect(errors).toEqual([]);
  });

  test('start round: HUD, timer counts down, WASD moves the player', async ({ page }) => {
    await boot(page);
    await page.click('#btn-start');
    await waitState(page, 'playing');
    await expect(page.locator('#hud')).toBeVisible();
    await expect(page.locator('#touch-layer')).toBeHidden();
    const before = await ddState(page);
    await page.keyboard.down('KeyD');
    await waitSimTime(page, 0.8);
    await page.keyboard.up('KeyD');
    const after = await ddState(page);
    expect(after.x).toBeGreaterThan(before.x + 1.5);
    expect(Math.abs(after.z - before.z)).toBeLessThan(0.5);
    await page.keyboard.down('KeyW');
    await waitSimTime(page, 0.5);
    await page.keyboard.up('KeyW');
    expect((await ddState(page)).z).toBeLessThan(after.z - 1);
    const timer = await page.locator('#timer').textContent();
    expect(timer).toMatch(/^4:5\d$/);
  });

  test('mouse aim + click fires and kills zombies', async ({ page }) => {
    await boot(page);
    await page.click('#btn-start');
    await waitState(page, 'playing');
    // place a zombie straight "east" of the player, then aim there with the mouse
    await page.evaluate(() => {
      const s = window.__DD__!.session;
      s.player.invuln = 1e9;
      s.director.capOverride = 0;
      s.debugSpawn(1, 6, 7);
    });
    const target = await page.evaluate(() => {
      const g = window.__DD__!;
      const zb = g.session.enemies.list[0];
      const THREEv = g.rig.camera.position.clone().set(zb.x, 1, zb.z).project(g.rig.camera);
      return { x: (THREEv.x * 0.5 + 0.5) * g.renderer.width, y: (-THREEv.y * 0.5 + 0.5) * g.renderer.height };
    });
    await page.mouse.move(target.x, target.y);
    await page.mouse.down();
    await page.waitForFunction(() => window.__DD__!.session.stats.kills >= 1, null, { timeout: 30_000 });
    await page.mouse.up();
    const st = await ddState(page);
    expect(st.shots).toBeGreaterThan(0);
    expect(st.kills).toBeGreaterThanOrEqual(1);
    await expect(page.locator('#kills')).not.toHaveText('0');
  });

  test('pause (Esc + button), resume, settings, quit to menu', async ({ page }) => {
    await boot(page);
    await page.click('#btn-start');
    await waitState(page, 'playing');
    await page.keyboard.press('Escape');
    await waitState(page, 'paused');
    await expect(page.locator('#pause')).toBeVisible();
    const t = (await ddState(page)).time;
    await page.waitForTimeout(700);
    expect((await ddState(page)).time).toBe(t);
    await page.click('#btn-resume');
    await waitState(page, 'playing');
    await page.click('#btn-pause');
    await waitState(page, 'paused');
    await page.click('#btn-pause-settings');
    await expect(page.locator('#settings')).toBeVisible();
    await page.click('#btn-settings-back');
    await expect(page.locator('#pause')).toBeVisible();
    await page.click('#btn-quit');
    await waitState(page, 'menu');
    await expect(page.locator('#menu')).toBeVisible();
    await expect(page.locator('#hud')).toBeHidden();
  });

  test('death -> game over screen -> restart resets the round', async ({ page }) => {
    await boot(page);
    await page.click('#btn-start');
    await waitState(page, 'playing');
    await page.evaluate(() => window.__DD__!.session.debugSpawn(5));
    await waitSimTime(page, 1);
    await page.evaluate(() => window.__DD__!.session.debugKillPlayer());
    await waitState(page, 'gameover');
    await expect(page.locator('#result')).toBeVisible();
    await expect(page.locator('#result-title')).toHaveText('YOU DIED');
    await expect(page.locator('#result-stats')).toContainText('Time survived');
    await page.click('#btn-retry');
    await waitState(page, 'playing');
    const st = await ddState(page);
    expect(st.hp).toBe(100);
    expect(st.kills).toBe(0);
    expect(st.time).toBeLessThan(1);
    expect(st.alive).toBe(0);
    const runs = await page.evaluate(() => window.__DD__!.save.data.stats.runs);
    expect(runs).toBe(1);
  });

  test('WebGL context loss pauses the game and recovers on restore', async ({ page }) => {
    await boot(page);
    await page.click('#btn-start');
    await waitState(page, 'playing');
    const ok = await page.evaluate(() => {
      const ext = window.__DD__!.renderer.gl.getContext().getExtension('WEBGL_lose_context');
      (window as unknown as { __ext: unknown }).__ext = ext;
      ext?.loseContext();
      return !!ext;
    });
    test.skip(!ok, 'WEBGL_lose_context not available');
    await waitState(page, 'paused');
    await expect(page.locator('#ctxlost')).toBeVisible();
    await page.evaluate(() => (window as unknown as { __ext: { restoreContext(): void } }).__ext.restoreContext());
    await expect(page.locator('#ctxlost')).toBeHidden({ timeout: 15_000 });
    await page.click('#btn-resume');
    await waitState(page, 'playing');
    await waitSimTime(page, 0.5);
    const errs: string[] = [];
    page.on('pageerror', (e) => errs.push(e.message));
    await page.waitForTimeout(500);
    expect(errs).toEqual([]);
  });

  test('app switch (visibility hidden) auto-pauses', async ({ page }) => {
    await boot(page);
    await page.click('#btn-start');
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
    await expect(page.locator('#pause')).toBeVisible();
  });

  test('settings persist across reloads', async ({ page }) => {
    await boot(page);
    await page.click('#btn-settings');
    await page.selectOption('#set-quality', 'low');
    await page.check('#set-autofire');
    await page.reload();
    await page.waitForFunction(() => !!window.__DD__);
    const s = await page.evaluate(() => ({ q: window.__DD__!.quality.level, a: window.__DD__!.session.autoFire }));
    expect(s).toEqual({ q: 'low', a: true });
  });

  for (const vp of [
    { w: 1920, h: 1080 },
    { w: 1024, h: 768 },
    { w: 800, h: 450 },
  ]) {
    test(`layout fits ${vp.w}x${vp.h}`, async ({ page }) => {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await boot(page);
      for (const id of ['#btn-start', '#btn-settings']) {
        const b = (await page.locator(id).boundingBox())!;
        expect(b.y + b.height).toBeLessThanOrEqual(vp.h);
      }
      await page.click('#btn-start');
      await waitState(page, 'playing');
      for (const id of ['.hp', '#timer', '#btn-pause', '#ammo']) {
        const b = (await page.locator(id).boundingBox())!;
        expect(b.x).toBeGreaterThanOrEqual(0);
        expect(b.y).toBeGreaterThanOrEqual(0);
        expect(b.x + b.width).toBeLessThanOrEqual(vp.w);
        expect(b.y + b.height).toBeLessThanOrEqual(vp.h);
      }
      const size = await page.evaluate(() => ({ w: window.__DD__!.renderer.width, h: window.__DD__!.renderer.height }));
      expect(size).toEqual({ w: vp.w, h: vp.h });
    });
  }

  test('rendering performance vs enemy count (software WebGL – NOT representative of real GPUs) @perf', async ({ page }) => {
    test.setTimeout(240_000);
    await boot(page);
    const results: Record<string, unknown>[] = [];
    for (const quality of ['low', 'medium', 'high'] as const) {
      await page.evaluate((q) => window.__DD__!.applySettings({ quality: q }), quality);
      for (const n of [0, 50, 150]) {
        await page.evaluate(() => {
          const g = window.__DD__!;
          if (g.session.fsm.state !== 'menu') g.quitToMenu();
          g.startRound();
          g.session.player.invuln = 1e9;
          g.session.director.capOverride = 0; // keep count fixed during measurement
          g.perf.adaptive = false;
          g.renderer.setRenderScale(1);
        });
        await page.evaluate((k) => window.__DD__!.session.debugSpawn(k, 5, 18), n);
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
          return {
            avgMs: +avg.toFixed(1),
            fps: +(1000 / avg).toFixed(1),
            p95Ms: +frames[Math.floor(frames.length * 0.95)].toFixed(1),
            drawCalls: g.renderer.gl.info.render.calls,
            triangles: g.renderer.gl.info.render.triangles,
            alive: g.session.enemies.aliveCount,
            pixelRatio: g.renderer.pixelRatio,
          };
        });
        results.push({ quality, zombies: n, ...r });
      }
    }
    console.log(JSON.stringify(results, null, 1));
    fs.mkdirSync('test-results', { recursive: true });
    fs.writeFileSync('test-results/perf-swiftshader.json', JSON.stringify(results, null, 2));
    expect(results.length).toBe(9);
  });
});
