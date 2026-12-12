import { clamp } from '../core/math';

/**
 * Data-driven in-run upgrades (Phase 02).
 *
 * Every upgrade contributes per level to a set of player modifiers. Modifiers are always
 * recomputed from the chosen levels (never accumulated incrementally) and clamped by
 * {@link MOD_LIMITS}, so no combination can produce invalid or unbounded values.
 */
export type Rarity = 'common' | 'rare' | 'epic';

export const RARITY_WEIGHT: Record<Rarity, number> = { common: 10, rare: 5, epic: 2 };

/** All modifiers an upgrade can touch. Additive values; multipliers start at 1. */
export interface PlayerMods {
  damageMult: number;
  fireRateMult: number;
  reloadTimeMult: number;
  magMult: number;
  critChanceAdd: number;
  critDamageAdd: number;
  moveSpeedMult: number;
  maxHpAdd: number;
  damageReduction: number;
  pickupRadiusMult: number;
  rangeMult: number;
  knockbackMult: number;
  pierce: number;
}

export const BASE_MODS: Readonly<PlayerMods> = Object.freeze({
  damageMult: 1,
  fireRateMult: 1,
  reloadTimeMult: 1,
  magMult: 1,
  critChanceAdd: 0,
  critDamageAdd: 0,
  moveSpeedMult: 1,
  maxHpAdd: 0,
  damageReduction: 0,
  pickupRadiusMult: 1,
  rangeMult: 1,
  knockbackMult: 1,
  pierce: 0,
});

/** Hard safety limits for every modifier ([min, max]). */
export const MOD_LIMITS: Record<keyof PlayerMods, [number, number]> = {
  damageMult: [0.1, 2.5],
  fireRateMult: [0.1, 2.0],
  reloadTimeMult: [0.4, 1.5],
  magMult: [0.5, 2.0],
  critChanceAdd: [0, 0.4],
  critDamageAdd: [0, 1.5],
  moveSpeedMult: [0.5, 1.35],
  maxHpAdd: [0, 120],
  damageReduction: [0, 0.4],
  pickupRadiusMult: [1, 2.5],
  rangeMult: [0.5, 1.4],
  knockbackMult: [0.5, 2.2],
  pierce: [0, 2],
};

export interface UpgradeDef {
  id: string;
  name: string;
  rarity: Rarity;
  maxLevel: number;
  /** modifier deltas per level (multipliers: +0.12 = +12 %) */
  perLevel: Partial<PlayerMods>;
  /** one-shot effect when picked (e.g. healing), handled by the session */
  instantHealPct?: number;
  /** short, player-facing description of ONE level */
  desc: string;
}

/** Initial balancing values – see docs/BALANCING.md. */
export const UPGRADES: readonly UpgradeDef[] = [
  { id: 'hollow', name: 'Hollow Points', rarity: 'common', maxLevel: 5, perLevel: { damageMult: 0.12 }, desc: '+12% weapon damage' },
  { id: 'trigger', name: 'Hair Trigger', rarity: 'common', maxLevel: 5, perLevel: { fireRateMult: 0.1 }, desc: '+10% fire rate' },
  { id: 'loader', name: 'Speed Loader', rarity: 'common', maxLevel: 4, perLevel: { reloadTimeMult: -0.12 }, desc: '−12% reload time' },
  { id: 'mags', name: 'Extended Mags', rarity: 'common', maxLevel: 4, perLevel: { magMult: 0.2 }, desc: '+20% magazine size' },
  { id: 'deadeye', name: 'Dead Eye', rarity: 'rare', maxLevel: 4, perLevel: { critChanceAdd: 0.06 }, desc: '+6% critical hit chance' },
  { id: 'executioner', name: 'Executioner', rarity: 'rare', maxLevel: 3, perLevel: { critDamageAdd: 0.35 }, desc: '+35% critical damage' },
  { id: 'sprinter', name: 'Sprinter', rarity: 'common', maxLevel: 4, perLevel: { moveSpeedMult: 0.07 }, desc: '+7% movement speed' },
  { id: 'thickskin', name: 'Thick Skin', rarity: 'common', maxLevel: 5, perLevel: { maxHpAdd: 20 }, desc: '+20 max health (and heals 20)' },
  { id: 'medic', name: 'Field Medic', rarity: 'common', maxLevel: 6, perLevel: {}, instantHealPct: 0.4, desc: 'Heal 40% of max health now' },
  { id: 'kevlar', name: 'Kevlar Vest', rarity: 'rare', maxLevel: 4, perLevel: { damageReduction: 0.08 }, desc: '−8% damage taken' },
  { id: 'scavenger', name: 'Scavenger', rarity: 'common', maxLevel: 3, perLevel: { pickupRadiusMult: 0.35 }, desc: '+35% pickup / XP magnet radius' },
  { id: 'barrel', name: 'Long Barrel', rarity: 'common', maxLevel: 3, perLevel: { rangeMult: 0.12 }, desc: '+12% projectile range' },
  { id: 'stopping', name: 'Stopping Power', rarity: 'common', maxLevel: 3, perLevel: { knockbackMult: 0.35 }, desc: '+35% knockback' },
  { id: 'penetrator', name: 'Penetrator', rarity: 'epic', maxLevel: 2, perLevel: { pierce: 1 }, desc: 'Bullets pierce +1 enemy' },
];

