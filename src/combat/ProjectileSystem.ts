import { ObjectPool } from '../core/ObjectPool';
import { segCircle, type CollisionWorld } from '../world/CollisionWorld';
import type { EnemyManager } from '../entities/EnemyManager';
import type { Zombie } from '../entities/Zombie';
import type { EventBus } from '../core/EventBus';
import type { WeaponDef } from './Weapons';
import { computeDamage } from './Damage';

export interface Bullet {
  active: boolean;
  x: number;
  z: number;
  px: number; // previous position (for tracer rendering)
  pz: number;
  dx: number;
  dz: number;
  travelled: number;
  def: WeaponDef | null;
  life: number;
  // resolved at fire time (weapon × upgrades × temporary boosts)
  damage: number;
  critChance: number;
  critMult: number;
  range: number;
  knockback: number;
  pierceLeft: number;
  /** ids of zombies already hit by this bullet (pierce never hits the same target twice) */
  hitIds: number[];
}

/** Upgrade / boost modifiers applied to a shot. */
export interface ShotMods {
  damageMult: number;
  critChanceAdd: number;
  critDamageAdd: number;
  rangeMult: number;
  knockbackMult: number;
  pierce: number;
}

export const NO_SHOT_MODS: ShotMods = { damageMult: 1, critChanceAdd: 0, critDamageAdd: 0, rangeMult: 1, knockbackMult: 1, pierce: 0 };

/**
 * Pooled projectiles with swept-segment collision (no tunnelling at high speeds).
 * Bullets are tested against static obstacles and zombies via the enemy spatial hash.
 */
export class ProjectileSystem {
  readonly pool: ObjectPool<Bullet>;
  readonly impacts: { x: number; z: number; t: number }[] = [];
  private near: Zombie[] = [];
  hits = 0;

  constructor(max: number, private readonly events: EventBus, private readonly rand: () => number = Math.random) {
    this.pool = new ObjectPool<Bullet>(
      () => ({
        active: false, x: 0, z: 0, px: 0, pz: 0, dx: 0, dz: 1, travelled: 0, def: null, life: 0,
        damage: 0, critChance: 0, critMult: 1, range: 0, knockback: 0, pierceLeft: 0, hitIds: [],
      }),
      (b) => {
        b.active = false;
        b.def = null;
        b.hitIds.length = 0;
      },
      max,
      max,
    );
  }

  /** Spawns all pellets of one shot. Returns the number of bullets created. */
  fire(def: WeaponDef, x: number, z: number, dirX: number, dirZ: number, mods: ShotMods = NO_SHOT_MODS): number {
    let n = 0;
    for (let p = 0; p < def.pellets; p++) {
      const b = this.pool.acquire();
      if (!b) return n;
      n++;
      const a = Math.atan2(dirX, dirZ) + (this.rand() * 2 - 1) * def.spread;
      b.active = true;
      b.x = b.px = x;
      b.z = b.pz = z;
      b.dx = Math.sin(a);
      b.dz = Math.cos(a);
      b.travelled = 0;
      b.def = def;
      b.life = 0;
      b.damage = def.damage * mods.damageMult;
      b.critChance = Math.min(0.95, def.critChance + mods.critChanceAdd);
      b.critMult = def.critMultiplier + mods.critDamageAdd;
      b.range = def.range * mods.rangeMult;
      b.knockback = def.knockback * mods.knockbackMult;
      b.pierceLeft = Math.max(0, Math.floor(def.pierce + mods.pierce));
      b.hitIds.length = 0;
    }
    return n;
  }

  clear(): void {
    this.pool.releaseAll();
    this.hits = 0;
  }

  update(dt: number, world: CollisionWorld, enemies: EnemyManager): void {
    for (const b of this.pool.active) { // deleting the current element during Set iteration is safe
      const def = b.def!;
      b.life += dt;
      const step = Math.min(def.bulletSpeed * dt, b.range - b.travelled);
      const x1 = b.x + b.dx * step, z1 = b.z + b.dz * step;
      b.px = b.x;
      b.pz = b.z;
      // static obstacle
      const tw = world.raycast(b.x, b.z, x1, z1);
      // zombies
      let best: Zombie | null = null, bestT = tw >= 0 ? tw : 2;
      const mx = (b.x + x1) / 2, mz = (b.z + z1) / 2;
      const near = enemies.hash.query(mx, mz, step / 2 + 1, this.near);
      for (let i = 0; i < near.length; i++) {
        const zb = near[i];
        if (!zb.alive || (b.hitIds.length && b.hitIds.includes(zb.id))) continue;
        const t = segCircle(b.x, b.z, x1, z1, zb.x, zb.z, zb.radius + 0.08);
        if (t >= 0 && t < bestT) {
          bestT = t;
          best = zb;
        }
      }
      if (best) {
        const hx = b.x + (x1 - b.x) * bestT, hz = b.z + (z1 - b.z) * bestT;
        const rm = b.range / def.range; // falloff distances scale with range upgrades
        const dmg = computeDamage({
          base: b.damage,
          distance: b.travelled + step * bestT,
          falloffStart: def.falloffStart * rm,
          falloffEnd: def.falloffEnd * rm,
          minFalloff: def.minFalloff,
          critChance: b.critChance,
          critMultiplier: b.critMult,
          roll: this.rand(),
        });
        const killed = enemies.damage(best, dmg.amount, b.dx, b.dz, b.knockback, dmg.crit);
        this.hits++;
        if (killed) this.events.emit('zombieKilled', { x: best.x, z: best.z, total: 0, type: best.type.id, xp: best.type.xp });
        if (b.pierceLeft > 0) {
          // continue through the target: advance to the hit point, keep flying
          b.pierceLeft--;
          b.hitIds.push(best.id);
          b.travelled += step * bestT;
          b.x = hx + b.dx * 0.01;
          b.z = hz + b.dz * 0.01;
          continue;
        }
        b.x = hx;
        b.z = hz;
        this.pool.release(b);
        continue;
      }
      if (tw >= 0) {
        b.x = b.x + (x1 - b.x) * tw;
        b.z = b.z + (z1 - b.z) * tw;
        this.events.emit('bulletImpact', { x: b.x, z: b.z });
        this.pool.release(b);
        continue;
      }
      b.x = x1;
      b.z = z1;
      b.travelled += step;
      if (b.travelled >= b.range - 1e-6) this.pool.release(b);
    }
  }
}
