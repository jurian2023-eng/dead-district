/**
 * Fixed-timestep simulation loop with variable-rate rendering.
 * - Simulation runs at `stepHz` for deterministic, frame-rate independent gameplay.
 * - Large gaps (tab switch, debugger, slow frame) are clamped to avoid "spiral of death".
 */
export interface LoopCallbacks {
  update(dt: number): void;
  render(alpha: number, frameDt: number): void;
}

export class GameLoop {
  readonly step: number;
  private acc = 0;
  private last = 0;
  private rafId = 0;
  private running = false;
  maxFrameDt = 0.1;
  maxStepsPerFrame = 5;
  /** Simulation speed multiplier – test/debug builds only (automated full-round browser test). */
  timeScale = 1;

  constructor(private readonly cb: LoopCallbacks, stepHz = 60) {
    this.step = 1 / stepHz;
  }

  start(): void {
    if (this.running) return;
    this.running = true;
    this.last = performance.now();
    const tick = (now: number) => {
      if (!this.running) return;
      this.rafId = requestAnimationFrame(tick);
      this.frame(now);
    };
    this.rafId = requestAnimationFrame(tick);
  }

  stop(): void {
    this.running = false;
    cancelAnimationFrame(this.rafId);
  }

  /** Advance by wall-clock time `now` (ms). Public for tests. Returns number of sim steps executed. */
  frame(now: number): number {
    let frameDt = (now - this.last) / 1000;
    this.last = now;
    if (!(frameDt > 0)) frameDt = 0;
    if (frameDt > this.maxFrameDt) frameDt = this.maxFrameDt;
    this.acc += frameDt * this.timeScale;
    const maxSteps = this.maxStepsPerFrame * Math.max(1, Math.ceil(this.timeScale));
    let steps = 0;
    while (this.acc >= this.step && steps < maxSteps) {
      this.cb.update(this.step);
      this.acc -= this.step;
      steps++;
    }
    if (steps === maxSteps) this.acc = 0;
    this.cb.render(this.acc / this.step, frameDt);
    return steps;
  }

  /** Reset timing after resume so no time "catch-up" happens. */
  resetClock(): void {
    this.last = performance.now();
    this.acc = 0;
  }
}
