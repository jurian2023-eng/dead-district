import { SPAWN } from '../config';
import type { Rng } from '../core/math';
import type { NavField } from '../world/NavField';

export interface DifficultyParams {
  maxAlive: number;
  interval: number;
  hpMult: number;
  speedMult: number;
}

/** Difficulty curve as a pure function of elapsed round time (seconds). */
export function difficultyAt(t: number, cap = SPAWN.hardCap): DifficultyParams {
  const p = Math.min(1, t / 300);
  return {
    maxAlive: Math.min(cap, Math.floor(SPAWN.baseMaxAlive + t * SPAWN.maxAlivePerSec)),
    interval: Math.max(SPAWN.minInterval, SPAWN.baseInterval - t * SPAWN.intervalDecayPerSec),
    hpMult: 1 + p * 0.6,
    speedMult: 1 + p * 0.22,
  };
}

export interface SpawnContext {
  playerX: number;
  playerZ: number;
  aliveCount: number;
  /** optional: true if the point is currently visible on screen (avoid popping in view) */
  isVisible?: (x: number, z: number) => boolean;
  spawn: (x: number, z: number, p: DifficultyParams) => boolean;
}

/**
 * Spawn director: paces zombie spawning with an escalating curve plus periodic "surges"
 * (a burst of zombies from one direction). Spawn points are chosen out of view,
 * on walkable, player-reachable cells.
 */
export class SpawnDirector {
  elapsed = 0;
  private timer = 0;
  private nextSurge: number = SPAWN.surgeEverySec;
  surgeLevel = 0;
  capOverride = SPAWN.hardCap;
  totalSpawned = 0;

  constructor(private readonly nav: NavField, private readonly rng: Rng) {}

  reset(): void {
    this.elapsed = 0;
    this.timer = 1.0; // short grace period at round start
    this.nextSurge = SPAWN.surgeEverySec;
    this.surgeLevel = 0;
    this.totalSpawned = 0;
  }

  /** Returns number of zombies spawned this update. */
  update(dt: number, ctx: SpawnContext): { spawned: number; surge: number } {
    this.elapsed += dt;
    const p = difficultyAt(this.elapsed, this.capOverride);
    let spawned = 0;
    let surge = 0;
    this.timer -= dt;
    if (this.timer <= 0) {
      this.timer += p.interval;
      if (this.timer < 0) this.timer = p.interval;
      // spawn small groups later in the round
      const group = 1 + (this.elapsed > 90 && this.rng.chance(0.35) ? 1 : 0) + (this.elapsed > 180 && this.rng.chance(0.3) ? 1 : 0);
      for (let i = 0; i < group && ctx.aliveCount + spawned < p.maxAlive; i++) {
        const pt = this.findSpawnPoint(ctx.playerX, ctx.playerZ, ctx.isVisible);
        if (pt && ctx.spawn(pt.x, pt.z, p)) spawned++;
      }
    }
    if (this.elapsed >= this.nextSurge) {
      this.nextSurge += SPAWN.surgeEverySec;
      this.surgeLevel++;
      surge = this.surgeLevel;
      const count = 5 + this.surgeLevel * 4;
      const anchor = this.findSpawnPoint(ctx.playerX, ctx.playerZ, ctx.isVisible);
      if (anchor) {
        for (let i = 0; i < count && ctx.aliveCount + spawned < Math.min(this.capOverride, p.maxAlive + count); i++) {
          const x = anchor.x + this.rng.range(-3, 3), z = anchor.z + this.rng.range(-3, 3);
          if (this.nav.isWalkable(x, z) && ctx.spawn(x, z, p)) spawned++;
        }
      }
    }
    this.totalSpawned += spawned;
    return { spawned, surge };
  }

  /**
   * Find a spawn point at distance [minDist,maxDist] from the player: walkable, reachable via the
   * flow field (path distance finite) and preferably not visible on screen.
   */
  findSpawnPoint(px: number, pz: number, isVisible?: (x: number, z: number) => boolean, tries = 24): { x: number; z: number } | null {
    let fallback: { x: number; z: number } | null = null;
    for (let i = 0; i < tries; i++) {
      const a = this.rng.range(0, Math.PI * 2);
      const d = this.rng.range(SPAWN.minDist, SPAWN.maxDist);
      const x = px + Math.sin(a) * d, z = pz + Math.cos(a) * d;
      if (!this.nav.isWalkable(x, z)) continue;
      if (!Number.isFinite(this.nav.distanceAt(x, z))) continue;
      if (isVisible && isVisible(x, z)) {
        fallback ??= { x, z };
        continue;
      }
      return { x, z };
    }
    return fallback;
  }
}
