import { expect, type Page } from '@playwright/test';

export interface DDState {
  state: string;
  x: number;
  z: number;
  hp: number;
  shots: number;
  kills: number;
  alive: number;
  time: number;
  fps: number;
}

export async function boot(page: Page, errors: string[] = [], path = '/'): Promise<string[]> {
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });
  await page.goto(path);
  await page.waitForFunction(() => !!window.__DD__, null, { timeout: 45_000 });
  await expect(page.locator('#menu')).toBeVisible();
  return errors;
}

export function ddState(page: Page): Promise<DDState> {
  return page.evaluate(() => {
    const g = window.__DD__!;
    const s = g.session;
    return {
      state: s.fsm.state,
      x: s.player.x,
      z: s.player.z,
      hp: s.player.hp,
      shots: s.stats.shots,
      kills: s.stats.kills,
      alive: s.enemies.aliveCount,
      time: s.stats.time,
      fps: g.perf.fps,
    };
  });
}

export async function waitState(page: Page, state: string, timeout = 30_000): Promise<void> {
  await page.waitForFunction((st) => window.__DD__?.session.fsm.state === st, state, { timeout });
}

/** Wait until simulated round time advanced by `sec` (software rendering runs slower than real time). */
export async function waitSimTime(page: Page, sec: number, timeout = 60_000): Promise<void> {
  const t0 = await page.evaluate(() => window.__DD__!.session.stats.time);
  await page.waitForFunction((t) => window.__DD__!.session.stats.time >= t, t0 + sec, { timeout });
}
