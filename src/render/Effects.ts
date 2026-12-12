import * as THREE from 'three';
import type { Bullet } from '../combat/ProjectileSystem';
import type { MaterialLibrary } from './materials';

/**
 * Pooled visual effects: particles (blood, sparks), blood decals, bullet tracers, muzzle light.
 * Everything is a fixed-capacity InstancedMesh -> constant draw calls, zero allocations per frame.
 */
export class Effects {
  readonly group = new THREE.Group();
  private particles: THREE.InstancedMesh;
  private pPos: Float32Array;
  private pVel: Float32Array;
  private pLife: Float32Array;
  private pSize: Float32Array;
  private pNext = 0;
  private decals: THREE.InstancedMesh;
  private decalNext = 0;
  private tracers: THREE.InstancedMesh;
  readonly muzzleLight: THREE.PointLight;
  /** expanding ground shock rings (boss slam, pickups, level-up) */
  private rings: THREE.InstancedMesh;
  private ringData = new Float32Array(8 * 5); // x, z, radius, life, maxLife
  private ringNext = 0;
  private ringCol: THREE.Color[] = Array.from({ length: 8 }, () => new THREE.Color());
  private muzzleT = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private c = new THREE.Color();
  private hidden = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor(private readonly cap: number, lib: MaterialLibrary) {
    this.particles = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshBasicMaterial({ color: 0xffffff }), cap);
    this.particles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.particles.frustumCulled = false;
    this.pPos = new Float32Array(cap * 3);
    this.pVel = new Float32Array(cap * 3);
    this.pLife = new Float32Array(cap);
    this.pSize = new Float32Array(cap);
    for (let i = 0; i < cap; i++) {
      this.particles.setMatrixAt(i, this.hidden);
      this.particles.setColorAt(i, this.c.set(0xffffff));
    }
    this.decals = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), lib.bloodDecal, 64);
    for (let i = 0; i < 64; i++) this.decals.setMatrixAt(i, this.hidden);
    this.decals.frustumCulled = false;
    this.decals.renderOrder = 1;
    this.tracers = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1).translate(0, 0, -0.5),
      new THREE.MeshBasicMaterial({ color: 0xffd28a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
      96,
    );
    this.tracers.count = 0;
    this.tracers.frustumCulled = false;
    this.muzzleLight = new THREE.PointLight(0xffa850, 0, 9, 1.8);
    this.rings = new THREE.InstancedMesh(
      new THREE.RingGeometry(0.86, 1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }),
      8,
    );
    this.rings.count = 8;
    this.rings.frustumCulled = false;
    for (let i = 0; i < 8; i++) {
      this.rings.setMatrixAt(i, this.hidden);
      this.rings.setColorAt(i, this.c.set(0xffffff));
    }
    this.group.add(this.particles, this.decals, this.tracers, this.muzzleLight, this.rings);
  }

  /** Expanding ground ring (shockwave / pickup feedback). */
  ring(x: number, z: number, radius: number, color: number, life = 0.45): void {
    const i = this.ringNext;
    this.ringNext = (this.ringNext + 1) % 8;
    this.ringData.set([x, z, radius, life, life], i * 5);
    this.ringCol[i].set(color);
  }

  burst(x: number, y: number, z: number, dirX: number, dirZ: number, count: number, color: number, speed: number, size = 0.07): void {
    this.c.set(color);
    for (let k = 0; k < count; k++) {
      const i = this.pNext;
      this.pNext = (this.pNext + 1) % this.cap;
      const a = Math.atan2(dirX, dirZ) + (Math.random() - 0.5) * 1.6;
      const sp = speed * (0.4 + Math.random() * 0.8);
      this.pPos[i * 3] = x;
      this.pPos[i * 3 + 1] = y;
      this.pPos[i * 3 + 2] = z;
      this.pVel[i * 3] = Math.sin(a) * sp;
      this.pVel[i * 3 + 1] = 1 + Math.random() * 3;
      this.pVel[i * 3 + 2] = Math.cos(a) * sp;
      this.pLife[i] = 0.5 + Math.random() * 0.5;
      this.pSize[i] = size * (0.6 + Math.random() * 0.8);
      this.particles.setColorAt(i, this.c);
    }
    if (this.particles.instanceColor) this.particles.instanceColor.needsUpdate = true;
  }

  blood(x: number, z: number, dirX: number, dirZ: number, kill: boolean): void {
    this.burst(x, 1.1, z, dirX, dirZ, kill ? 16 : 7, 0x5a0808, kill ? 4 : 3);
    if (kill || Math.random() < 0.3) this.decal(x + dirX * 0.6, z + dirZ * 0.6, kill ? 1.6 : 0.9);
  }

  sparks(x: number, z: number): void {
    this.burst(x, 0.9, z, 0, 0, 6, 0xffc060, 3.5, 0.04);
  }

  decal(x: number, z: number, size: number): void {
    const i = this.decalNext;
    this.decalNext = (this.decalNext + 1) % 64;
    this.e.set(0, Math.random() * 6.28, 0);
    this.q.setFromEuler(this.e);
    this.v.set(x, 0.035 + i * 0.0002, z);
    this.s.set(size, 1, size);
    this.m.compose(this.v, this.q, this.s);
    this.decals.setMatrixAt(i, this.m);
    this.decals.instanceMatrix.needsUpdate = true;
  }

  muzzle(x: number, z: number, strength = 1): void {
    this.muzzleLight.position.set(x, 1.4, z);
    this.muzzleT = 0.06;
    this.muzzleStrength = strength;
  }
  private muzzleStrength = 1;

  clear(): void {
    this.pLife.fill(0);
    for (let i = 0; i < 8; i++) {
      this.ringData[i * 5 + 3] = 0;
      this.rings.setMatrixAt(i, this.hidden);
    }
    this.rings.instanceMatrix.needsUpdate = true;
    for (let i = 0; i < this.cap; i++) this.particles.setMatrixAt(i, this.hidden);
    for (let i = 0; i < 64; i++) this.decals.setMatrixAt(i, this.hidden);
    this.particles.instanceMatrix.needsUpdate = this.decals.instanceMatrix.needsUpdate = true;
  }

  update(dt: number, bullets: Iterable<Bullet>): void {
    // particles
    for (let i = 0; i < this.cap; i++) {
      if (this.pLife[i] <= 0) continue;
      this.pLife[i] -= dt;
      const o = i * 3;
      if (this.pLife[i] <= 0) {
        this.particles.setMatrixAt(i, this.hidden);
        continue;
      }
      this.pVel[o + 1] -= 14 * dt;
      this.pPos[o] += this.pVel[o] * dt;
      this.pPos[o + 1] += this.pVel[o + 1] * dt;
      this.pPos[o + 2] += this.pVel[o + 2] * dt;
      if (this.pPos[o + 1] < 0.03) {
        this.pPos[o + 1] = 0.03;
        this.pVel[o] *= 0.3;
        this.pVel[o + 2] *= 0.3;
        this.pVel[o + 1] = 0;
      }
      const s = this.pSize[i] * Math.min(1, this.pLife[i] * 3);
      this.m.makeScale(s, s, s).setPosition(this.pPos[o], this.pPos[o + 1], this.pPos[o + 2]);
      this.particles.setMatrixAt(i, this.m);
    }
    this.particles.instanceMatrix.needsUpdate = true;
    // tracers
    let n = 0;
    for (const b of bullets) {
      if (n >= 96) break;
      const len = Math.min(2.2, b.travelled + 0.3);
      this.e.set(0, Math.atan2(b.dx, b.dz), 0);
      this.q.setFromEuler(this.e);
      this.v.set(b.x, 1.35, b.z);
      this.s.set(0.05, 0.05, len);
      this.m.compose(this.v, this.q, this.s);
      this.tracers.setMatrixAt(n++, this.m);
    }
    this.tracers.count = n;
    this.tracers.instanceMatrix.needsUpdate = true;
    // muzzle light
    if (this.muzzleT > 0) {
      this.muzzleT -= dt;
      this.muzzleLight.intensity = Math.max(0, this.muzzleT / 0.06) * 30 * this.muzzleStrength;
    } else this.muzzleLight.intensity = 0;
    // shock rings
    let ringsDirty = false;
    for (let i = 0; i < 8; i++) {
      const o = i * 5;
      if (this.ringData[o + 3] <= 0) continue;
      this.ringData[o + 3] -= dt;
      ringsDirty = true;
      if (this.ringData[o + 3] <= 0) {
        this.rings.setMatrixAt(i, this.hidden);
        continue;
      }
      const k = 1 - this.ringData[o + 3] / this.ringData[o + 4];
      const r = this.ringData[o + 2] * (0.25 + 0.75 * Math.sqrt(k));
      this.m.makeScale(r, 1, r).setPosition(this.ringData[o], 0.08, this.ringData[o + 1]);
      this.rings.setMatrixAt(i, this.m);
      this.rings.setColorAt(i, this.c.copy(this.ringCol[i]).multiplyScalar(1 - k)); // additive: darker = fainter
    }
    if (ringsDirty) {
      this.rings.instanceMatrix.needsUpdate = true;
      if (this.rings.instanceColor) this.rings.instanceColor.needsUpdate = true;
    }
  }
}
