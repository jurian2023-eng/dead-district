/**
 * In-run experience & levels (Phase 02). Pure data + logic, no rendering.
 *
 * XP needed to go from level L to L+1:  base + linear·(L−1) + floor(quad·(L−1)²)
 * → 3, 6, 10, 15, 20, 26, 33, 41, 49, 58, … (first level-ups come quickly, later ones
 * need noticeably more kills). Overflow carries over, so one big pickup can trigger
 * several level-ups; they are queued in `pending` and resolved one card choice at a time.
 */
export const XP_CURVE = { base: 2, linear: 3, quad: 0.35, maxLevel: 60 };

export function xpForLevel(level: number): number {
  const n = Math.max(0, Math.floor(level) - 1);
  return XP_CURVE.base + XP_CURVE.linear * n + Math.floor(XP_CURVE.quad * n * n);
}

export class XpState {
  level = 1;
  /** XP collected towards the next level */
  xp = 0;
  /** all XP collected this run */
  total = 0;
  /** level-ups earned but not yet resolved by an upgrade choice */
  pending = 0;

  get needed(): number {
    return xpForLevel(this.level);
  }

  get progress(): number {
    return this.level >= XP_CURVE.maxLevel ? 1 : Math.min(1, this.xp / this.needed);
  }

  /** Adds XP and returns the number of level-ups it caused (0..n). Invalid input is ignored. */
  add(amount: number): number {
    if (!Number.isFinite(amount) || amount <= 0) return 0;
    this.total += amount;
    if (this.level >= XP_CURVE.maxLevel) return 0;
    this.xp += amount;
    let ups = 0;
    while (this.level < XP_CURVE.maxLevel && this.xp >= this.needed) {
      this.xp -= this.needed;
      this.level++;
      ups++;
    }
    this.pending += ups;
    return ups;
  }

  reset(): void {
    this.level = 1;
    this.xp = this.total = this.pending = 0;
  }
}
