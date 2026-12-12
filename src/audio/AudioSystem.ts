/**
 * Procedural WebAudio sound effects – no audio files, no licensing issues, tiny download.
 * The AudioContext is created/resumed on the first user gesture (required by iOS Safari)
 * and suspended when the page is hidden.
 */
export class AudioSystem {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  enabled = true;
  private lastHit = 0;
  private lastGroan = 0;

  unlock(): void {
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      try {
        this.ctx = new AC();
      } catch {
        return;
      }
      this.master = this.ctx.createGain();
      this.master.gain.value = this.enabled ? 0.5 : 0;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate * 0.6;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
  }

  /** 'none' | 'suspended' | 'running' | 'closed' – for diagnostics. */
  get state(): string {
    return this.ctx ? this.ctx.state : 'none';
  }

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (this.master) this.master.gain.value = on ? 0.5 : 0;
  }

  suspend(): void {
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend().catch(() => undefined);
  }
  resume(): void {
    if (this.ctx && this.ctx.state !== 'running' && this.ctx.state !== 'closed') void this.ctx.resume().catch(() => undefined);
  }

  private ok(): boolean {
    return !!(this.ctx && this.master && this.enabled && this.ctx.state === 'running');
  }

  private noiseBurst(dur: number, freq: number, q: number, gain: number, type: BiquadFilterType = 'bandpass', delay = 0): void {
    const c = this.ctx!, t = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t, Math.random() * 0.3, dur + 0.05);
  }

  private tone(type: OscillatorType, f0: number, f1: number, dur: number, gain: number, delay = 0): void {
    const c = this.ctx!, t = c.currentTime + delay;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /** Weapon-specific shot sound (all procedural). */
  shot(weapon: string = 'sidearm'): void {
    if (!this.ok()) return;
    switch (weapon) {
      case 'breacher': // deep boom + pump rack
        this.noiseBurst(0.28, 900, 0.6, 0.8, 'lowpass');
        this.tone('triangle', 110, 32, 0.22, 0.6);
        this.noiseBurst(0.04, 2600, 5, 0.18, 'bandpass', 0.3);
        this.noiseBurst(0.05, 1900, 5, 0.18, 'bandpass', 0.42);
        break;
      case 'viper': // short, light, rapid
        this.noiseBurst(0.06, 2600, 0.9, 0.32);
        this.tone('square', 210, 90, 0.04, 0.12);
        break;
      case 'sentinel': // sharp crack with a tail
        this.noiseBurst(0.1, 2400, 0.8, 0.5);
        this.tone('triangle', 240, 60, 0.14, 0.42);
        this.noiseBurst(0.3, 500, 0.7, 0.12, 'lowpass', 0.03);
        break;
      default:
        this.noiseBurst(0.12, 1800, 0.7, 0.55);
        this.tone('triangle', 160, 50, 0.1, 0.5);
    }
  }
  private lastXp = 0;
  private xpPitch = 0;
  /** XP orb pickup: tiny rising blips while collecting in a row. */
  xp(): void {
    if (!this.ok()) return;
    const now = performance.now();
    if (now - this.lastXp < 45) return;
    this.xpPitch = now - this.lastXp < 400 ? Math.min(12, this.xpPitch + 1) : 0;
    this.lastXp = now;
    const f = 760 * Math.pow(2, this.xpPitch / 12);
    this.tone('sine', f, f * 1.25, 0.07, 0.07);
  }
  pickup(kind: string): void {
    if (!this.ok()) return;
    if (kind.startsWith('heal')) {
      this.tone('sine', 520, 540, 0.12, 0.14);
      this.tone('sine', 780, 800, 0.2, 0.14, 0.1);
    } else if (kind === 'ammo') {
      this.noiseBurst(0.04, 3200, 5, 0.3);
      this.noiseBurst(0.04, 2600, 5, 0.3, 'bandpass', 0.08);
      this.noiseBurst(0.04, 3000, 5, 0.25, 'bandpass', 0.16);
    } else if (kind.startsWith('w_')) {
      this.noiseBurst(0.05, 2000, 4, 0.35);
      this.noiseBurst(0.07, 1400, 4, 0.35, 'bandpass', 0.18);
      this.tone('triangle', 300, 600, 0.2, 0.1, 0.05);
    } else {
      // boosts: rising sweep
      this.tone('sawtooth', 220, 880, 0.35, 0.07);
      this.tone('sine', 440, 1320, 0.35, 0.08);
    }
  }
  levelUp(): void {
    if (!this.ok()) return;
    [523, 659, 784, 1047].forEach((f, i) => this.tone('triangle', f, f, 0.22, 0.12, i * 0.07));
  }
  click(): void {
    if (!this.ok()) return;
    this.noiseBurst(0.03, 3500, 6, 0.25);
  }
  bruteSmash(): void {
    if (!this.ok()) return;
    this.noiseBurst(0.3, 260, 0.8, 0.55, 'lowpass');
    this.tone('sine', 80, 35, 0.3, 0.4);
  }
  bossIncoming(): void {
    if (!this.ok()) return;
    this.tone('sawtooth', 55, 49, 2.6, 0.16);
    this.tone('sawtooth', 58, 52, 2.6, 0.13);
    this.tone('sine', 110, 98, 2.6, 0.12);
  }
  bossTelegraph(kind: string): void {
    if (!this.ok()) return;
    if (kind === 'slam') this.tone('sawtooth', 70, 190, 1.0, 0.09);
    else if (kind === 'charge') this.noiseBurst(0.9, 320, 1.5, 0.35, 'lowpass');
    else this.tone('sawtooth', 140, 90, 0.9, 0.12);
  }
  bossSlam(): void {
    if (!this.ok()) return;
    this.noiseBurst(0.6, 220, 0.7, 0.9, 'lowpass');
    this.tone('sine', 75, 28, 0.55, 0.7);
  }
  bossRoar(): void {
    if (!this.ok()) return;
    this.tone('sawtooth', 130, 62, 1.3, 0.18);
    this.tone('sawtooth', 137, 66, 1.3, 0.14);
    this.noiseBurst(1.1, 600, 0.8, 0.25, 'lowpass');
  }
  bossDeath(): void {
    if (!this.ok()) return;
    this.tone('sawtooth', 120, 30, 2.2, 0.2);
    this.noiseBurst(1.4, 300, 0.6, 0.5, 'lowpass');
    [392, 494, 587, 784].forEach((f, i) => this.tone('triangle', f, f, 0.5, 0.1, 1.0 + i * 0.12));
  }
  hit(): void {
    if (!this.ok()) return;
    const now = performance.now();
    if (now - this.lastHit < 40) return;
    this.lastHit = now;
    this.noiseBurst(0.06, 700, 2, 0.25);
  }
  kill(): void {
    if (!this.ok()) return;
    this.tone('sawtooth', 140, 45, 0.35, 0.12);
    this.noiseBurst(0.2, 300, 1, 0.2, 'lowpass');
  }
  hurt(): void {
    if (!this.ok()) return;
    this.tone('square', 110, 60, 0.18, 0.18);
  }
  reload(): void {
    if (!this.ok()) return;
    this.noiseBurst(0.04, 3000, 4, 0.2);
    this.noiseBurst(0.05, 2200, 4, 0.2, 'bandpass', 0.35);
  }
  surge(): void {
    if (!this.ok()) return;
    this.tone('sawtooth', 90, 70, 1.2, 0.12);
    this.tone('sawtooth', 93, 72, 1.2, 0.1);
  }
  /** Occasional distant groan; rate limited. */
  groan(distance: number): void {
    if (!this.ok()) return;
    const now = performance.now();
    if (now - this.lastGroan < 2500) return;
    this.lastGroan = now;
    const c = this.ctx!, t = c.currentTime;
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(95 + Math.random() * 30, t);
    o.frequency.linearRampToValueAtTime(70, t + 0.9);
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 500;
    const g = c.createGain();
    const v = Math.max(0.02, 0.12 - distance * 0.004);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(v, t + 0.2);
    g.gain.exponentialRampToValueAtTime(0.001, t + 1.0);
    o.connect(f).connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + 1.05);
  }
}
