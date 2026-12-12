import * as THREE from 'three';
import type { Zombie } from '../entities/Zombie';
import { lerp } from '../core/math';
import { DEATH_DURATION } from '../entities/EnemyManager';
import type { MaterialLibrary } from './materials';

const SKIN = [0x95a67c, 0xa2a88c, 0x87957a, 0xb0a48c].map((c) => new THREE.Color(c));
const SHIRT = [0x6a3030, 0x3c4e62, 0x6e6656, 0x4a5e3e].map((c) => new THREE.Color(c));
const PANTS = [0x2a2a30, 0x3a3226, 0x1f2a36, 0x33302c].map((c) => new THREE.Color(c));
const FLASH = new THREE.Color(1.6, 0.9, 0.85);

/**
 * GPU-instanced zombie crowd. Each body part is ONE InstancedMesh for all zombies
 * (7 draw calls for the whole horde + 1 for blob shadows). Animation is computed per
 * instance on the CPU (walk cycle, attack swing, stagger, fall-over death and sinking).
 */
export class ZombieRenderer {
  readonly group = new THREE.Group();
  private parts: { mesh: THREE.InstancedMesh; palette: THREE.Color[] }[] = [];
  private torso: THREE.InstancedMesh;
  private head: THREE.InstancedMesh;
  private armL: THREE.InstancedMesh;
  private armR: THREE.InstancedMesh;
  private legL: THREE.InstancedMesh;
  private legR: THREE.InstancedMesh;
  private shadows: THREE.InstancedMesh;
  // scratch
  private mRoot = new THREE.Matrix4();
  private mT = new THREE.Matrix4();
  private mR = new THREE.Matrix4();
  private mTorso = new THREE.Matrix4();
  private mOut = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private c = new THREE.Color();

