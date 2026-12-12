import { test, expect, type Page } from '@playwright/test';
import { boot, waitState, waitSimTime } from './helpers';

/**
 * Dynamic building occlusion (Phase 01.2) in the real game build.
 * Layout building #12 (occluder id 13) spans x 10.5..24, z 10.5..28 and is 12 m tall; standing
 * north of it puts it between camera (south) and player.
 */
const BEHIND = { x: 17.25, z: 7.6 };
const ID = 13;

async function startAt(page: Page, x: number, z: number, errors: string[] = []) {
  await boot(page, errors);
  await page.evaluate(() => window.__DD__!.startRound());
  await waitState(page, 'playing');
  await page.evaluate(({ x, z }) => {
    const g = window.__DD__!, s = g.session;
    s.autoFire = false;
    s.player.invuln = 1e9;
    s.director.capOverride = 0;
    s.enemies.clear();
    s.player.x = s.player.px = x;
    s.player.z = s.player.pz = z;
    g.rig.snapTo(x, z);
  }, { x, z });
}

const fadeOf = (page: Page, id: number) => page.evaluate((id) => window.__DD__!.occlusion.fade[id], id);

/** Samples the fade value once per animation frame for `ms`. */
const sampleFade = (page: Page, id: number, ms: number) =>
  page.evaluate(
    ({ id, ms }) =>
      new Promise<number[]>((res) => {
        const out: number[] = [];
        const t0 = performance.now();
        const step = () => {
          out.push(window.__DD__!.occlusion.fade[id]);
          if (performance.now() - t0 < ms) requestAnimationFrame(step);
          else res(out);
        };
        requestAnimationFrame(step);
      }),
    { id, ms },
  );

test('building between camera and player fades out fully, stays hidden, then returns', async ({ page }) => {
  const errors: string[] = [];
  await startAt(page, BEHIND.x, BEHIND.z, errors);
  await expect.poll(() => fadeOf(page, ID), { timeout: 10_000 }).toBe(1);
  const held = await sampleFade(page, ID, 1500);
  expect(Math.min(...held), 'no flicker while standing behind the building').toBe(1);
  // leave towards the intersection: building must come back
  await page.evaluate(() => {
    const s = window.__DD__!.session;
    s.player.x = s.player.px = 0;
    s.player.z = s.player.pz = -2;
    window.__DD__!.rig.snapTo(0, -2);
  });
  await expect.poll(() => fadeOf(page, ID), { timeout: 10_000 }).toBe(0);
  // no building may stay partially / permanently invisible once nothing blocks it
  await waitSimTime(page, 1.5);
  const st = await page.evaluate(() => {
    const o = window.__DD__!.occlusion;
    const partial = Array.from(o.fade).filter((f) => f > 0 && f < 1).length;
    const hidden = Array.from(o.fade).filter((f) => f === 1).length;
    return { partial, hidden, target: o.hiddenCount };
  });
  expect(st.partial).toBe(0);
  expect(st.hidden).toBe(st.target);
  expect(errors).toEqual([]);
});

test('hidden building still blocks movement and bullets', async ({ page }) => {
  await startAt(page, BEHIND.x, BEHIND.z);
  await expect.poll(() => fadeOf(page, ID), { timeout: 10_000 }).toBe(1);
  // zombie on the far side of the building, straight "below" the player
  await page.evaluate(() => {
    const g = window.__DD__!, s = g.session;
    s.player.x = s.player.px = 17.25;
    s.player.z = s.player.pz = 31;
    s.debugSpawn(1, 0.2, 0.8);
    s.player.x = s.player.px = 17.25;
    s.player.z = s.player.pz = 7.6;
    for (const z of s.enemies.list) z.speed = 0;
    // walk into the hidden wall and shoot through it
    (g as unknown as { gatherInput: () => unknown }).gatherInput = () => ({ moveX: 0, moveZ: 1, aimX: 0, aimZ: 1, fire: true });
  });
  await waitSimTime(page, 2);
  const r = await page.evaluate(() => {
    const s = window.__DD__!.session;
    const z = s.enemies.list[0];
    return { pz: s.player.z, shots: s.stats.shots, zHp: z ? z.hp : -1, zMax: z ? z.maxHp : -1, fade: window.__DD__!.occlusion.fade[13] };
  });
  expect(r.fade).toBe(1);
  expect(r.pz, 'player stopped at the north wall (z = 10.5)').toBeLessThan(10.5);
  expect(r.shots).toBeGreaterThan(2);
  expect(r.zMax).toBeGreaterThan(0);
  expect(r.zHp, 'bullets must not pass the hidden wall').toBe(r.zMax);
});

test('fast run along the building edge does not flicker', async ({ page }) => {
  await startAt(page, 4, 7.6);
  // sprint east along the north wall past the building's corner and back
  const run = async (dir: 1 | -1, ms: number) =>
    page.evaluate(
      ({ dir, ms }) =>
        new Promise<number[]>((res) => {
          const g = window.__DD__! as unknown as { gatherInput: () => unknown; occlusion: { fade: Float32Array } };
          g.gatherInput = () => ({ moveX: dir, moveZ: 0, aimX: 0, aimZ: 0, fire: false });
          const out: number[] = [];
          const t0 = performance.now();
          const step = () => {
            out.push(g.occlusion.fade[13]);
            if (performance.now() - t0 < ms) requestAnimationFrame(step);
            else res(out);
          };
          requestAnimationFrame(step);
        }),
      { dir, ms },
    );
  const trace = [...(await run(1, 5000)), ...(await run(-1, 5000))];
  // count direction reversals of the fade value: one fade-out + one fade-in per pass at most
  let changes = 0, dir = 0;
  for (let i = 1; i < trace.length; i++) {
    const d = Math.sign(trace[i] - trace[i - 1]);
    if (d && dir && d !== dir) changes++;
    if (d) dir = d;
  }
  expect(Math.max(...trace)).toBe(1);
  expect(changes).toBeLessThanOrEqual(4);
});

test('works on every graphics quality level (Lambert on low, PBR otherwise)', async ({ page }) => {
  test.setTimeout(120_000);
  for (const q of ['low', 'medium', 'high'] as const) {
    const errors: string[] = [];
    await boot(page, errors);
    await page.evaluate((q) => window.__DD__!.applySettings({ quality: q }), q);
    await page.reload(); // material type is chosen at startup
    await startAt(page, BEHIND.x, BEHIND.z, errors);
    expect(await page.evaluate(() => window.__DD__!.quality.level)).toBe(q);
    await expect.poll(() => fadeOf(page, ID), { timeout: 10_000 }).toBe(1);
    await waitSimTime(page, 0.5);
    expect(errors, `quality ${q}`).toEqual([]);
    page.removeAllListeners('pageerror');
    page.removeAllListeners('console');
  }
});
