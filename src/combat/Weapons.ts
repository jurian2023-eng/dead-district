/** Data-driven weapon definitions. Phase 02 adds more entries + upgrade modifiers. */
export interface WeaponDef {
  id: string;
  name: string;
  damage: number;
  fireRate: number; // shots per second
  magSize: number;
  reloadTime: number;
  bulletSpeed: number;
  range: number;
  spread: number; // radians (half-angle)
  pellets: number;
  knockback: number;
  critChance: number;
  critMultiplier: number;
  falloffStart: number;
  falloffEnd: number;
  minFalloff: number;
}

export const WEAPONS: Record<string, WeaponDef> = {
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
  },
};

export class Weapon {
  ammo: number;
  private cooldown = 0;
  reloadTimer = 0;

  constructor(readonly def: WeaponDef) {
    this.ammo = def.magSize;
  }

  get reloading(): boolean {
    return this.reloadTimer > 0;
  }

  /** Reload progress 0..1 (1 when not reloading). */
  get reloadProgress(): number {
    return this.reloading ? 1 - this.reloadTimer / this.def.reloadTime : 1;
  }

  update(dt: number): boolean {
    if (this.cooldown > 0) this.cooldown -= dt;
    if (this.reloadTimer > 0) {
      this.reloadTimer -= dt;
      if (this.reloadTimer <= 0) {
        this.reloadTimer = 0;
        this.ammo = this.def.magSize;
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
    this.cooldown += 1 / this.def.fireRate;
    if (this.cooldown < 0) this.cooldown = 1 / this.def.fireRate;
    if (this.ammo === 0) this.startReload();
    return true;
  }

  startReload(): boolean {
    if (this.reloading || this.ammo === this.def.magSize) return false;
    this.reloadTimer = this.def.reloadTime;
    return true;
  }

  reset(): void {
    this.ammo = this.def.magSize;
    this.cooldown = 0;
    this.reloadTimer = 0;
  }
}
