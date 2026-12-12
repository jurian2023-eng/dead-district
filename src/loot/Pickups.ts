import { ObjectPool } from '../core/ObjectPool';
import type { NavField } from '../world/NavField';
import type { WeaponId } from '../combat/Weapons';

/**
 * XP orbs and loot items (Phase 02). Pooled, capped and render-agnostic.
 * - XP orbs never expire but are merged when they pile up (hard cap {@link LOOT.maxXpOrbs}).
 * - Items expire after a lifetime; when the item cap is reached the oldest item is replaced.
 * - Items are only placed on walkable navigation cells (never inside obstacles).
 */
export type ItemKind = 'heal_s' | 'heal_l' | 'ammo' | 'dmg' | 'speed' | 'w_breacher' | 'w_viper' | 'w_sentinel';
export type PickupKind = 'xp' | ItemKind;

export const WEAPON_PICKUP: Record<'w_breacher' | 'w_viper' | 'w_sentinel', WeaponId> = {
  w_breacher: 'breacher',
  w_viper: 'viper',
  w_sentinel: 'sentinel',
};

/** Initial loot balancing (docs/BALANCING.md). */
export const LOOT = {
  maxXpOrbs: 90,
  maxItems: 10,
  /** a new orb this close to an existing one is merged into it */
  xpMergeRadius: 1.3,
  magnetRadius: 4.2,
  /** orbs inside this radius slowly drift towards the player (kills happen at range) */
  driftRadius: 18,
  driftSpeed: 2.4,
  collectRadius: 0.85,
  magnetSpeed: 12,
  itemLife: 22,
  weaponLife: 30,
  /** items blink during their last seconds */
  blinkSec: 5,
  healSmall: 20,
  healLarge: 50,
  /** ammo pack refills this fraction of the special weapon's max reserve */
  ammoFraction: 0.5,
  dmgBoost: { mult: 1.5, sec: 12 },
  speedBoost: { mult: 1.3, sec: 10 },
  /** chance that a kill drops an item (in addition to XP) */
  dropChance: { walker: 0.06, runner: 0.07, brute: 0.45, butcher: 0 } as Record<string, number>,
  /** supply drops guarantee weapon access: first at 35 s, then every 70 s */
  firstSupplySec: 35,
  supplyEverySec: 70,
};

export interface Pickup {
  active: boolean;
  id: number;
  kind: PickupKind;
  x: number;
  z: number;
  /** XP amount (orbs) */
  value: number;
  age: number;
  life: number;
  /** being pulled towards the player */
  magnet: boolean;
}

type Weights = Partial<Record<ItemKind | 'weapon', number>>;
const TABLE_SMALL: Weights = { heal_s: 34, ammo: 26, dmg: 14, speed: 14, weapon: 12 };
const TABLE_BRUTE: Weights = { heal_l: 30, weapon: 30, ammo: 20, dmg: 10, speed: 10 };

export interface LootContext {
  /** player carries a special weapon (otherwise ammo packs are useless and not dropped) */
  hasSpecial: boolean;
  /** player health fraction – low health doubles healing weight */
  hpFrac: number;
}

/** Pure: which item (if any) an enemy of `type` drops. */
export function rollLoot(type: string, rand: () => number, ctx: LootContext): ItemKind | null {
  const chance = LOOT.dropChance[type] ?? 0;
  if (rand() >= chance) return null;
  const w: Weights = { ...(type === 'brute' ? TABLE_BRUTE : TABLE_SMALL) };
  if (!ctx.hasSpecial) delete w.ammo;
  if (ctx.hpFrac < 0.35) {
    if (w.heal_s) w.heal_s *= 2;
    if (w.heal_l) w.heal_l *= 2;
  }
  let total = 0;
  for (const v of Object.values(w)) total += v ?? 0;
  let r = rand() * total;
  for (const [k, v] of Object.entries(w) as [ItemKind | 'weapon', number][]) {
    r -= v;
    if (r < 0) return k === 'weapon' ? randomWeaponPickup(rand) : k;
  }
  return null;
}

export function randomWeaponPickup(rand: () => number, exclude?: WeaponId | null): ItemKind {
  const all = (['w_breacher', 'w_viper', 'w_sentinel'] as const).filter((k) => WEAPON_PICKUP[k] !== exclude);
  return all[Math.min(all.length - 1, Math.floor(rand() * all.length))];
}

export class PickupSystem {
  readonly pool: ObjectPool<Pickup>;
  readonly list: Pickup[] = [];
  private nextId = 1;
  xpCount = 0;
  itemCount = 0;