export const UPGRADE_BY_ID: Readonly<Record<string, UpgradeDef>> = Object.fromEntries(UPGRADES.map((u) => [u.id, u]));

/**
 * Fallback card offered when fewer than three regular upgrades are still available
 * (everything else maxed). Never runs out, so a level-up can always be resolved.
 */
export const FALLBACK_UPGRADE: UpgradeDef = {
  id: 'rations',
  name: 'Field Rations',
  rarity: 'common',
  maxLevel: Infinity,
  perLevel: {},
  instantHealPct: 0.25,
  desc: 'Heal 25% of max health',
};

/** Pure: modifiers from upgrade levels, clamped to {@link MOD_LIMITS}. */
export function computeMods(levels: Readonly<Record<string, number>>): PlayerMods {
  const m: PlayerMods = { ...BASE_MODS };
  for (const [id, lvl] of Object.entries(levels)) {
    const def = UPGRADE_BY_ID[id];
    if (!def || !Number.isFinite(lvl) || lvl <= 0) continue;
    const n = Math.min(Math.floor(lvl), def.maxLevel);
    for (const [k, v] of Object.entries(def.perLevel) as [keyof PlayerMods, number][]) m[k] += v * n;
  }
  for (const k of Object.keys(m) as (keyof PlayerMods)[]) {
    const [lo, hi] = MOD_LIMITS[k];
    m[k] = clamp(Number.isFinite(m[k]) ? m[k] : BASE_MODS[k], lo, hi);
  }
  m.pierce = Math.floor(m.pierce);
  return m;
}

/** Upgrades that can still be offered (not maxed). */
export function availableUpgrades(levels: Readonly<Record<string, number>>): UpgradeDef[] {
  return UPGRADES.filter((u) => (levels[u.id] ?? 0) < u.maxLevel);
}

/**
 * Picks up to `n` distinct upgrades, weighted by rarity. If fewer than `n` regular upgrades are
 * available, the remaining slots are filled with {@link FALLBACK_UPGRADE} (once), so the player
 * always gets at least one valid choice.
 */
export function rollChoices(levels: Readonly<Record<string, number>>, rand: () => number, n = 3): UpgradeDef[] {
  const pool = availableUpgrades(levels);
  const out: UpgradeDef[] = [];
  while (out.length < n && pool.length) {
    let total = 0;
    for (const u of pool) total += RARITY_WEIGHT[u.rarity];
    let r = rand() * total;
    let idx = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      r -= RARITY_WEIGHT[pool[i].rarity];
      if (r < 0) {
        idx = i;
        break;
      }
    }
    out.push(pool[idx]);
    pool.splice(idx, 1);
  }
  if (out.length < n) out.push(FALLBACK_UPGRADE);
  return out;
}
