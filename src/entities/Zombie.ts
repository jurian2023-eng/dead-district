import type { EnemyTypeDef } from './EnemyTypes';

export type ZombieState = 'chase' | 'attack' | 'stagger' | 'dying';
/** Boss-only special attack phases (THE BUTCHER). */
export type BossSpecial = 'none' | 'slam' | 'charge' | 'charging' | 'roar' | 'recover';

/** Zombie simulation record. Pooled – never allocated during gameplay. */
export class Zombie {
  static nextId = 1;
  id = 0;
  type!: EnemyTypeDef;
  active = false;
  x = 0;
  z = 0;
  px = 0;
  pz = 0;
  vx = 0;
  vz = 0;
  kx = 0; // knockback velocity
  kz = 0;
  yaw = 0;
  radius = 0.4;
  scale = 1;
  hp = 1;
  maxHp = 1;
  speed = 2;
  state: ZombieState = 'chase';
  stateTime = 0;
  attackCooldown = 0;
  attackHit = false;
  flash = 0;
  animPhase = 0;
  variant = 0;
  deathTime = 0;
  deathYaw = 0;
  stuckTime = 0;
  // --- boss special attacks ---
  special: BossSpecial = 'none';
  specialTime = 0;
  nextSpecial = 0;
  specialHit = false;
  specialCount = 0;
  chargeX = 0;
  chargeZ = 1;
  /** last hit was a critical hit (hit feedback) */
  lastCrit = false;

  init(type: EnemyTypeDef, x: number, z: number, hpMult: number, speedMult: number, r: () => number): void {
    this.id = Zombie.nextId++;
    this.type = type;
    this.active = true;
    this.x = this.px = x;
    this.z = this.pz = z;
    this.vx = this.vz = this.kx = this.kz = 0;
    this.scale = type.scaleMin + (type.scaleMax - type.scaleMin) * r();
    this.radius = type.radius * this.scale;
    this.maxHp = this.hp = Math.round(type.hp * hpMult);
    this.speed = (type.speedMin + (type.speedMax - type.speedMin) * r()) * speedMult;
    this.state = 'chase';
    this.stateTime = 0;
    this.attackCooldown = 0;
    this.attackHit = false;
    this.flash = 0;
    this.animPhase = r() * 10;
    this.variant = Math.floor(r() * 4);
    this.deathTime = 0;
    this.deathYaw = 0;
    this.stuckTime = 0;
    this.special = 'none';
    this.specialTime = 0;
    this.nextSpecial = 3 + r() * 1.5;
    this.specialHit = false;
    this.specialCount = 0;
    this.chargeX = 0;
    this.chargeZ = 1;
    this.lastCrit = false;
    this.yaw = r() * Math.PI * 2;
  }

  get alive(): boolean {
    return this.active && this.state !== 'dying';
  }
}