  constructor() {
    const max = LOOT.maxXpOrbs + LOOT.maxItems;
    this.pool = new ObjectPool<Pickup>(
      () => ({ active: false, id: 0, kind: 'xp', x: 0, z: 0, value: 0, age: 0, life: Infinity, magnet: false }),
      (p) => (p.active = false),
      max,
      max,
    );
  }

  clear(): void {
    this.pool.releaseAll();
    this.list.length = 0;
    this.xpCount = this.itemCount = 0;
  }

  private remove(i: number): void {
    const p = this.list[i];
    if (p.kind === 'xp') this.xpCount--;
    else this.itemCount--;
    this.list[i] = this.list[this.list.length - 1];
    this.list.pop();
    this.pool.release(p);
  }

  /** Drops an XP orb; merges into a nearby orb (or, at the cap, the nearest orb). */
  spawnXp(x: number, z: number, amount: number): Pickup | null {
    if (!(amount > 0)) return null;
    let nearest: Pickup | null = null, nd = Infinity;
    for (const p of this.list) {
      if (p.kind !== 'xp') continue;
      const d = (p.x - x) ** 2 + (p.z - z) ** 2;
      if (d < nd) {
        nd = d;
        nearest = p;
      }
    }
    if (nearest && (nd <= LOOT.xpMergeRadius ** 2 || this.xpCount >= LOOT.maxXpOrbs)) {
      nearest.value += amount;
      return nearest;
    }
    const p = this.pool.acquire();
    if (!p) return null;
    this.init(p, 'xp', x, z, Infinity);
    p.value = amount;
    this.xpCount++;
    return p;
  }

  /**
   * Places an item on a walkable cell at/near (x,z); returns null if no free walkable spot exists.
   * At the item cap the oldest item is replaced.
   */
  spawnItem(kind: ItemKind, x: number, z: number, nav: NavField): Pickup | null {
    const spot = findWalkable(nav, x, z);
    if (!spot) return null;
    if (this.itemCount >= LOOT.maxItems) {
      let oldest = -1, age = -1;
      for (let i = 0; i < this.list.length; i++) {
        const p = this.list[i];
        if (p.kind !== 'xp' && p.age > age) {
          age = p.age;
          oldest = i;
        }
      }
      if (oldest >= 0) this.remove(oldest);
    }
    const p = this.pool.acquire();
    if (!p) return null;
    this.init(p, kind, spot.x, spot.z, kind.startsWith('w_') ? LOOT.weaponLife : LOOT.itemLife);
    this.itemCount++;
    return p;
  }

  private init(p: Pickup, kind: PickupKind, x: number, z: number, life: number): void {
    p.active = true;
    p.id = this.nextId++;
    p.kind = kind;
    p.x = x;
    p.z = z;
    p.value = 0;
    p.age = 0;
    p.life = life;
    p.magnet = false;
    this.list.push(p);
  }

  /**
   * Ages items, pulls XP towards the player and reports collected pickups.
   * `canCollect(p)` may refuse an item (e.g. full health) – it then stays on the ground.
   */
  update(dt: number, px: number, pz: number, radiusMult: number, alive: boolean, collect: (p: Pickup) => boolean): void {
    const magR = LOOT.magnetRadius * radiusMult, colR = LOOT.collectRadius * Math.sqrt(radiusMult);
    for (let i = this.list.length - 1; i >= 0; i--) {
      const p = this.list[i];
      p.age += dt;
      if (p.age >= p.life) {
        this.remove(i);
        continue;
      }
      if (!alive) continue;
      const dx = px - p.x, dz = pz - p.z;
      const d = Math.hypot(dx, dz);
      if (p.kind === 'xp' && d > 1e-4) {
        if (d < magR) p.magnet = true;
        const speed = p.magnet ? LOOT.magnetSpeed : d < LOOT.driftRadius ? LOOT.driftSpeed : 0;
        if (speed > 0) {
          const step = Math.min(d, speed * dt);
          p.x += (dx / d) * step;
          p.z += (dz / d) * step;
        }
      }
      if (d <= colR && collect(p)) this.remove(i);
    }
  }
}

/** Nearest walkable point to (x,z) within ~2.4 m (rings of 8 directions), or null. */
export function findWalkable(nav: NavField, x: number, z: number): { x: number; z: number } | null {
  if (nav.isWalkable(x, z)) return { x, z };
  for (const r of [0.8, 1.6, 2.4]) {
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      const qx = x + Math.cos(a) * r, qz = z + Math.sin(a) * r;
      if (nav.isWalkable(qx, qz)) return { x: qx, z: qz };
    }
  }
  return null;
}
