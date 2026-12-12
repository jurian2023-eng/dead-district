import { ObjectPool } from '../core/ObjectPool';
import { SpatialHash } from '../core/SpatialHash';
import { rotateTowards, yawFromDir } from '../core/math';
import type { EventBus } from '../core/EventBus';
import type { CollisionWorld } from '../world/CollisionWorld';
import type { NavField } from '../world/NavField';
import type { Player } from './Player';
import { Zombie } from './Zombie';
import { BOSS, type EnemyTypeDef } from './EnemyTypes';
import { applyDamage } from '../combat/Damage';

export const DEATH_DURATION = 2.4;
const SEPARATION_RADIUS = 1.1;
const DIRECT_CHASE_DIST = 7;

/**
 * Owns all zombies: pooling, AI (flow-field chase + direct pursuit), separation,
 * attacks, hit reactions and death. Bosses / special types plug in via EnemyTypeDef.
 */
export class EnemyManager {
  readonly pool: ObjectPool<Zombie>;
  readonly hash = new SpatialHash<Zombie>(2);
  readonly list: Zombie[] = []; // stable iteration order (active only)
  private near: Zombie[] = [];
  private tmp = { x: 0, z: 0 };
  aliveCount = 0;

  constructor(max: number, private readonly events: EventBus, private readonly rand: () => number = Math.random) {
    this.pool = new ObjectPool(() => new Zombie(), (z) => (z.active = false), max, Math.min(max, 64));
  }

  spawn(type: EnemyTypeDef, x: number, z: number, hpMult = 1, speedMult = 1): Zombie | null {
    const zb = this.pool.acquire();
    if (!zb) return null;
    zb.init(type, x, z, hpMult, speedMult, this.rand);
    this.list.push(zb);
    return zb;
  }

  /**
   * Frees one pool slot when the pool is exhausted (e.g. so the boss can always spawn):
   * recycles the farthest dying body first, otherwise the farthest living non-boss enemy.
   */
  freeSlot(px: number, pz: number): boolean {
    let idx = -1, best = -Infinity;
    for (let i = 0; i < this.list.length; i++) {
      const zb = this.list[i];
      if (zb.type.boss) continue;
      const score = (zb.alive ? 0 : 1e6) + (zb.x - px) ** 2 + (zb.z - pz) ** 2;
      if (score > best) {
        best = score;
        idx = i;
      }
    }
    if (idx < 0) return false;
    const zb = this.list[idx];
    if (zb.alive) this.aliveCount = Math.max(0, this.aliveCount - 1);
    this.list[idx] = this.list[this.list.length - 1];
    this.list.pop();
    this.pool.release(zb);
    return true;
  }

  clear(): void {
    this.pool.releaseAll();
    this.list.length = 0;
    this.aliveCount = 0;
  }

  /** Rebuild broad-phase (call after positions change, before bullet tests). */
  rebuildHash(): void {
    this.hash.clear();
    for (let i = 0; i < this.list.length; i++) if (this.list[i].alive) this.hash.insert(this.list[i]);
  }

  /** Apply damage from any source. Returns true when this killed the zombie. */
  damage(zb: Zombie, amount: number, dirX: number, dirZ: number, knockback: number, crit = false): boolean {
    if (!zb.alive) return false;
    zb.hp = applyDamage(zb.hp, amount);
    zb.flash = 0.12;
    zb.lastCrit = crit;
    const kb = knockback / zb.type.mass;
    zb.kx += dirX * kb;
    zb.kz += dirZ * kb;
    const killed = zb.hp <= 0;
    if (killed) {
      zb.state = 'dying';
      zb.stateTime = 0;
      zb.deathTime = 0;
      zb.deathYaw = yawFromDir(dirX, dirZ);
      this.aliveCount--;
    } else if (!zb.type.noStagger && (zb.state !== 'attack' || zb.stateTime < zb.type.windup * 0.5)) {
      zb.state = 'stagger';
      zb.stateTime = 0;
    }
    this.events.emit('zombieHit', { x: zb.x, z: zb.z, damage: amount, dirX, dirZ, killed, crit, kind: zb.type.id });
    return killed;
  }

