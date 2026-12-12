import { describe, it, expect } from 'vitest';
import { SpawnDirector, difficultyAt } from '../../src/spawn/SpawnDirector';
import { GameStateMachine } from '../../src/state/GameStateMachine';
import { NavField } from '../../src/world/NavField';
import { buildCollision } from '../../src/world/buildCollision';
import { createDistrictLayout } from '../../src/world/WorldLayout';
import { Rng } from '../../src/core/math';
import { SPAWN } from '../../src/config';
import { GameSession } from '../../src/game/GameSession';

const layout = createDistrictLayout();
const world = buildCollision(layout);
const nav = new NavField(world);
nav.update(0, 0);

describe('Difficulty curve', () => {
  it('escalates monotonically over the round', () => {
    let prev = difficultyAt(0);
    for (let t = 10; t <= 300; t += 10) {
      const d = difficultyAt(t);
      expect(d.maxAlive).toBeGreaterThanOrEqual(prev.maxAlive);
      expect(d.interval).toBeLessThanOrEqual(prev.interval);
      expect(d.hpMult).toBeGreaterThanOrEqual(prev.hpMult);
      prev = d;
    }
    expect(difficultyAt(300).maxAlive).toBeGreaterThan(difficultyAt(0).maxAlive * 5);
    expect(difficultyAt(300, 40).maxAlive).toBe(40);
  });
});

describe('SpawnDirector', () => {
  it('spawn points are walkable, reachable, in the distance band and off-screen when possible', () => {
    const d = new SpawnDirector(nav, new Rng(9));
    const visible = (x: number, z: number) => Math.abs(x) < 15 && Math.abs(z) < 12;
    for (let i = 0; i < 200; i++) {
      const pt = d.findSpawnPoint(0, 0, visible)!;
      expect(pt).not.toBeNull();
      const dist = Math.hypot(pt.x, pt.z);
      expect(dist).toBeGreaterThanOrEqual(SPAWN.minDist - 1e-6);
      expect(dist).toBeLessThanOrEqual(SPAWN.maxDist + 1e-6);
      expect(nav.isWalkable(pt.x, pt.z)).toBe(true);
      expect(Number.isFinite(nav.distanceAt(pt.x, pt.z))).toBe(true);
      expect(visible(pt.x, pt.z)).toBe(false);
    }
  });

  it('never exceeds maxAlive and spawns surges every minute', () => {
    const d = new SpawnDirector(nav, new Rng(3));
    d.reset();
    let alive = 0, surges = 0;
    for (let t = 0; t < 130; t += 1 / 30) {
      const res = d.update(1 / 30, { playerX: 0, playerZ: 0, aliveCount: alive, spawn: () => true });
      alive += res.spawned;
      if (res.surge) surges++;
      const cap = difficultyAt(d.elapsed).maxAlive + 5 + d.surgeLevel * 4;
      expect(alive).toBeLessThanOrEqual(cap);
    }
    expect(surges).toBe(2);
    expect(alive).toBeGreaterThan(20);
  });
});

describe('GameStateMachine', () => {
  it('allows only valid transitions', () => {
    const f = new GameStateMachine();
    expect(f.state).toBe('boot');
    expect(f.transition('playing')).toBe(false);
    expect(f.transition('menu')).toBe(true);
    expect(f.transition('paused')).toBe(false);
    expect(f.transition('playing')).toBe(true);
    expect(f.transition('paused')).toBe(true);
    expect(f.transition('gameover')).toBe(false);
    expect(f.transition('playing')).toBe(true);
    expect(f.transition('gameover')).toBe(true);
    expect(f.transition('playing')).toBe(true);
  });
});

describe('GameSession states', () => {
  const idle = { moveX: 0, moveZ: 0, aimX: 0, aimZ: 0, fire: false };
  it('pause freezes simulation; resume continues', () => {
    const s = new GameSession({ seed: 5 });
    s.startRound();
    for (let i = 0; i < 60; i++) s.update(1 / 60, idle);
    expect(s.pause()).toBe(true);
    const t = s.stats.time;
    for (let i = 0; i < 60; i++) s.update(1 / 60, idle);
    expect(s.stats.time).toBe(t);
    expect(s.startRound()).toBe(false); // cannot restart from pause directly
    expect(s.resume()).toBe(true);
    s.update(1 / 60, idle);
    expect(s.stats.time).toBeGreaterThan(t);
  });
  it('surviving the 5-minute survival phase leads into the boss fight (not straight to victory)', () => {
    const s = new GameSession({ seed: 6 });
    s.startRound();
    s.player.invuln = 1e9; // god mode for this test
    for (let i = 0; i < 60 * 306; i++) {
      if (s.fsm.state === 'levelup') s.chooseUpgrade(0);
      else s.update(1 / 60, idle);
      if (s.phase === 'boss') break;
    }
    expect(s.fsm.state).toBe('playing');
    expect(s.phase).toBe('boss');
    expect(s.boss?.alive).toBe(true);
    expect(s.lastResult).toBeNull();
  });
  it('quit to menu clears enemies', () => {
    const s = new GameSession({ seed: 7 });
    s.startRound();
    s.debugSpawn(10);
    s.pause();
    expect(s.quitToMenu()).toBe(true);
    expect(s.enemies.list.length).toBe(0);
    expect(s.fsm.state).toBe('menu');
  });
});
