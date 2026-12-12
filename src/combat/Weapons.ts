/**
 * Data-driven weapon definitions (Phase 02: four weapons with distinct handling).
 * Balancing values are documented in docs/BALANCING.md.
 */
export interface WeaponDef {
  id: WeaponId;
  name: string;
  damage: number; // per pellet
  fireRate: number; // shots per second
  magSize: number;
  reloadTime: number;
  bulletSpeed: number;
  range: number;
  spread: number; // radians (half-angle)
  pellets: number;
  knockback: number; // per pellet
  critChance: number;
  critMultiplier: number;
  falloffStart: number;
  falloffEnd: number;
  minFalloff: number;
  /** base enemies pierced (in addition to upgrades) */
  pierce: number;
  /** reserve ammo when picked up / maximum carried; Infinity = unlimited (sidearm fallback) */
  reserveStart: number;
  reserveMax: number;
  /** auto-aim reach multiplier (shotgun only auto-fires at close range) */
  autoAimRange: number;
  /** camera shake per shot */
  shake: number;
}

export type WeaponId = 'sidearm' | 'breacher' | 'viper' | 'sentinel';

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  sidearm: {
    id: 'sidearm',
    name: 'M-19 Sidearm',
    damage: 16,
    fireRate: 4.5,
    magSize: 14,
    reloadTime: 1.15,
    bulletSpeed: 70,
    range: 26,
    spread: 0.035,
    pellets: 1,
    knockback: 2.6,
    critChance: 0.1,
    critMultiplier: 2,
    falloffStart: 14,
    falloffEnd: 26,
    minFalloff: 0.6,
    pierce: 0,
    reserveStart: Infinity,
    reserveMax: Infinity,
    autoAimRange: 17,
    shake: 0.08,
  },
  // Shotgun: 7 pellets, devastating up close, useless at range, slow pump
  breacher: {
    id: 'breacher',
    name: 'Breacher',
    damage: 11,
    fireRate: 1.25,
    magSize: 6,
    reloadTime: 2.1,
    bulletSpeed: 55,
    range: 13,
    spread: 0.2,
    pellets: 7,
    knockback: 1.5,
    critChance: 0.05,
    critMultiplier: 1.8,
    falloffStart: 4.5,
    falloffEnd: 13,
    minFalloff: 0.3,
    pierce: 0,
    reserveStart: 24,
    reserveMax: 48,
    autoAimRange: 10,
    shake: 0.3,
  },
  // SMG: hose of low-damage bullets, burns through magazines and reserve
  viper: {
    id: 'viper',
    name: 'Viper',
    damage: 8,
    fireRate: 12,
    magSize: 32,
    reloadTime: 1.5,
    bulletSpeed: 75,
    range: 19,
    spread: 0.085,
    pellets: 1,
    knockback: 0.9,
    critChance: 0.06,
    critMultiplier: 2,
    falloffStart: 9,
    falloffEnd: 19,
    minFalloff: 0.55,
    pierce: 0,
    reserveStart: 96,
    reserveMax: 192,
    autoAimRange: 16,
    shake: 0.05,
  },
  // Assault rifle: accurate, long range, pierces one target
  sentinel: {
    id: 'sentinel',
    name: 'Sentinel',
    damage: 17,
    fireRate: 5.5,
    magSize: 24,
    reloadTime: 1.9,
    bulletSpeed: 95,
    range: 34,
    spread: 0.018,
    pellets: 1,
    knockback: 2.0,
    critChance: 0.12,
    critMultiplier: 2,
    falloffStart: 22,
    falloffEnd: 34,
    minFalloff: 0.7,
    pierce: 1,
    reserveStart: 72,
    reserveMax: 144,
    autoAimRange: 22,
    shake: 0.1,
  },
};

export const SPECIAL_WEAPONS: readonly WeaponId[] = ['breacher', 'viper', 'sentinel'];

/** Modifier source (player upgrades) – optional so weapons work stand-alone in tests. */
export interface WeaponMods {
  fireRateMult: number;
  reloadTimeMult: number;
  magMult: number;
}

const NO_MODS: WeaponMods = { fireRateMult: 1, reloadTimeMult: 1, magMult: 1 };

/** Runtime weapon instance: magazine, reserve, cooldown and reload timing. */
export class Weapon {
  ammo: number;
  reserve: number;
  private cooldown = 0;
  reloadTimer = 0;
  /** total reload duration of the current reload (mods can change mid-run) */
  private reloadTotal = 1;

  constructor(readonly def: WeaponDef, public mods: WeaponMods = NO_MODS) {
    this.ammo = this.magSize;
    this.reserve = def.reserveStart;
  }

  get magSize(): number {
    return Math.max(1, Math.round(this.def.magSize * this.mods.magMult));
  }
  get fireInterval(): number {
    return 1 / Math.max(0.1, this.def.fireRate * this.mods.fireRateMult);
  }
  get reloadTime(): number {
    return Math.max(0.2, this.def.reloadTime * this.mods.reloadTimeMult);
  }
  get unlimited(): boolean {
    return !Number.isFinite(this.def.reserveMax);
  }
  /** no bullet left anywhere (magazine and reserve) */
  get empty(): boolean {
    return this.ammo <= 0 && this.reserve <= 0 && !this.reloading;
  }

  get reloading(): boolean {
    return this.reloadTimer > 0;
  }

  /** Reload progress 0..1 (1 when not reloading). */
  get reloadProgress(): number {
    return this.reloading ? 1 - this.reloadTimer / this.reloadTotal : 1;
  }

  update(dt: number): boolean {
    if (this.cooldown > 0) this.cooldown -= dt;
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloadTimer = 0;
        const need = Math.max(0, this.magSize - this.ammo);
        const take = this.unlimited ? need : Math.min(need, this.reserve);
        this.ammo += take;
        if (!this.unlimited) this.reserve -= take;
        return true; // reload finished
      }
    }
    return false;
  }

  /** Returns true if a shot was produced. Auto-reloads on empty magazine. */
  tryFire(): boolean {
    if (this.reloading || this.cooldown > 0) return false;
    if (this.ammo <= 0) {
      this.startReload();
      return false;
    }
    this.ammo--;
    const iv = this.fireInterval;
    this.cooldown += iv;
    if (this.cooldown < 0) this.cooldown = iv;
    if (this.ammo === 0) this.startReload();
    return true;
  }

  startReload(): boolean {
    if (this.reloading || this.ammo >= this.magSize) return false;
    if (!this.unlimited && this.reserve <= 0) return false;
    this.reloadTotal = this.reloadTime;
    this.reloadTimer = this.reloadTotal;
    return true;
  }

  /** Cancels a running reload (weapon switch); the magazine keeps its rounds. */
  cancelReload(): void {
    this.reloadTimer = 0;
  }

  /** Adds reserve ammo (capped). Returns the amount actually added. */
  addReserve(n: number): number {
    if (this.unlimited || !Number.isFinite(n) || n <= 0) return 0;
    const before = this.reserve;
    this.reserve = Math.min(this.def.reserveMax, this.reserve + Math.floor(n));
    return this.reserve - before;
  }

  /** Magazine shrank (should never happen) or grew via upgrade: clamp to the current size. */
  clampMag(): void {
    if (this.ammo > this.magSize) this.ammo = this.magSize;
  }

  reset(): void {
    this.ammo = this.magSize;
    this.reserve = this.def.reserveStart;
    this.cooldown = 0;
    this.reloadTimer = 0;
  }
}
