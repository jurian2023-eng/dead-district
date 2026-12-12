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
}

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
      () => ({ active: false, x: 0, z: 0, px: 0, pz: 0, dx: 0, dz: 1, travelled: 0, def: null, life: 0 }),
      (b) => {
        b.active = false;
        b.def = null;
      },
      max,
      max,
    );
  }

  fire(def: WeaponDef, x: number, z: number, dirX: number, dirZ: number): void {
    for (let p = 0; p < def.pellets; p++) {
      const b = this.pool.acquire();
      if (!b) return;
      const a = Math.atan2(dirX, dirZ) + (this.rand() * 2 - 1) * def.spread;
      b.active = true;
      b.x = b.px = x;
      b.z = b.pz = z;
      b.dx = Math.sin(a);
      b.dz = Math.cos(a);
      b.travelled = 0;
      b.def = def;
      b.life = 0;
    }
  }

  clear(): void {
    this.pool.releaseAll();
    this.hits = 0;
  }

  update(dt: number, world: CollisionWorld, enemies: EnemyManager): void {
    for (const b of this.pool.active) { // deleting the current element during Set iteration is safe
      const def = b.def!;
      b.life += dt;
      const step = Math.min(def.bulletSpeed * dt, def.range - b.travelled);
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
        if (!zb.alive) continue;
        const t = segCircle(b.x, b.z, x1, z1, zb.x, zb.z, zb.radius + 0.08);
        if (t >= 0 && t < bestT) {
          bestT = t;
          best = zb;
        }
      }
      if (best) {
        const hx = b.x + (x1 - b.x) * bestT, hz = b.z + (z1 - b.z) * bestT;
        const dmg = computeDamage({
          base: def.damage,
          distance: b.travelled + step * bestT,
          falloffStart: def.falloffStart,
          falloffEnd: def.falloffEnd,
          minFalloff: def.minFalloff,
          critChance: def.critChance,
          critMultiplier: def.critMultiplier,
          roll: this.rand(),
        });
        const killed = enemies.damage(best, dmg.amount, b.dx, b.dz, def.knockback);
        this.hits++;
        if (killed) this.events.emit('zombieKilled', { x: best.x, z: best.z, total: 0 });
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
      if (b.travelled >= def.range - 1e-6) this.pool.release(b);
    }
  }
}
