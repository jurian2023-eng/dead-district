/**
 * Frame-time statistics + adaptive resolution scaling.
 * When the moving average FPS stays below target, render scale is reduced stepwise;
 * when there is head-room for a while, it is raised again (hysteresis prevents oscillation).
 */
export class PerfMonitor {
  private samples = new Float32Array(120);
  private idx = 0;
  private count = 0;
  private lowTime = 0;
  private highTime = 0;
  renderScale = 1;
  minScale = 0.6;
  targetFps = 50;
  adaptive = true;
  /** Set when scale changed; consumer applies new pixel ratio and clears it. */
  dirty = false;

  /** last frame time in ms (instantaneous FPS = 1000 / lastFrameMs) */
  lastFrameMs = 0;

  addFrame(dtSec: number): void {
    if (dtSec <= 0 || dtSec > 0.5) return; // ignore pauses / tab switches
    this.lastFrameMs = dtSec * 1000;
    this.samples[this.idx] = dtSec;
    this.idx = (this.idx + 1) % this.samples.length;
    this.count = Math.min(this.count + 1, this.samples.length);
    if (!this.adaptive || this.count < 60) return;
    const fps = this.fps;
    if (fps < this.targetFps - 5) {
      this.lowTime += dtSec;
      this.highTime = 0;
      if (this.lowTime > 2 && this.renderScale > this.minScale) {
        this.renderScale = Math.max(this.minScale, Math.round((this.renderScale - 0.1) * 100) / 100);
        this.lowTime = 0;
        this.dirty = true;
        this.count = 0; // re-measure at new scale
      }
    } else if (fps > this.targetFps + 8) {
      this.highTime += dtSec;
      this.lowTime = 0;
      if (this.highTime > 6 && this.renderScale < 1) {
        this.renderScale = Math.min(1, Math.round((this.renderScale + 0.1) * 100) / 100);
        this.highTime = 0;
        this.dirty = true;
        this.count = 0;
      }
    } else {
      this.lowTime = this.highTime = 0;
    }
  }

  get avgFrameMs(): number {
    if (!this.count) return 0;
    let s = 0;
    for (let i = 0; i < this.count; i++) s += this.samples[i];
    return (s / this.count) * 1000;
  }

  get fps(): number {
    const ms = this.avgFrameMs;
    return ms > 0 ? 1000 / ms : 0;
  }

  /** 95th percentile frame time (ms) of the window – captures stutter better than the average. */
  get p95FrameMs(): number {
    if (!this.count) return 0;
    const arr = Array.from(this.samples.subarray(0, this.count)).sort((a, b) => a - b);
    return arr[Math.min(arr.length - 1, Math.floor(arr.length * 0.95))] * 1000;
  }

  reset(): void {
    this.count = 0;
    this.idx = 0;
    this.lowTime = this.highTime = 0;
  }
}
