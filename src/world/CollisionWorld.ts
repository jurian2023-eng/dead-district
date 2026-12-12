/**
 * Static collision world. Obstacles are oriented boxes (OBB) or circles on the XZ plane.
 * Dynamic entities are circles. A coarse grid accelerates broad-phase lookups.
 */
export interface BoxObstacle {
  kind: 'box';
  x: number;
  z: number;
  hw: number; // half width (local X)
  hd: number; // half depth (local Z)
  rot: number; // yaw in radians
  blocksBullets: boolean;
  tag?: string;
}
export interface CircleObstacle {
  kind: 'circle';
  x: number;
  z: number;
  r: number;
  blocksBullets: boolean;
  tag?: string;
}
export type Obstacle = BoxObstacle | CircleObstacle;

export interface Bounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

const GRID = 4;

export class CollisionWorld {
  readonly obstacles: Obstacle[] = [];
  private grid = new Map<number, number[]>();
  private stamp: Uint32Array = new Uint32Array(0);
  private stampId = 1;
  private scratch: number[] = [];

  constructor(readonly bounds: Bounds) {}

  addBox(x: number, z: number, w: number, d: number, rot = 0, blocksBullets = true, tag?: string): BoxObstacle {
    const o: BoxObstacle = { kind: 'box', x, z, hw: w / 2, hd: d / 2, rot, blocksBullets, tag };
    this.add(o);
    return o;
  }

  addCircle(x: number, z: number, r: number, blocksBullets = true, tag?: string): CircleObstacle {
    const o: CircleObstacle = { kind: 'circle', x, z, r, blocksBullets, tag };
    this.add(o);
    return o;
  }

  private add(o: Obstacle): void {
    const idx = this.obstacles.push(o) - 1;
    const ext = o.kind === 'circle' ? o.r : Math.hypot(o.hw, o.hd);
    const x0 = Math.floor((o.x - ext) / GRID), x1 = Math.floor((o.x + ext) / GRID);
    const z0 = Math.floor((o.z - ext) / GRID), z1 = Math.floor((o.z + ext) / GRID);
    for (let cx = x0; cx <= x1; cx++)
      for (let cz = z0; cz <= z1; cz++) {
        const k = key(cx, cz);
        let a = this.grid.get(k);
        if (!a) this.grid.set(k, (a = []));
        a.push(idx);
      }
    if (this.stamp.length < this.obstacles.length) {
      const s = new Uint32Array(this.obstacles.length * 2);
      s.set(this.stamp);
      this.stamp = s;
    }
  }

  /** Obstacle indices near an AABB (deduplicated). */
  private near(minX: number, minZ: number, maxX: number, maxZ: number): number[] {
    const out = this.scratch;
    out.length = 0;
    const id = ++this.stampId;
    for (let cx = Math.floor(minX / GRID); cx <= Math.floor(maxX / GRID); cx++)
      for (let cz = Math.floor(minZ / GRID); cz <= Math.floor(maxZ / GRID); cz++) {
        const a = this.grid.get(key(cx, cz));
        if (!a) continue;
        for (let i = 0; i < a.length; i++) {
          const idx = a[i];
          if (this.stamp[idx] !== id) {
            this.stamp[idx] = id;
            out.push(idx);
          }
        }
      }
    return out;
  }

  /** True if circle overlaps any obstacle or leaves bounds. */
  overlaps(x: number, z: number, r: number): boolean {
    const b = this.bounds;
    if (x - r < b.minX || x + r > b.maxX || z - r < b.minZ || z + r > b.maxZ) return true;
    const list = this.near(x - r, z - r, x + r, z + r);
    for (let i = 0; i < list.length; i++) if (circleVsObstacle(x, z, r, this.obstacles[list[i]], null)) return true;
    return false;
  }

  /**
   * Push a circle out of all obstacles and keep it inside bounds.
   * Writes the corrected position into `out` and returns true if a correction happened.
   */
  resolveCircle(x: number, z: number, r: number, out: { x: number; z: number }): boolean {
    let hit = false;
    const push = { x: 0, z: 0 };
    for (let iter = 0; iter < 3; iter++) {
      let moved = false;
      const list = this.near(x - r, z - r, x + r, z + r);
      for (let i = 0; i < list.length; i++) {
        if (circleVsObstacle(x, z, r, this.obstacles[list[i]], push)) {
          x += push.x;
          z += push.z;
          moved = hit = true;
        }
      }
      if (!moved) break;
    }
    const b = this.bounds;
    const cx = Math.min(Math.max(x, b.minX + r), b.maxX - r);
    const cz = Math.min(Math.max(z, b.minZ + r), b.maxZ - r);
    if (cx !== x || cz !== z) hit = true;
    out.x = cx;
    out.z = cz;
    return hit;
  }