  constructor(readonly capacity: number, lib: MaterialLibrary, castShadows: boolean) {
    // faint emissive keeps the horde readable outside the flashlight cone on small/dark screens
    const mat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, emissive: 0x1c2218 });
    const mk = (geo: THREE.BufferGeometry, palette: THREE.Color[]) => {
      const m = new THREE.InstancedMesh(geo, mat, capacity);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.castShadow = castShadows;
      m.receiveShadow = false;
      m.frustumCulled = false;
      m.setColorAt(0, palette[0]);
      this.group.add(m);
      this.parts.push({ mesh: m, palette });
      return m;
    };
    this.legL = mk(new THREE.BoxGeometry(0.17, 0.86, 0.2).translate(0, -0.43, 0), PANTS);
    this.legR = mk(new THREE.BoxGeometry(0.17, 0.86, 0.2).translate(0, -0.43, 0), PANTS);
    this.torso = mk(new THREE.BoxGeometry(0.46, 0.62, 0.27).translate(0, 0.31, 0), SHIRT);
    this.head = mk(new THREE.IcosahedronGeometry(0.16, 1).scale(1, 1.12, 1), SKIN);
    this.armL = mk(new THREE.BoxGeometry(0.1, 0.1, 0.64).translate(0, 0, 0.3), SKIN);
    this.armR = mk(new THREE.BoxGeometry(0.1, 0.1, 0.64).translate(0, 0, 0.3), SKIN);
    this.shadows = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.1, 1.1).rotateX(-Math.PI / 2), lib.stain, capacity);
    this.shadows.count = 0;
    this.shadows.frustumCulled = false;
    this.group.add(this.shadows);
  }

  setShadows(on: boolean): void {
    for (const p of this.parts) p.mesh.castShadow = on;
  }

  private local(x: number, y: number, z: number, rx: number, ry: number, rz: number): THREE.Matrix4 {
    this.e.set(rx, ry, rz);
    this.mR.makeRotationFromEuler(this.e);
    this.mT.makeTranslation(x, y, z);
    return this.mT.multiply(this.mR);
  }

  update(list: readonly Zombie[], alpha: number, time: number): void {
    let n = 0;
    for (let i = 0; i < list.length && n < this.capacity; i++) {
      const zb = list[i];
      if (!zb.active) continue;
      const x = lerp(zb.px, zb.x, alpha), z = lerp(zb.pz, zb.z, alpha);
      const ph = zb.animPhase;
      let fall = 0, sink = 0, armPitch = -0.3 + Math.sin(ph * 0.9) * 0.12, lean = 0.32, legSwing = Math.sin(ph) * 0.55;
      if (zb.state === 'dying') {
        const t = Math.min(1, zb.deathTime / 0.55);
        fall = t * t * 1.45;
        sink = Math.max(0, zb.deathTime - (DEATH_DURATION - 0.9)) * 0.55;
        legSwing = 0;
        armPitch = -0.5;
      } else if (zb.state === 'attack') {
        const w = zb.type.windup;
        const t = zb.stateTime;
        armPitch = t < w ? -0.3 - (t / w) * 1.0 : -1.3 + Math.min(1, (t - w) / 0.12) * 1.8;
        lean = t < w ? 0.2 : 0.55;
      } else if (zb.state === 'stagger') {
        lean = -0.15;
        armPitch = 0.45;
      }
      // root: position, yaw, fall-over (pivot at feet), scale
      this.e.set(-fall, zb.yaw, 0);
      this.q.setFromEuler(this.e);
      this.v.set(x, -sink, z);
      this.s.setScalar(zb.scale);
      this.mRoot.compose(this.v, this.q, this.s);
      // legs
      this.mOut.multiplyMatrices(this.mRoot, this.local(-0.12, 0.9, 0, legSwing, 0, 0));
      this.legL.setMatrixAt(n, this.mOut);
      this.mOut.multiplyMatrices(this.mRoot, this.local(0.12, 0.9, 0, -legSwing, 0, 0));
      this.legR.setMatrixAt(n, this.mOut);
      // torso (hunched + sway)
      this.mTorso.multiplyMatrices(this.mRoot, this.local(0, 0.88, 0, lean, Math.sin(ph * 0.5) * 0.15, Math.sin(ph) * 0.08));
      this.torso.setMatrixAt(n, this.mTorso);
      this.mOut.multiplyMatrices(this.mTorso, this.local(0, 0.76, 0.05, 0.25, Math.sin(time * 1.3 + zb.id) * 0.3, 0.35 * Math.sin(zb.id)));
      this.head.setMatrixAt(n, this.mOut);
      this.mOut.multiplyMatrices(this.mTorso, this.local(-0.29, 0.54, 0.02, armPitch + Math.sin(ph + 1) * 0.12, 0.1, 0));
      this.armL.setMatrixAt(n, this.mOut);
      this.mOut.multiplyMatrices(this.mTorso, this.local(0.29, 0.54, 0.02, armPitch - Math.sin(ph + 1) * 0.12, -0.1, 0));
      this.armR.setMatrixAt(n, this.mOut);
      // colours (variant + hit flash + darkening when dead)
      const flash = zb.flash > 0 ? zb.flash / 0.12 : 0;
      const dark = zb.state === 'dying' ? 0.55 : 1;
      for (const p of this.parts) {
        this.c.copy(p.palette[(zb.variant + (p.mesh === this.head ? zb.id : 0)) % p.palette.length]).multiplyScalar(dark);
        if (flash) this.c.lerp(FLASH, flash * 0.8);
        p.mesh.setColorAt(n, this.c);
      }
      this.mOut.makeTranslation(x, 0.03, z);
      this.shadows.setMatrixAt(n, this.mOut);
      n++;
    }
    for (const p of this.parts) {
      p.mesh.count = n;
      p.mesh.instanceMatrix.needsUpdate = true;
      if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
    }
    this.shadows.count = n;
    this.shadows.instanceMatrix.needsUpdate = true;
  }
}
