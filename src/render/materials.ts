import * as THREE from 'three';
import type { QualityLevel } from './Quality';
import * as T from './textures';
import type { BuildingStyle } from '../world/WorldLayout';

/** Shared uniforms for the building occlusion cut-out (see `applyCutout`). */
export const cutoutUniforms = {
  uCutCenter: { value: new THREE.Vector2(-9999, -9999) },
  uCutRadius: { value: 150 },
  uCutDepth: { value: 0 },
};

/**
 * Screen-space dithered cut-out: fragments of occluders that are closer to the camera than the
 * player and inside a circle around the player's screen position are discarded. Keeps the player
 * readable behind tall buildings while still allowing static batching (no per-object fading).
 */
export function applyCutout(m: THREE.Material): void {
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, cutoutUniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec2 uCutCenter;\nuniform float uCutRadius;\nuniform float uCutDepth;')
      .replace(
        '#include <clipping_planes_fragment>',
        `#include <clipping_planes_fragment>
        {
          float cr = length(gl_FragCoord.xy - uCutCenter) / uCutRadius;
          if (cr < 1.0 && -vViewPosition.z < uCutDepth - 1.5) {
            float fade = smoothstep(0.55, 1.0, cr);
            float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
            if (ign > fade) discard;
          }
        }`,
      );
  };
  m.customProgramCacheKey = () => 'dd-cutout';
}

type MatParams = THREE.MeshStandardMaterialParameters;

/**
 * Central material library. On 'low' quality Lambert materials are used (much cheaper
 * fragment shading on older mobile GPUs); otherwise PBR Standard materials.
 * Sharing materials is what makes static batching effective.
 */
export class MaterialLibrary {
  private cache = new Map<string, THREE.Material>();
  readonly textures: THREE.Texture[] = [];
  readonly facades: Record<BuildingStyle, THREE.Material[]>;
  readonly storefronts: THREE.Material[];
  readonly lampFlicker: THREE.MeshBasicMaterial;
  readonly poolFlicker: THREE.MeshBasicMaterial;
  readonly policeRed: THREE.MeshBasicMaterial;
  readonly policeBlue: THREE.MeshBasicMaterial;
  readonly asphaltTex: THREE.Texture;
  readonly sidewalkTex: THREE.Texture;
  readonly poolTex: THREE.Texture;
  readonly shadowTex: THREE.Texture;
  readonly bloodTex: THREE.Texture;

  constructor(readonly level: QualityLevel) {
    this.asphaltTex = this.track(T.asphaltTexture());
    this.sidewalkTex = this.track(T.sidewalkTexture());
    this.poolTex = this.track(T.radialTexture('rgba(255,255,255,1)', 'rgba(255,255,255,0)'));
    this.shadowTex = this.track(T.radialTexture('rgba(0,0,0,0.75)', 'rgba(0,0,0,0)'));
    this.bloodTex = this.track(T.bloodTexture());
    const styles: BuildingStyle[] = ['brick', 'concrete', 'store', 'office'];
    this.facades = {} as Record<BuildingStyle, THREE.Material[]>;
    let seed = 100;
    for (const st of styles) {
      this.facades[st] = [0, 1].map(() => {
        const { map, emissive } = T.facadeTexture(st, seed++);
        this.track(map);
        this.track(emissive);
        const m = this.make({ map, emissiveMap: emissive, emissive: 0xffffff, emissiveIntensity: 1.1, roughness: 0.92 });
        applyCutout(m);
        return m;
      });
    }
    this.storefronts = [1, 2, 3].map((i) => {
      const m = this.make({ map: this.track(T.storefrontTexture(500 + i)), roughness: 0.7 });
      applyCutout(m);
      return m;
    });
    this.lampFlicker = new THREE.MeshBasicMaterial({ color: 0xffd9a0 });
    this.poolFlicker = this.pool(0xffb766, 0.62, 'flick');
    this.policeRed = new THREE.MeshBasicMaterial({ color: 0xff2020 });
    this.policeBlue = new THREE.MeshBasicMaterial({ color: 0x2050ff });
  }

  private track<Tx extends THREE.Texture>(t: Tx): Tx {
    this.textures.push(t);
    return t;
  }

