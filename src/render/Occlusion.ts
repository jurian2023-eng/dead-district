import * as THREE from 'three';

/**
 * Dynamic building occlusion (Phase 01.2).
 *
 * Every building gets a numeric id that is baked into its (statically batched) geometry as the
 * vertex attribute `aOcc`. A small uniform array holds one fade value per id. Static-batch
 * materials discard fragments of fading buildings with a screen-space dither, so everything stays
 * opaque: no transparency sorting, correct depth, no extra draw calls, no post-processing.
 * The lowest {@link OCC_STUB_HEIGHT} metres stay visible as a footprint outline, and a custom
 * depth material fades the building's shadow too.
 *
 * Which buildings fade is decided on the CPU by {@link OcclusionController}: rays from the player,
 * a ring of points around them and nearby zombies towards the camera are tested against each
 * building's bounding box. This is purely visual: collision, navigation and combat use the
 * untouched world data.
 */

/** Ids 1..MAX_OCCLUDERS-1 are usable; id 0 means "never fades". */
export const MAX_OCCLUDERS = 128;
/** Height (m) of the footprint stub that stays visible while a building is hidden. */
export const OCC_STUB_HEIGHT = 0.95;

export const occlusionUniforms = {
  uOccFade: { value: new Float32Array(MAX_OCCLUDERS) },
  uOccStub: { value: OCC_STUB_HEIGHT },
};

const VERT_DECL = 'attribute float aOcc;\nvarying float vOcc;\nvarying float vOccY;';
const VERT_BODY = 'vOcc = aOcc;\nvOccY = (modelMatrix * vec4(transformed, 1.0)).y;';
const FRAG_DECL = `varying float vOcc;\nvarying float vOccY;\nuniform vec4 uOccFade[${MAX_OCCLUDERS / 4}];\nuniform float uOccStub;`;
const FRAG_BODY = `
  if (vOcc > 0.5) {
    int occId = int(vOcc + 0.5);
    float occF = uOccFade[occId >> 2][occId & 3];
    if (occF > 0.001 && vOccY > uOccStub) {
      // interleaved gradient noise: stable screen-door pattern, only visible mid-transition
      float occN = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
      if (occN < occF) discard;
    }
  }`;