  update(dt: number, player: Player, world: CollisionWorld, nav: NavField): void {
    const list = this.list;
    this.rebuildHash();
    let alive = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      const zb = list[i];
      zb.px = zb.x;
      zb.pz = zb.z;
      zb.stateTime += dt;
      if (zb.flash > 0) zb.flash -= dt;
      if (zb.state === 'dying') {
        zb.deathTime += dt;
        // slide out knockback
        zb.x += zb.kx * dt;
        zb.z += zb.kz * dt;
        zb.kx *= Math.exp(-6 * dt);
        zb.kz *= Math.exp(-6 * dt);
        if (zb.deathTime >= DEATH_DURATION) {
          list[i] = list[list.length - 1];
          list.pop();
          this.pool.release(zb);
        }
        continue;
      }
      alive++;
      this.think(zb, dt, player, world, nav);
    }
    this.aliveCount = alive;
  }

  private hurtPlayer(player: Player, amount: number): void {
    if (player.takeDamage(amount)) this.events.emit('playerHit', { damage: player.lastDamage, hp: player.hp });
    if (!player.alive) this.events.emit('playerDied', {});
  }

  /**
   * THE BUTCHER's special attacks. Returns true while a special attack controls the boss
   * (movement handled here), false to fall through to the normal chase / melee logic.
   *  - SLAM: 1.1 s windup with ground ring, then damage inside the ring → step out to dodge.
   *  - CHARGE: 0.9 s aim with a warning lane, then a straight rush → side-step to dodge;
   *    hitting a wall or finishing leaves him standing still (punish window).
   *  - ROAR (below 50 % HP): summons a few adds.
   */
  private thinkBoss(zb: Zombie, dt: number, player: Player, world: CollisionWorld, distP: number, dxp: number, dzp: number): boolean {
    const enraged = zb.hp < zb.maxHp * BOSS.enrage;
    if (zb.special === 'none') {
      zb.nextSpecial -= dt;
      if (zb.nextSpecial > 0 || !player.alive || zb.state === 'attack') return false;
      // choose the next special: slam when close, charge at range, roar in phase 2
      const phase2 = zb.hp < zb.maxHp * BOSS.phase2;
      let next: 'slam' | 'charge' | 'roar' = distP < BOSS.slamRadius + 1 ? 'slam' : 'charge';
      if (phase2 && zb.specialCount % 3 === 2) next = 'roar';
      else if (zb.specialCount % 2 === 1 && distP < 9) next = next === 'slam' ? 'charge' : 'slam';
      zb.special = next;
      zb.specialTime = 0;
      zb.specialHit = false;
      zb.specialCount++;
      zb.state = 'chase';
      zb.stateTime = 0;
      if (next === 'charge') {
        zb.chargeX = dxp / distP;
        zb.chargeZ = dzp / distP;
      }
      this.events.emit('bossTelegraph', { kind: next, x: zb.x, z: zb.z, dirX: zb.chargeX, dirZ: zb.chargeZ });
    }
    zb.specialTime += dt;
    zb.vx = zb.vz = 0;
    const st = zb.specialTime;
    switch (zb.special) {
      case 'slam':
        zb.yaw = rotateTowards(zb.yaw, yawFromDir(dxp, dzp), 2 * dt);
        if (st >= BOSS.slamWindup && !zb.specialHit) {
          zb.specialHit = true;
          const hit = player.alive && distP <= BOSS.slamRadius + player.radius;
          if (hit) this.hurtPlayer(player, BOSS.slamDamage);
          this.events.emit('bossSlam', { x: zb.x, z: zb.z, radius: BOSS.slamRadius, hit });
        }
        if (st >= BOSS.slamWindup + BOSS.slamRecover) this.endSpecial(zb, enraged);
        return true;
      case 'charge': // aiming: track the player slowly, lane follows
        if (st < BOSS.chargeWindup * 0.6) {
          const a = rotateTowards(Math.atan2(zb.chargeX, zb.chargeZ), yawFromDir(dxp, dzp), 1.2 * dt);
          zb.chargeX = Math.sin(a);
          zb.chargeZ = Math.cos(a);
        }
        zb.yaw = Math.atan2(zb.chargeX, zb.chargeZ);
        if (st >= BOSS.chargeWindup) {
          zb.special = 'charging';
          zb.specialTime = 0;
          this.events.emit('bossCharge', { x: zb.x, z: zb.z, dirX: zb.chargeX, dirZ: zb.chargeZ });
        }
        return true;
      case 'charging': {
        const sp = BOSS.chargeSpeed;
        const ox = zb.x, oz = zb.z;
        world.resolveCircle(zb.x + zb.chargeX * sp * dt, zb.z + zb.chargeZ * sp * dt, zb.radius, this.tmp);
        zb.x = this.tmp.x;
        zb.z = this.tmp.z;
        const moved = Math.hypot(zb.x - ox, zb.z - oz);
        zb.animPhase += moved * 1.6;
        if (!zb.specialHit && player.alive && Math.hypot(player.x - zb.x, player.z - zb.z) < zb.radius + player.radius + 0.25) {
          zb.specialHit = true;
          this.hurtPlayer(player, BOSS.chargeDamage);
        }
        if (st >= BOSS.chargeMaxTime || moved < sp * dt * 0.3) {
          zb.special = 'recover';
          zb.specialTime = 0;
          this.events.emit('bossSlam', { x: zb.x, z: zb.z, radius: 0, hit: false });
        }
        return true;
      }
      case 'recover':
        if (st >= BOSS.chargeRecover) this.endSpecial(zb, enraged);
        return true;
      case 'roar':
        if (st >= BOSS.roarWindup && !zb.specialHit) {
          zb.specialHit = true;
          this.events.emit('bossRoar', { x: zb.x, z: zb.z, count: BOSS.roarAdds });
        }
        if (st >= BOSS.roarWindup + 0.4) this.endSpecial(zb, enraged);
        return true;
    }
    return false;
  }

  private endSpecial(zb: Zombie, enraged: boolean): void {
    zb.special = 'none';
    zb.specialTime = 0;
    zb.nextSpecial = (BOSS.specialMin + this.rand() * (BOSS.specialMax - BOSS.specialMin)) * (enraged ? BOSS.enrageCooldown : 1);
  }

  private think(zb: Zombie, dt: number, player: Player, world: CollisionWorld, nav: NavField): void {
    const t = zb.type;
    const dxp = player.x - zb.x, dzp = player.z - zb.z;
    const distP = Math.hypot(dxp, dzp) || 1e-6;
    if (t.boss && this.thinkBoss(zb, dt, player, world, distP, dxp, dzp)) return;
    const reach = zb.radius + player.radius + t.attackRange;
    let desX = 0, desZ = 0;
    let speedF = 1;

    if (zb.attackCooldown > 0) zb.attackCooldown -= dt;

    if (zb.state === 'stagger') {
      speedF = 0;
      if (zb.stateTime >= t.staggerTime) {
        zb.state = 'chase';
        zb.stateTime = 0;
      }
    } else if (zb.state === 'attack') {
      speedF = 0.15;
      desX = dxp / distP;
      desZ = dzp / distP;
      if (!zb.attackHit && zb.stateTime >= t.windup) {
        zb.attackHit = true;
        if (player.alive && distP <= reach + 0.35) this.hurtPlayer(player, t.damage);
        this.events.emit('zombieAttack', { x: zb.x, z: zb.z, kind: t.id });
      }
      if (zb.stateTime >= t.windup + 0.35) {
        zb.state = 'chase';
        zb.stateTime = 0;
        zb.attackCooldown = t.cooldown;
      }
    } else {
      // chase
      if (player.alive && distP <= reach && zb.attackCooldown <= 0) {
        zb.state = 'attack';
        zb.stateTime = 0;
        zb.attackHit = false;
      }
      if (!player.alive) {
        // wander/feast: slowly gather around the body
        speedF = distP > 2 ? 0.4 : 0;
      }
      if (distP < DIRECT_CHASE_DIST && world.hasLineOfSight(zb.x, zb.z, player.x, player.z)) {
        desX = dxp / distP;
        desZ = dzp / distP;
      } else {
        const ci = nav.cellOf(zb.x, zb.z);
        if (ci >= 0 && (nav.dirX[ci] !== 0 || nav.dirZ[ci] !== 0)) {
          desX = nav.dirX[ci];
          desZ = nav.dirZ[ci];
        } else {
          desX = dxp / distP;
          desZ = dzp / distP;
        }
      }
      if (distP < reach * 0.8) speedF = 0; // don't push into the player
    }

    // separation from neighbours (soft steering + hard overlap fix)
    let sx = 0, sz = 0;
    const sepR = Math.max(SEPARATION_RADIUS, zb.radius + 0.75); // big enemies push further
    const near = this.hash.query(zb.x, zb.z, sepR, this.near);
    for (let j = 0; j < near.length; j++) {
      const o = near[j];
      if (o === zb) continue;
      const ox = zb.x - o.x, oz = zb.z - o.z;
      const d2 = ox * ox + oz * oz;
      const minD = zb.radius + o.radius;
      if (d2 > sepR * sepR || d2 === 0) {
        if (d2 === 0) { sx += (zb.id % 2 ? 1 : -1) * 0.5; }
        continue;
      }
      const d = Math.sqrt(d2);
      const w = (sepR - d) / sepR;
      sx += (ox / d) * w;
      sz += (oz / d) * w;
      if (d < minD) {
        // positional correction (half each; the other zombie applies its half when processed)
        const pen = (minD - d) * 0.5;
        zb.x += (ox / d) * pen;
        zb.z += (oz / d) * pen;
      }
    }
    desX += sx * 1.4;
    desZ += sz * 1.4;
    const dl = Math.hypot(desX, desZ);
    if (dl > 1) {
      desX /= dl;
      desZ /= dl;
    }

    if (t.boss && zb.hp < zb.maxHp * BOSS.enrage) speedF *= BOSS.enrageSpeed;
    const targetVx = desX * zb.speed * speedF, targetVz = desZ * zb.speed * speedF;
    const k = Math.min(1, 8 * dt);
    zb.vx += (targetVx - zb.vx) * k;
    zb.vz += (targetVz - zb.vz) * k;
    const decay = Math.exp(-7 * dt);
    zb.kx *= decay;
    zb.kz *= decay;
    const ox = zb.x, oz = zb.z;
    world.resolveCircle(zb.x + (zb.vx + zb.kx) * dt, zb.z + (zb.vz + zb.kz) * dt, zb.radius, this.tmp);
    zb.x = this.tmp.x;
    zb.z = this.tmp.z;
    // keep zombies from being pushed inside the player
    const px = zb.x - player.x, pz = zb.z - player.z;
    const pd = Math.hypot(px, pz), minPd = zb.radius + player.radius;
    if (pd < minPd && pd > 1e-6) {
      zb.x = player.x + (px / pd) * minPd;
      zb.z = player.z + (pz / pd) * minPd;
    }
    const moved = Math.hypot(zb.x - ox, zb.z - oz);
    zb.animPhase += moved * 2.2 + dt * 0.6;
    // stuck detection: nudge sideways if not progressing while chasing
    if (zb.state === 'chase' && speedF > 0 && moved < zb.speed * dt * 0.15) {
      zb.stuckTime += dt;
      if (zb.stuckTime > 0.8) {
        zb.kx += -desZ * 1.5 * (zb.id % 2 ? 1 : -1);
        zb.kz += desX * 1.5 * (zb.id % 2 ? 1 : -1);
        zb.stuckTime = 0;
      }
    } else zb.stuckTime = 0;
    const faceX = zb.state === 'attack' ? dxp : zb.vx, faceZ = zb.state === 'attack' ? dzp : zb.vz;
    if (Math.abs(faceX) + Math.abs(faceZ) > 0.05) zb.yaw = rotateTowards(zb.yaw, yawFromDir(faceX, faceZ), 6 * dt);
  }
}