  private make(p: MatParams): THREE.Material {
    if (this.level === 'low') {
      const { roughness: _r, metalness: _m, ...rest } = p;
      return new THREE.MeshLambertMaterial(rest as THREE.MeshLambertMaterialParameters);
    }
    return new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, ...p });
  }

  /** Cached solid material by name. */
  get(name: string, p: MatParams | (() => MatParams), cutout = false): THREE.Material {
    let m = this.cache.get(name);
    if (!m) {
      m = this.make(typeof p === 'function' ? p() : p);
      if (cutout) applyCutout(m);
      this.cache.set(name, m);
    }
    return m;
  }

  /** Additive ground light pool material. */
  pool(color: number, opacity: number, key = ''): THREE.MeshBasicMaterial {
    const name = `pool:${color}:${opacity}:${key}`;
    let m = this.cache.get(name) as THREE.MeshBasicMaterial | undefined;
    if (!m) {
      m = new THREE.MeshBasicMaterial({
        map: this.poolTex,
        color,
        transparent: true,
        opacity,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
      });
      this.cache.set(name, m);
    }
    return m;
  }

  // --- frequently used named materials ---
  get asphalt() { return this.get('asphalt', { map: this.asphaltTex, roughness: 0.95 }); }
  get sidewalk() { return this.get('sidewalk', { map: this.sidewalkTex, roughness: 0.9 }); }
  get roof() { return this.get('roof', () => ({ map: this.track(T.gravelTexture()), roughness: 1 }), true); }
  get trim() { return this.get('trim', { color: 0x6d6a65, roughness: 0.9 }, true); }
  get trimDark() { return this.get('trimDark', { color: 0x262626, roughness: 0.8 }, true); }
  get metal() { return this.get('metal', { color: 0x5d6266, roughness: 0.55, metalness: 0.6 }, true); }
  get metalDark() { return this.get('metalDark', { color: 0x2a2d30, roughness: 0.6, metalness: 0.5 }); }
  get rust() { return this.get('rust', { color: 0x6b3a22, roughness: 0.9, metalness: 0.2 }); }
  get concrete() { return this.get('concrete', { color: 0x8a8984, roughness: 0.95 }); }
  get glass() { return this.get('glass', { color: 0x0d1418, roughness: 0.15, metalness: 0.6 }); }
  get rubber() { return this.get('rubber', { color: 0x151515, roughness: 0.9 }); }
  get burnt() { return this.get('burnt', { color: 0x1c1a18, roughness: 1 }); }
  get lineWhite() { return this.get('lineWhite', { color: 0xb9b6ad, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1 }); }
  get lineYellow() { return this.get('lineYellow', { color: 0xb08a2a, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1 }); }
  get lampOn() { return this.get('lampOn', { color: 0x222222, emissive: 0xffd9a0, emissiveIntensity: 2.2 }); }
  get lampOff() { return this.get('lampOff', { color: 0x1a1a1a, roughness: 0.6 }); }
  get puddle() {
    return this.get('puddle', { color: 0x1a222a, roughness: 0.06, metalness: 0, alphaMap: this.poolTex, transparent: true, opacity: 0.75, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
  }
  get stain() {
    let m = this.cache.get('stain');
    if (!m) {
      m = new THREE.MeshBasicMaterial({ map: this.shadowTex, transparent: true, depthWrite: false, opacity: 0.8, polygonOffset: true, polygonOffsetFactor: -2 });
      this.cache.set('stain', m);
    }
    return m;
  }
  get bloodDecal() {
    let m = this.cache.get('bloodDecal');
    if (!m) {
      m = new THREE.MeshBasicMaterial({ map: this.bloodTex, transparent: true, depthWrite: false, opacity: 0.85, polygonOffset: true, polygonOffsetFactor: -3 });
      this.cache.set('bloodDecal', m);
    }
    return m;
  }
  stripes(name: string, a: string, b: string) {
    return this.get('stripes:' + name, () => ({ map: this.track(T.stripeTexture(a, b)), roughness: 0.8 }));
  }
  paint(hex: number) {
    return this.get('paint:' + hex, { color: hex, roughness: 0.45, metalness: 0.35 });
  }

  dispose(): void {
    for (const m of this.cache.values()) m.dispose();
    for (const t of this.textures) t.dispose();
  }
}
