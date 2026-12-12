/** Small, allocation-free math helpers shared by simulation and rendering. */

export const TAU = Math.PI * 2;

export const clamp = (v: number, min: number, max: number): number => (v < min ? min : v > max ? max : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Frame-rate independent exponential smoothing factor. */
export const dampFactor = (lambda: number, dt: number): number => 1 - Math.exp(-lambda * dt);

/** Wrap angle to (-PI, PI]. */
export function wrapAngle(a: number): number {
  a = (a + Math.PI) % TAU;
  if (a < 0) a += TAU;
  a -= Math.PI;
  return a <= -Math.PI + 1e-12 ? Math.PI : a;
}

/** Rotate `from` towards `to` by at most `maxStep` radians. */
export function rotateTowards(from: number, to: number, maxStep: number): number {
  const d = wrapAngle(to - from);
  if (Math.abs(d) <= maxStep) return to;
  return wrapAngle(from + Math.sign(d) * maxStep);
}

/** Yaw convention: direction (sin(yaw), cos(yaw)) on the XZ plane (matches three.js rotation.y). */
export const yawFromDir = (dx: number, dz: number): number => Math.atan2(dx, dz);

export const len2 = (x: number, z: number): number => Math.sqrt(x * x + z * z);
export const dist2 = (ax: number, az: number, bx: number, bz: number): number => len2(bx - ax, bz - az);
export const distSq2 = (ax: number, az: number, bx: number, bz: number): number => {
  const dx = bx - ax, dz = bz - az;
  return dx * dx + dz * dz;
};

/** Deterministic PRNG (mulberry32). Used for world generation and testable spawning. */
export class Rng {
  private s: number;
  constructor(seed = 1) {
    this.s = seed >>> 0;
  }
  next(): number {
    let t = (this.s = (this.s + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }
  int(min: number, maxInclusive: number): number {
    return Math.floor(this.range(min, maxInclusive + 1));
  }
  pick<T>(arr: readonly T[]): T {
    return arr[Math.floor(this.next() * arr.length)];
  }
  chance(p: number): boolean {
    return this.next() < p;
  }
}
