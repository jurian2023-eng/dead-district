import * as THREE from 'three';
import type { Player } from '../entities/Player';
import { lerp } from '../core/math';
import type { QualityProfile } from './Quality';
import type { MaterialLibrary } from './materials';

/**
 * Procedurally built survivor character (original design: hooded jacket, olive vest,
 * backpack, sidearm) with code-driven walk / recoil / hurt / death animation and flashlight.
 */
export class PlayerView {
  readonly root = new THREE.Group();
  private body = new THREE.Group();
  private legL = new THREE.Group();
  private legR = new THREE.Group();
  private arms = new THREE.Group();
  private torso = new THREE.Group();
  private hurtMats: THREE.MeshStandardMaterial[] = [];
  readonly flashlight: THREE.SpotLight;
  readonly muzzle: THREE.Mesh;
  private ring: THREE.Mesh;
  private aimLine: THREE.Mesh;
  private muzzleTime = 0;

  constructor(lib: MaterialLibrary, q: QualityProfile) {
    const mk = (color: number, rough = 0.8) => {
      const m = new THREE.MeshStandardMaterial({ color, roughness: rough });
      this.hurtMats.push(m);
      return m;
    };
    const jacket = mk(0x2a2f36), vest = mk(0x4a5036), pants = mk(0x1f2633), skin = mk(0xb08468, 0.6), boots = mk(0x15120f), gear = mk(0x3a2f24), hood = mk(0x23272c);
    const part = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      parent.add(m);
      return m;
    };
    const B = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
    // legs (pivot at hip)
    for (const [leg, sx] of [[this.legL, -0.12], [this.legR, 0.12]] as const) {
      leg.position.set(sx, 0.92, 0);
      part(new THREE.CapsuleGeometry(0.09, 0.62, 3, 8), pants, 0, -0.42, 0, leg);
      part(B(0.17, 0.14, 0.28), boots, 0, -0.85, 0.04, leg);
      this.body.add(leg);
    }
    // torso
    this.torso.position.set(0, 0.95, 0);
    part(B(0.46, 0.6, 0.28), jacket, 0, 0.3, 0, this.torso);
    part(B(0.5, 0.42, 0.33), vest, 0, 0.36, 0, this.torso);
    part(B(0.36, 0.44, 0.18), gear, 0, 0.36, -0.24, this.torso);
    part(B(0.5, 0.08, 0.34), gear, 0, 0.02, 0, this.torso); // belt
    part(new THREE.SphereGeometry(0.14, 12, 10), skin, 0, 0.78, 0.02, this.torso);
    const hoodMesh = part(new THREE.SphereGeometry(0.165, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), hood, 0, 0.8, -0.01, this.torso);
    hoodMesh.rotation.x = -0.25;
    // arms holding sidearm with both hands (aim pose)
    this.arms.position.set(0, 0.5, 0);
    for (const sx of [-1, 1]) {
      const a = part(new THREE.CapsuleGeometry(0.06, 0.5, 3, 6), jacket, sx * 0.16, 0, 0.3, this.arms);
      a.rotation.x = Math.PI / 2;
      a.rotation.z = sx * 0.0;
      a.rotation.y = -sx * 0.45;
    }
    part(B(0.1, 0.1, 0.1), skin, 0, -0.02, 0.56, this.arms);
    part(B(0.07, 0.11, 0.3), lib.metalDark, 0, 0.04, 0.66, this.arms);
    this.torso.add(this.arms);
    this.body.add(this.torso);
    this.root.add(this.body);

    // muzzle flash (additive cross-planes)
    const flashMat = new THREE.MeshBasicMaterial({ color: 0xffc070, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const fg = new THREE.PlaneGeometry(0.35, 0.7);
    this.muzzle = new THREE.Mesh(fg, flashMat);
    this.muzzle.rotation.x = Math.PI / 2;
    const m2 = new THREE.Mesh(fg, flashMat);
    m2.rotation.y = Math.PI / 2;
    this.muzzle.add(m2);
    this.muzzle.position.set(0, 0.04, 0.98);
    this.muzzle.visible = false;
    this.arms.add(this.muzzle);

    // flashlight – key light of the scene, defines the mood
    this.flashlight = new THREE.SpotLight(0xfff0d8, 90, 30, 0.52, 0.55, 1.6);
    this.flashlight.position.set(0.1, 1.5, 0.3);
    this.flashlight.target.position.set(0, 0, 9);
    this.flashlight.castShadow = q.flashlightShadow;
    this.flashlight.shadow.mapSize.set(512, 512);
    this.flashlight.shadow.bias = -0.0005;
    this.root.add(this.flashlight, this.flashlight.target);

    // readability helpers: ground ring + subtle aim line
    this.ring = new THREE.Mesh(
      new THREE.RingGeometry(0.55, 0.68, 32).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x6fd0ff, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.ring.position.y = 0.05;
    this.root.add(this.ring);
    const aimGeo = new THREE.PlaneGeometry(0.05, 7).rotateX(-Math.PI / 2).translate(0, 0, 4.2);
    this.aimLine = new THREE.Mesh(aimGeo, new THREE.MeshBasicMaterial({ color: 0xff5a3a, transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.aimLine.position.y = 0.06;
    this.root.add(this.aimLine);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.3, 1.3).rotateX(-Math.PI / 2), lib.stain);
    shadow.position.y = 0.04;
    this.root.add(shadow);
  }

  setQuality(q: QualityProfile): void {
    this.flashlight.castShadow = q.flashlightShadow;
  }

  fireFlash(): void {
    this.muzzleTime = 0.05;
    this.muzzle.visible = true;
    this.muzzle.rotation.z = Math.random() * Math.PI;
  }

  update(p: Player, alpha: number, dt: number): void {
    this.root.position.set(lerp(p.px, p.x, alpha), 0, lerp(p.pz, p.z, alpha));
    this.root.rotation.y = p.yaw;
    const speedF = Math.min(1, p.speed / 5);
    // legs swing relative to body facing (good enough for top-down readability)
    const s = Math.sin(p.walkPhase * 2.2) * 0.7 * speedF;
    this.legL.rotation.x = s;
    this.legR.rotation.x = -s;
    this.body.position.y = Math.abs(Math.cos(p.walkPhase * 2.2)) * 0.05 * speedF;
    this.torso.rotation.x = 0.08 * speedF;
    this.arms.rotation.x = -p.recoil * 0.28;
    this.arms.position.z = -p.recoil * 0.05;
    if (this.muzzleTime > 0) {
      this.muzzleTime -= dt;
      if (this.muzzleTime <= 0) this.muzzle.visible = false;
    }
    const hurt = p.hurtFlash > 0 ? p.hurtFlash / 0.25 : 0;
    for (const m of this.hurtMats) m.emissive.setRGB(hurt * 0.8, 0, 0);
    this.aimLine.visible = p.alive;
    this.ring.visible = p.alive;
    // death: fall backwards around the feet
    if (!p.alive) {
      const t = Math.min(1, p.deadTime * 2.2);
      this.body.rotation.x = -(t * t) * Math.PI * 0.48;
      this.flashlight.intensity = 90 * (1 - Math.min(1, p.deadTime * 0.6));
    } else {
      this.body.rotation.x = 0;
      this.flashlight.intensity = 90;
    }
  }
}
