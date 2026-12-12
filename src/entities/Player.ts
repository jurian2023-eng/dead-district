import { PLAYER } from '../config';
import { rotateTowards, yawFromDir } from '../core/math';
import type { CollisionWorld } from '../world/CollisionWorld';
import { Weapon, WEAPONS } from '../combat/Weapons';
import { applyDamage } from '../combat/Damage';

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
  alive = true;
  invuln = 0;
  hurtFlash = 0;
  deadTime = 0;
  walkPhase = 0;
  recoil = 0;
  readonly weapon = new Weapon(WEAPONS.sidearm);
  private tmp = { x: 0, z: 0 };

  reset(x: number, z: number): void {
    this.x = this.px = x;
    this.z = this.pz = z;
    this.vx = this.vz = 0;
    this.yaw = Math.PI; // face "north" (towards -Z / up on screen)
    this.hp = this.maxHp;
    this.alive = true;
    this.invuln = 0;
    this.hurtFlash = 0;
    this.deadTime = 0;
    this.walkPhase = 0;
    this.recoil = 0;
    this.weapon.reset();
  }

  update(dt: number, input: PlayerInput, world: CollisionWorld): void {
    this.px = this.x;
    this.pz = this.z;
    if (this.invuln > 0) this.invuln -= dt;
    if (this.hurtFlash > 0) this.hurtFlash -= dt;
    if (this.recoil > 0) this.recoil = Math.max(0, this.recoil - dt * 8);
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
    const tx = mx * PLAYER.moveSpeed, tz = mz * PLAYER.moveSpeed;
    const k = Math.min(1, PLAYER.accel * dt / PLAYER.moveSpeed);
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

  /** Returns true if damage was applied. */
  takeDamage(amount: number): boolean {
    if (!this.alive || this.invuln > 0 || amount <= 0) return false;
    this.hp = applyDamage(this.hp, amount);
    this.invuln = PLAYER.hurtInvulnSec;
    this.hurtFlash = 0.25;
    if (this.hp <= 0) {
      this.alive = false;
      this.deadTime = 0;
    }
    return true;
  }
}
