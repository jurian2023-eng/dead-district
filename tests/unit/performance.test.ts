import { describe, it, expect } from 'vitest';
import { GameSession } from '../../src/game/GameSession';

/**
 * Simulation-only CPU benchmark (Node, no rendering). Gives an upper bound for the
 * gameplay cost per fixed step as enemy count grows. Rendering cost is measured separately
 * in the browser tests. Thresholds are deliberately generous (CI machines vary).
 */
describe('Simulation performance with growing enemy count', () => {
  const idle = { moveX: 0.3, moveZ: 0, aimX: 1, aimZ: 0, fire: true };
  for (const n of [25, 75, 150]) {
    it(`${n} zombies: average step time`, () => {
      const s = new GameSession({ seed: 11, maxZombies: 150 });
      s.startRound();
      s.player.invuln = 1e9;
      s.director.capOverride = n;
      s.debugSpawn(n, 4, 30);
      for (let i = 0; i < 60; i++) s.update(1 / 60, idle); // warm-up
      const steps = 300;
      const t0 = performance.now();
      for (let i = 0; i < steps; i++) {
        s.update(1 / 60, idle);
        if (s.enemies.aliveCount < n) s.debugSpawn(n - s.enemies.aliveCount, 15, 30);
      }
      const ms = (performance.now() - t0) / steps;
      console.log(`[perf] ${n} zombies: ${ms.toFixed(3)} ms / sim step (alive ${s.enemies.aliveCount})`);
      expect(ms).toBeLessThan(8);
    });
  }
});
