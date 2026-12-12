export class RoundStats {
  time = 0;
  kills = 0;
  shots = 0;
  hits = 0;
  damageTaken = 0;
  peakAlive = 0;
  /** Phase 02 */
  readonly killsByType: Record<string, number> = {};
  readonly weaponsUsed = new Set<string>();
  /** chosen upgrade ids in pick order */
  readonly upgrades: string[] = [];
  bossDefeated = false;
  bossTime = 0;
  pickups = 0;

  reset(): void {
    this.time = this.kills = this.shots = this.hits = this.damageTaken = this.peakAlive = 0;
    for (const k of Object.keys(this.killsByType)) delete this.killsByType[k];
    this.weaponsUsed.clear();
    this.upgrades.length = 0;
    this.bossDefeated = false;
    this.bossTime = 0;
    this.pickups = 0;
  }

  get accuracy(): number {
    return this.shots ? Math.min(1, this.hits / this.shots) : 0; // pierce can hit several targets
  }

  /** Score: survival time + kills (weighted by enemy type) + accuracy bonus. */
  get score(): number {
    let typeBonus = 0;
    for (const [k, n] of Object.entries(this.killsByType)) typeBonus += n * (TYPE_SCORE[k] ?? 0);
    return Math.floor(this.time * 10 + this.kills * 25 + typeBonus + this.accuracy * this.kills * 10);
  }
}

/** extra score per kill on top of the flat 25 */
const TYPE_SCORE: Record<string, number> = { walker: 0, runner: 10, brute: 60, butcher: 0 };
