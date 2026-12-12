export class RoundStats {
  time = 0;
  kills = 0;
  shots = 0;
  hits = 0;
  damageTaken = 0;
  peakAlive = 0;

  reset(): void {
    this.time = this.kills = this.shots = this.hits = this.damageTaken = this.peakAlive = 0;
  }

  get accuracy(): number {
    return this.shots ? this.hits / this.shots : 0;
  }

  /** Simple score formula: survival time + kills, weighted. */
  get score(): number {
    return Math.floor(this.time * 10 + this.kills * 25 + this.accuracy * this.kills * 10);
  }
}
