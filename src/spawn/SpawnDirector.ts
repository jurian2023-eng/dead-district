import { SPAWN } from '../config';
import type { Rng } from '../core/math';
import type { NavField } from '../world/NavField';
import type { EnemyKind } from '../entities/EnemyTypes';

export interface DifficultyParams {
  maxAlive: number;
  interval: number;
  hpMult: number;
  speedMult: number;
  /** probability that a regular spawn is a runner / brute (rest: walkers) */
  runnerShare: number;
  bruteShare: number;
  /** max brutes alive at once */
  maxBrutes: number;
}

/**
 * Difficulty curve as a pure function of elapsed round time (seconds). Phase 02:
 * walkers only at first, runners from 45 s (packs later), brutes from 120 s.
 */
export function difficultyAt(t: number, cap = SPAWN.hardCap): DifficultyParams {
  const p = Math.min(1, t / 300);
  const rp = t < SPAWN.runnersFrom ? 0 : Math.min(1, (t - SPAWN.runnersFrom) / 150);
  const bp = t < SPAWN.brutesFrom ? 0 : Math.min(1, (t - SPAWN.brutesFrom) / 150);
  return {
    maxAlive: Math.min(cap, Math.floor(SPAWN.baseMaxAlive + t * SPAWN.maxAlivePerSec)),
    interval: Math.max(SPAWN.minInterval, SPAWN.baseInterval - t * SPAWN.intervalDecayPerSec),
    hpMult: 1 + p * 0.7,
    speedMult: 1 + p * 0.18,
    runnerShare: t < SPAWN.runnersFrom ? 0 : 0.08 + rp * 0.24,
    bruteShare: t < SPAWN.brutesFrom ? 0 : 0.03 + bp * 0.05,
    maxBrutes: t < SPAWN.brutesFrom ? 0 : 1 + Math.floor(bp * 3),
  };
}

/** Boss phase: a thin trickle of support zombies, never an overwhelming horde. */
export function bossPhaseDifficulty(base: DifficultyParams): DifficultyParams {
  return { ...base, maxAlive: Math.min(base.maxAlive, SPAWN.bossPhaseMaxAlive), interval: Math.max(base.interval, SPAWN.bossPhaseInterval), bruteShare: 0, maxBrutes: 0 };
}

export interface SpawnContext {
  playerX: number;
  playerZ: number;
  aliveCount: number;
  /** optional: true if the point is currently visible on screen (avoid popping in view) */
  isVisible?: (x: number, z: number) => boolean;
  /** brutes currently alive (cap) */
  brutes?: number;
  /** boss fight in progress: reduced support spawning, no surges */
  bossPhase?: boolean;
  spawn: (x: number, z: number, p: DifficultyParams, kind: EnemyKind) => boolean;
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
    const base = difficultyAt(this.elapsed, this.capOverride);
    const p = ctx.bossPhase ? bossPhaseDifficulty(base) : base;
    let brutes = ctx.brutes ?? 0;
    const kindFor = (): EnemyKind => {
      const r = this.rng.next();
      if (r < p.bruteShare && brutes < p.maxBrutes) {
        brutes++;
        return 'brute';
      }
      return r < p.bruteShare + p.runnerShare ? 'runner' : 'walker';
    };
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
        if (pt && ctx.spawn(pt.x, pt.z, p, kindFor())) spawned++;
      }
    }
    if (ctx.bossPhase) {
      this.nextSurge = Math.max(this.nextSurge, this.elapsed + SPAWN.surgeEverySec);
    } else if (this.elapsed >= this.nextSurge) {
      this.nextSurge += SPAWN.surgeEverySec;
      this.surgeLevel++;
      surge = this.surgeLevel;
      const count = 5 + this.surgeLevel * 4;
      const anchor = this.findSpawnPoint(ctx.playerX, ctx.playerZ, ctx.isVisible);
      if (anchor) {
        for (let i = 0; i < count && ctx.aliveCount + spawned < Math.min(this.capOverride, p.maxAlive + count); i++) {
          const x = anchor.x + this.rng.range(-3, 3), z = anchor.z + this.rng.range(-3, 3);
          // later surges are partly runner packs
          const kind: EnemyKind = this.surgeLevel >= 2 && this.rng.chance(0.3) ? 'runner' : 'walker';
          if (this.nav.isWalkable(x, z) && Math.hypot(x - ctx.playerX, z - ctx.playerZ) >= SPAWN.minDist - 4 && ctx.spawn(x, z, p, kind)) spawned++;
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
  findSpawnPoint(px: number, pz: number, isVisible?: (x: number, z: number) => boolean, tries = 24, minDist: number = SPAWN.minDist, maxDist: number = SPAWN.maxDist): { x: number; z: number } | null {
    let fallback: { x: number; z: number } | null = null;
    for (let i = 0; i < tries; i++) {
      const a = this.rng.range(0, Math.PI * 2);
      const d = this.rng.range(minDist, maxDist);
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
