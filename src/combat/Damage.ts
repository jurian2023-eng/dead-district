/** Pure damage calculation – deliberately isolated so balancing rules are unit-testable. */
export interface DamageInput {
  base: number;
  distance: number;
  falloffStart: number;
  falloffEnd: number;
  minFalloff: number; // multiplier at/after falloffEnd
  critChance: number;
  critMultiplier: number;
  multiplier?: number; // upgrades / perks (Phase 02+)
  roll: number; // random number in [0,1) supplied by caller (deterministic in tests)
}

export interface DamageResult {
  amount: number;
  crit: boolean;
}

export function computeDamage(i: DamageInput): DamageResult {
  let f = 1;
  if (i.distance > i.falloffStart) {
    const t = Math.min(1, (i.distance - i.falloffStart) / Math.max(1e-6, i.falloffEnd - i.falloffStart));
    f = 1 + (i.minFalloff - 1) * t;
  }
  const crit = i.roll < i.critChance;
  const amount = Math.max(0, i.base * f * (i.multiplier ?? 1) * (crit ? i.critMultiplier : 1));
  return { amount: Math.round(amount * 10) / 10, crit };
}

/** Applies damage to an HP pool, never below 0. Returns remaining HP. */
export function applyDamage(hp: number, amount: number): number {
  return Math.max(0, hp - Math.max(0, amount));
}