function patch(shader: THREE.WebGLProgramParametersWithUniforms): void {
  Object.assign(shader.uniforms, occlusionUniforms);
  shader.vertexShader = shader.vertexShader
    .replace('#include <common>', `#include <common>\n${VERT_DECL}`)
    .replace('#include <project_vertex>', `#include <project_vertex>\n${VERT_BODY}`);
  shader.fragmentShader = shader.fragmentShader
    .replace('#include <common>', `#include <common>\n${FRAG_DECL}`)
    .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>\n${FRAG_BODY}`);
}

const patched = new WeakSet<THREE.Material>();

/** Adds the per-building fade to a material (idempotent). Meshes without `aOcc` read id 0. */
export function applyOcclusionFade(m: THREE.Material): void {
  if (patched.has(m)) return;
  patched.add(m);
  m.onBeforeCompile = patch;
  m.customProgramCacheKey = () => 'dd-occl';
}

let depthMat: THREE.MeshDepthMaterial | null = null;
/** Shared shadow-pass material so hidden buildings stop casting shadows. */
export function occlusionDepthMaterial(): THREE.MeshDepthMaterial {
  if (!depthMat) {
    depthMat = new THREE.MeshDepthMaterial();
    applyOcclusionFade(depthMat);
  }
  return depthMat;
}

export interface OccluderBox {
  id: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  /** total height incl. roof clutter */
  h: number;
}

export interface OcclusionParams {
  /** Ring radii (m) around the player that must stay visible. */
  rings: readonly number[];
  pointsPerRing: number;
  /** Max zombies used as extra sample points, and their max distance from the player. */
  maxZombies: number;
  zombieRadius: number;
  /** Sample height above ground (m). */
  sampleY: number;
  /** Boxes are inflated by this margin (m) so decisions are not made at the exact silhouette edge. */
  margin: number;
  /** A building stays hidden this long (s) after it last blocked a sample (anti-flicker). */
  hold: number;
  /** Fade durations (s). */
  fadeOut: number;
  fadeIn: number;
}

export const DEFAULT_OCCLUSION: OcclusionParams = {
  rings: [4.5, 9],
  pointsPerRing: 8,
  maxZombies: 16,
  zombieRadius: 18,
  sampleY: 0.8,
  margin: 0.6,
  hold: 0.35,
  fadeOut: 0.18,
  fadeIn: 0.32,
};

/**
 * Segment (sx,sy,sz)→(cx,cy,cz) vs. axis-aligned box [x0,x1]×[0,h]×[z0,z1].
 * Returns true if the segment passes through the box (entering after its start).
 */
export function segmentHitsBox(
  sx: number, sy: number, sz: number, cx: number, cy: number, cz: number,
  x0: number, x1: number, h: number, z0: number, z1: number,
): boolean {
  let t0 = 0, t1 = 1;
  const d = [cx - sx, cy - sy, cz - sz];
  const s = [sx, sy, sz];
  const lo = [x0, 0, z0], hi = [x1, h, z1];
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-9) {
      if (s[i] < lo[i] || s[i] > hi[i]) return false;
      continue;
    }
    let ta = (lo[i] - s[i]) / d[i], tb = (hi[i] - s[i]) / d[i];
    if (ta > tb) [ta, tb] = [tb, ta];
    if (ta > t0) t0 = ta;
    if (tb < t1) t1 = tb;
    if (t0 > t1) return false;
  }
  return true;
}

/** Decides per frame which buildings hide the play area, with hysteresis and smooth fades. */
export class OcclusionController {
  readonly fade: Float32Array;
  private readonly hold: Float32Array;
  private readonly samples: number[] = [];
  /** per sample: true for ring points (only allowed to hide buildings in front of the player) */
  private readonly ring: boolean[] = [];
  private readonly zs: { d: number; x: number; z: number }[] = [];
  /** ids currently targeted as hidden (for diagnostics / tests) */
  hiddenCount = 0;

  constructor(readonly boxes: readonly OccluderBox[], readonly p: OcclusionParams = DEFAULT_OCCLUSION, out?: Float32Array) {
    this.fade = out ?? new Float32Array(MAX_OCCLUDERS);
    this.hold = new Float32Array(MAX_OCCLUDERS);
    for (const b of boxes) if (b.id <= 0 || b.id >= MAX_OCCLUDERS) throw new Error(`occluder id out of range: ${b.id}`);
  }

  private insideAny(x: number, z: number): boolean {
    for (const b of this.boxes) if (x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ) return true;
    return false;
  }

  /**
   * @param cam camera world position
   * @param px,pz player (or focus) position
   * @param zombies living zombies (only x/z are read)
   */
  update(dt: number, cam: { x: number; y: number; z: number }, px: number, pz: number, zombies: readonly { x: number; z: number }[] = []): void {
    const p = this.p;
    // ---- sample points that must stay visible
    const S = this.samples, R = this.ring;
    S.length = 0;
    R.length = 0;
    S.push(px, pz);
    R.push(false);
    p.rings.forEach((r, ri) => {
      for (let i = 0; i < p.pointsPerRing; i++) {
        const a = ((i + ri * 0.5) / p.pointsPerRing) * Math.PI * 2;
        S.push(px + Math.cos(a) * r, pz + Math.sin(a) * r);
        R.push(true);
      }
    });
    if (zombies.length && p.maxZombies > 0) {
      const zs = this.zs;
      zs.length = 0;
      const r2 = p.zombieRadius * p.zombieRadius;
      for (const z of zombies) {
        const d = (z.x - px) ** 2 + (z.z - pz) ** 2;
        if (d < r2) zs.push({ d, x: z.x, z: z.z });
      }
      if (zs.length > p.maxZombies) zs.sort((a, b) => a.d - b.d);
      for (let i = 0; i < Math.min(zs.length, p.maxZombies); i++) {
        S.push(zs[i].x, zs[i].z);
        R.push(false);
      }
    }
    // ground inside a building is never relevant (and the player can never be there)
    for (let i = S.length - 2; i >= 2; i -= 2) {
      if (this.insideAny(S[i], S[i + 1])) {
        S.splice(i, 2);
        R.splice(i / 2, 1);
      }
    }
    // horizontal view direction; depth = distance along it from the camera
    let fx = px - cam.x, fz = pz - cam.z;
    const fl = Math.hypot(fx, fz) || 1;
    fx /= fl;
    fz /= fl;
    const playerDepth = fx * (px - cam.x) + fz * (pz - cam.z);

    // ---- which buildings block at least one sample
    const m = p.margin, sy = p.sampleY;
    const reach = Math.max(...p.rings, p.zombieRadius) + 30;
    let hidden = 0;
    for (const b of this.boxes) {
      let hit = false;
      // coarse reject: far from the player
      if (b.maxX < px - reach || b.minX > px + reach || b.maxZ < pz - reach || b.minZ > pz + reach) hit = false;
      else {
        // nearest corner depth: ring points must not hide buildings that stand behind the player
        const ax = fx * (b.minX - cam.x), bx = fx * (b.maxX - cam.x), az = fz * (b.minZ - cam.z), bz = fz * (b.maxZ - cam.z);
        const inFront = Math.min(ax, bx) + Math.min(az, bz) < playerDepth;
        for (let i = 0; i < S.length && !hit; i += 2) {
          if (R[i / 2] && !inFront) continue;
          const sx = S[i], sz = S[i + 1];
          // inside the inflated margin (right next to the wall): use the exact box so a building
          // behind the player is not hidden just because the player touches it
          const nearWall = sx > b.minX - m && sx < b.maxX + m && sz > b.minZ - m && sz < b.maxZ + m;
          const e = nearWall ? 0 : m;
          hit = segmentHitsBox(sx, sy, sz, cam.x, cam.y, cam.z, b.minX - e, b.maxX + e, b.h + e, b.minZ - e, b.maxZ + e);
        }
      }
      const id = b.id;
      if (hit) this.hold[id] = p.hold;
      else this.hold[id] = Math.max(0, this.hold[id] - dt);
      const target = this.hold[id] > 0 ? 1 : 0;
      if (target) hidden++;
      const f = this.fade[id];
      this.fade[id] = target === 1 ? Math.min(1, f + dt / p.fadeOut) : Math.max(0, f - dt / p.fadeIn);
    }
    this.hiddenCount = hidden;
  }

  /** Instantly shows everything (e.g. on round restart). */
  reset(): void {
    this.fade.fill(0);
    this.hold.fill(0);
    this.hiddenCount = 0;
  }
}
