import { PLAYER } from '../config';
import { rotateTowards, yawFromDir } from '../core/math';
import type { CollisionWorld } from '../world/CollisionWorld';
import { Weapon, WEAPONS, type WeaponId } from '../combat/Weapons';
import { applyDamage } from '../combat/Damage';
import { BASE_MODS, type PlayerMods } from '../progression/Upgrades';
import { LOOT } from '../loot/Pickups';

export interface PlayerInput {
  moveX: number; // -1..1 (world X)
  moveZ: number; // -1..1 (world Z)
  aimX: number; // aim direction (world), zero vector = no aim
  aimZ: number;
  fire: boolean;
}

/** Player simulation state (render-agnostic). */
export class Player {
  x = 0;
  z = 0;
  /** previous step position (render interpolation) */
  px = 0;
  pz = 0;
  vx = 0;
  vz = 0;
  yaw = 0;
  readonly radius = PLAYER.radius;
  maxHp = PLAYER.maxHp;
  hp = PLAYER.maxHp;
  /** upgrade modifiers – mutated in place so weapons always see current values */
  readonly mods: PlayerMods = { ...BASE_MODS };
  /** permanent sidearm (unlimited reserve – the player can never be left without ammo) */
  readonly sidearm = new Weapon(WEAPONS.sidearm, this.mods);
  /** second slot: Breacher / Viper / Sentinel found during the run */
  special: Weapon | null = null;
  slot: 0 | 1 = 0;
  /** temporary pickup boosts: remaining seconds */
  readonly boosts = { dmg: 0, speed: 0 };
  /** damage actually applied by the last takeDamage (after reduction) */
  lastDamage = 0;
  alive = true;
  invuln = 0;
  hurtFlash = 0;
  deadTime = 0;
  walkPhase = 0;
  recoil = 0;
  private tmp = { x: 0, z: 0 };

  /** currently held weapon */
  get weapon(): Weapon {
    return this.slot === 1 && this.special ? this.special : this.sidearm;
  }

  /** Switches between sidearm and special weapon. Returns true if the weapon changed. */
  switchWeapon(to?: 0 | 1): boolean {
    const target: 0 | 1 = to ?? (this.slot === 0 ? 1 : 0);
    if (target === this.slot) return false;
    if (target === 1 && (!this.special || this.special.empty)) return false;
    this.weapon.cancelReload();
    this.slot = target;
    return true;
  }

  /**
   * Picks up a special weapon: same type → adds reserve ammo; other type → replaces the special
   * slot (fresh magazine + starting reserve) and equips it. Returns true if it is a new weapon.
   */
  giveWeapon(id: WeaponId): boolean {
    if (id === 'sidearm') return false;
    if (this.special && this.special.def.id === id) {
      this.special.addReserve(this.special.def.reserveStart);
      if (this.slot === 0 && !this.special.empty) this.switchWeapon(1);
      return false;
    }
    this.weapon.cancelReload();
    this.special = new Weapon(WEAPONS[id], this.mods);
    this.slot = 1;
    return true;
  }

  /** Re-applies upgrade modifiers (max HP grows with Thick Skin, magazines may grow). */
  applyMods(m: PlayerMods): void {
    Object.assign(this.mods, m);
    const newMax = PLAYER.maxHp + m.maxHpAdd;
    if (newMax > this.maxHp) this.hp += newMax - this.maxHp;
    this.maxHp = newMax;
    this.hp = Math.min(this.hp, this.maxHp);
    this.sidearm.clampMag();
    this.special?.clampMag();
  }

  heal(amount: number): number {
    if (!this.alive || !(amount > 0)) return 0;
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    return this.hp - before;
  }

  get moveSpeed(): number {
    return PLAYER.moveSpeed * this.mods.moveSpeedMult * (this.boosts.speed > 0 ? LOOT.speedBoost.mult : 1);
  }

  reset(x: number, z: number): void {
    this.x = this.px = x;
    this.z = this.pz = z;
    this.vx = this.vz = 0;
    this.yaw = Math.PI; // face "north" (towards -Z / up on screen)
    Object.assign(this.mods, BASE_MODS);
    this.maxHp = PLAYER.maxHp;
    this.hp = this.maxHp;
    this.special = null;
    this.slot = 0;
    this.boosts.dmg = this.boosts.speed = 0;
    this.lastDamage = 0;
    this.alive = true;
    this.invuln = 0;
    this.hurtFlash = 0;
    this.deadTime = 0;
    this.walkPhase = 0;
    this.recoil = 0;
    this.sidearm.reset();
  }

  update(dt: number, input: PlayerInput, world: CollisionWorld): void {
    this.px = this.x;
    this.pz = this.z;
    if (this.invuln > 0) this.invuln -= dt;
    if (this.hurtFlash > 0) this.hurtFlash -= dt;
    if (this.recoil > 0) this.recoil = Math.max(0, this.recoil - dt * 8);
    if (this.boosts.dmg > 0) this.boosts.dmg = Math.max(0, this.boosts.dmg - dt);
    if (this.boosts.speed > 0) this.boosts.speed = Math.max(0, this.boosts.speed - dt);
    if (!this.alive) {
      this.deadTime += dt;
      this.vx = this.vz = 0;
      return;
    }
    // movement with acceleration, input magnitude clamped to 1 (analog sticks keep partial speed)
    let mx = input.moveX, mz = input.moveZ;
    const m = Math.hypot(mx, mz);
    if (m > 1) {
      mx /= m;
      mz /= m;
    }
    const ms = this.moveSpeed;
    const tx = mx * ms, tz = mz * ms;
    const k = Math.min(1, PLAYER.accel * dt / ms);
    this.vx += (tx - this.vx) * k;
    this.vz += (tz - this.vz) * k;
    const nx = this.x + this.vx * dt, nz = this.z + this.vz * dt;
    world.resolveCircle(nx, nz, this.radius, this.tmp);
    // derive actual velocity after collision (prevents sticking speed build-up)
    this.vx = (this.tmp.x - this.x) / dt;
    this.vz = (this.tmp.z - this.z) / dt;
    this.x = this.tmp.x;
    this.z = this.tmp.z;
    const speed = Math.hypot(this.vx, this.vz);
    this.walkPhase += speed * dt * 1.9;
    // facing: aim direction has priority, else movement direction
    let targetYaw = this.yaw;
    if (input.aimX !== 0 || input.aimZ !== 0) targetYaw = yawFromDir(input.aimX, input.aimZ);
    else if (speed > 0.3) targetYaw = yawFromDir(this.vx, this.vz);
    this.yaw = rotateTowards(this.yaw, targetYaw, PLAYER.turnSpeed * dt);
  }

  get speed(): number {
    return Math.hypot(this.vx, this.vz);
  }

  /** Returns true if damage was applied (reduced by Kevlar upgrades). */
  takeDamage(amount: number): boolean {
    if (!this.alive || this.invuln > 0 || !(amount > 0)) return false;
    this.lastDamage = Math.round(amount * (1 - this.mods.damageReduction) * 10) / 10;
    this.hp = applyDamage(this.hp, this.lastDamage);
    this.invuln = PLAYER.hurtInvulnSec;
    this.hurtFlash = 0.25;
    if (this.hp <= 0) {
      this.alive = false;
      this.deadTime = 0;
    }
    return true;
  }
}