  /**
   * First intersection of segment (x0,z0)->(x1,z1) with a bullet-blocking obstacle.
   * Returns parametric t in [0,1] or -1 when free.
   */
  raycast(x0: number, z0: number, x1: number, z1: number): number {
    const list = this.near(Math.min(x0, x1), Math.min(z0, z1), Math.max(x0, x1), Math.max(z0, z1));
    let best = -1;
    for (let i = 0; i < list.length; i++) {
      const o = this.obstacles[list[i]];
      if (!o.blocksBullets) continue;
      const t = o.kind === 'circle' ? segCircle(x0, z0, x1, z1, o.x, o.z, o.r) : segObb(x0, z0, x1, z1, o);
      if (t >= 0 && (best < 0 || t < best)) best = t;
    }
    return best;
  }

  /** Line of sight check (used by AI to skip flow-field when path is direct). */
  hasLineOfSight(x0: number, z0: number, x1: number, z1: number): boolean {
    return this.raycast(x0, z0, x1, z1) < 0;
  }
}

function key(cx: number, cz: number): number {
  return ((cx + 32768) << 16) | ((cz + 32768) & 0xffff);
}

/** Circle vs obstacle. If `push` given and overlapping, writes the minimal separation vector. */
export function circleVsObstacle(x: number, z: number, r: number, o: Obstacle, push: { x: number; z: number } | null): boolean {
  if (o.kind === 'circle') {
    const dx = x - o.x, dz = z - o.z;
    const rr = r + o.r;
    const d2 = dx * dx + dz * dz;
    if (d2 >= rr * rr) return false;
    if (push) {
      const d = Math.sqrt(d2) || 1e-6;
      const pen = rr - d;
      push.x = d2 === 0 ? pen : (dx / d) * pen;
      push.z = d2 === 0 ? 0 : (dz / d) * pen;
    }
    return true;
  }
  // transform into box-local space
  const c = Math.cos(o.rot), s = Math.sin(o.rot);
  const rx = x - o.x, rz = z - o.z;
  // local axes: X' = (cos, -sin) ; Z' = (sin, cos)  (three.js yaw convention)
  const lx = rx * c - rz * s;
  const lz = rx * s + rz * c;
  const qx = Math.min(Math.max(lx, -o.hw), o.hw);
  const qz = Math.min(Math.max(lz, -o.hd), o.hd);
  let dx = lx - qx, dz = lz - qz;
  const d2 = dx * dx + dz * dz;
  if (d2 >= r * r) return false;
  if (push) {
    let px: number, pz: number;
    if (d2 > 1e-12) {
      const d = Math.sqrt(d2);
      px = (dx / d) * (r - d);
      pz = (dz / d) * (r - d);
    } else {
      // centre inside box: push out along the axis of least penetration
      const ox = o.hw - Math.abs(lx), oz = o.hd - Math.abs(lz);
      if (ox < oz) {
        px = Math.sign(lx || 1) * (ox + r);
        pz = 0;
      } else {
        px = 0;
        pz = Math.sign(lz || 1) * (oz + r);
      }
    }
    // back to world space (inverse rotation)
    push.x = px * c + pz * s;
    push.z = -px * s + pz * c;
    dx = dz = 0;
  }
  return true;
}

/** Segment vs circle, returns entry t in [0,1] or -1. */
export function segCircle(x0: number, z0: number, x1: number, z1: number, cx: number, cz: number, r: number): number {
  const dx = x1 - x0, dz = z1 - z0;
  const fx = x0 - cx, fz = z0 - cz;
  const a = dx * dx + dz * dz;
  const c = fx * fx + fz * fz - r * r;
  if (c <= 0) return 0; // start inside
  if (a === 0) return -1;
  const b = 2 * (fx * dx + fz * dz);
  const disc = b * b - 4 * a * c;
  if (disc < 0) return -1;
  const t = (-b - Math.sqrt(disc)) / (2 * a);
  return t >= 0 && t <= 1 ? t : -1;
}

function segObb(x0: number, z0: number, x1: number, z1: number, o: BoxObstacle): number {
  const c = Math.cos(o.rot), s = Math.sin(o.rot);
  const ax = (x0 - o.x) * c - (z0 - o.z) * s, az = (x0 - o.x) * s + (z0 - o.z) * c;
  const bx = (x1 - o.x) * c - (z1 - o.z) * s, bz = (x1 - o.x) * s + (z1 - o.z) * c;
  return segAabb(ax, az, bx, bz, o.hw, o.hd);
}

/** Slab test against centred AABB [-hw,hw]x[-hd,hd]. */
export function segAabb(ax: number, az: number, bx: number, bz: number, hw: number, hd: number): number {
  let tmin = 0, tmax = 1;
  const dx = bx - ax, dz = bz - az;
  const slabs: [number, number, number][] = [
    [ax, dx, hw],
    [az, dz, hd],
  ];
  for (const [p, d, h] of slabs) {
    if (Math.abs(d) < 1e-9) {
      if (p < -h || p > h) return -1;
    } else {
      let t1 = (-h - p) / d, t2 = (h - p) / d;
      if (t1 > t2) [t1, t2] = [t2, t1];
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) return -1;
    }
  }
  return tmin;
}
