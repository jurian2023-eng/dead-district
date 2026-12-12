import * as THREE from 'three';
import type { Zombie } from '../entities/Zombie';
import { BOSS } from '../entities/EnemyTypes';
import { DEATH_DURATION } from '../entities/EnemyManager';
import { lerp } from '../core/math';
import type { MaterialLibrary } from './materials';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Bakes a group's direct mesh children into one mesh per material (fewer draw calls). */
function mergeChildren(group: THREE.Group): void {
  const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const meshes = group.children.filter((c): c is THREE.Mesh => (c as THREE.Mesh).isMesh);
  for (const m of meshes) {
    m.updateMatrix();
    const g = (m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()).applyMatrix4(m.matrix);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    const mat = m.material as THREE.Material;
    if (!byMat.has(mat)) byMat.set(mat, []);
    byMat.get(mat)!.push(g);
    group.remove(m);
  }
  for (const [mat, geos] of byMat) {
    const merged = new THREE.Mesh(mergeGeometries(geos)!, mat);
    merged.castShadow = true;
    group.add(merged);
  }
}

/** Blood-stained apron texture (procedural, original). */
function apronTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = '#a99f88';
  g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 26; i++) {
    g.fillStyle = `rgba(${90 + Math.random() * 60},${8 + Math.random() * 10},${6 + Math.random() * 8},${0.35 + Math.random() * 0.5})`;
    const r = 2 + Math.random() * 7;
    g.beginPath();
    g.ellipse(Math.random() * 64, 20 + Math.random() * 44, r, r * (1 + Math.random() * 2), 0, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = 'rgba(40,30,20,0.25)';
  for (let y = 0; y < 64; y += 3) g.fillRect(0, y, 64, 1);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * THE BUTCHER – a single, non-instanced boss model (original design: bloated body, stained
 * apron, burlap sack mask with glowing eyes, huge cleaver). Animation is driven by the boss
 * state machine in EnemyManager (slam / charge / roar / recover). Also draws the ground
 * telegraphs (slam radius, charge lane) so dodging is always readable.
 */
export class BossView {
  readonly root = new THREE.Group();
  readonly telegraphs = new THREE.Group();
  private body = new THREE.Group();
  private torso = new THREE.Group();
  private head = new THREE.Group();
  private armL = new THREE.Group();
  private armR = new THREE.Group();
  private legL = new THREE.Group();
  private legR = new THREE.Group();
  private mats: THREE.MeshStandardMaterial[] = [];
  private eyes: THREE.MeshBasicMaterial;
  private slamRing: THREE.Mesh;
  private slamFill: THREE.Mesh;
  private lane: THREE.Group;
  private laneFill: THREE.Mesh;
  private laneMat: THREE.MeshBasicMaterial;
  private laneFillMat: THREE.MeshBasicMaterial;
  private ringMat: THREE.MeshBasicMaterial;
  private fillMat: THREE.MeshBasicMaterial;

  constructor(lib: MaterialLibrary) {
    const mk = (p: THREE.MeshStandardMaterialParameters) => {
      const m = new THREE.MeshStandardMaterial({ roughness: 0.85, ...p });
      this.mats.push(m);
      return m;
    };
    const flesh = mk({ color: 0x8c8a6c }), dark = mk({ color: 0x1e1a16 }), apron = mk({ map: apronTexture(), roughness: 0.95 });
    const sack = mk({ color: 0x7e6a48, roughness: 1 }), blade = mk({ color: 0x9aa0a4, metalness: 0.75, roughness: 0.35 }), wood = mk({ color: 0x3a2618 });
    this.eyes = new THREE.MeshBasicMaterial({ color: 0xff3a1a });
    const B = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
    const part = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = true;
      parent.add(m);
      return m;
    };
    for (const [leg, sx] of [[this.legL, -0.17], [this.legR, 0.17]] as const) {
      leg.position.set(sx, 0.86, 0);
      part(B(0.26, 0.8, 0.3).translate(0, -0.4, 0), dark, 0, 0, 0, leg);
      part(B(0.3, 0.14, 0.38), dark, 0, -0.8, 0.05, leg);
      this.body.add(leg);
    }
    this.torso.position.set(0, 0.86, 0);
    const belly = part(new THREE.SphereGeometry(0.5, 14, 10), flesh, 0, 0.36, 0.02, this.torso);
    belly.scale.set(0.95, 0.95, 0.78);
    part(B(1.0, 0.3, 0.5), flesh, 0, 0.78, 0, this.torso); // shoulders
    part(B(0.72, 0.82, 0.05), apron, 0, 0.3, 0.4, this.torso); // apron
    part(B(0.76, 0.08, 0.5), dark, 0, 0.0, 0.05, this.torso); // belt
    // sack mask head with glowing eyes and stitched mouth
    this.head.position.set(0, 0.98, 0.04);
    part(new THREE.IcosahedronGeometry(0.24, 1).scale(1, 1.15, 1), sack, 0, 0.1, 0, this.head);
    part(B(0.07, 0.05, 0.04), this.eyes, -0.09, 0.15, 0.22, this.head);
    part(B(0.07, 0.05, 0.04), this.eyes, 0.09, 0.15, 0.22, this.head);
    part(B(0.2, 0.025, 0.04), dark, 0, 0.0, 0.23, this.head);
    part(B(0.32, 0.06, 0.3), wood, 0, -0.12, 0, this.head); // rope tie
    this.torso.add(this.head);
    // arms (pivot at shoulder, hanging down); right hand carries the cleaver
    for (const [arm, sx] of [[this.armL, -0.58], [this.armR, 0.58]] as const) {
      arm.position.set(sx, 0.78, 0);
      part(B(0.22, 0.78, 0.24).translate(0, -0.36, 0), flesh, 0, 0, 0, arm);
      part(B(0.2, 0.18, 0.2), flesh, 0, -0.8, 0, arm);
      this.torso.add(arm);
    }
    part(B(0.06, 0.06, 0.3), wood, 0, -0.84, 0.12, this.armR);
    part(B(0.05, 0.42, 0.7), blade, 0, -0.98, 0.55, this.armR);
    this.body.add(this.torso);
    this.root.add(this.body);
    for (const g of [this.legL, this.legR, this.torso, this.head, this.armL, this.armR]) mergeChildren(g);
    const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 2.6).rotateX(-Math.PI / 2), lib.stain);
    shadow.position.y = 0.035;
    this.root.add(shadow);
    this.root.visible = false;

    // --- telegraphs (world space, flat on the ground) ---
    const add = (color: number, opacity: number) =>
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    this.ringMat = add(0xff2a10, 0.9);
    this.fillMat = add(0xff3010, 0.3);
    this.slamRing = new THREE.Mesh(new THREE.RingGeometry(0.93, 1, 56).rotateX(-Math.PI / 2), this.ringMat);
    this.slamFill = new THREE.Mesh(new THREE.CircleGeometry(1, 48).rotateX(-Math.PI / 2), this.fillMat);
    this.slamRing.position.y = 0.07;
    this.slamFill.position.y = 0.065;
    this.laneMat = add(0xff2a10, 0.28);
    this.laneFillMat = add(0xff4a18, 0.45);
    this.lane = new THREE.Group();
    const laneGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2).translate(0, 0, 0.5);
    const laneBase = new THREE.Mesh(laneGeo, this.laneMat);
    laneBase.scale.set(BOSS.chargeWidth, 1, BOSS.chargeLength + BOSS.chargeWidth / 2);
    this.laneFill = new THREE.Mesh(laneGeo, this.laneFillMat);
    this.lane.add(laneBase, this.laneFill);
    this.lane.position.y = 0.06;
    for (const m of [this.slamRing, this.slamFill, this.lane]) {
      m.visible = false;
      m.renderOrder = 2;
      this.telegraphs.add(m);
    }
  }

  /** Renders the boss (or hides everything if there is none). */
  update(zb: Zombie | null, alpha: number, time: number): void {
    const show = !!zb && zb.active;
    this.root.visible = show;
    if (!show) {
      this.slamRing.visible = this.slamFill.visible = this.lane.visible = false;
      return;
    }
    const x = lerp(zb.px, zb.x, alpha), z = lerp(zb.pz, zb.z, alpha);
    const s = zb.scale * 0.7; // ≈1.5× a walker – big, but the whole body stays on screen
    this.root.position.set(x, 0, z);
    this.root.rotation.y = zb.yaw;
    this.root.scale.setScalar(s);

    const ph = zb.animPhase;
    let lean = 0.12, armL = Math.sin(ph) * 0.3, armR = -Math.sin(ph) * 0.3, armOut = 0, leg = Math.sin(ph) * 0.5, headX = 0.1, fall = 0, sink = 0, crouch = 0;
    const st = zb.specialTime;
    let glow = 0;
    switch (zb.special) {
      case 'slam': {
        const k = Math.min(1, st / BOSS.slamWindup);
        if (st < BOSS.slamWindup) {
          armL = armR = 0.2 - k * 3.0;
          lean = 0.12 - k * 0.35;
          glow = k;
        } else {
          const d = Math.min(1, (st - BOSS.slamWindup) / 0.08);
          armL = armR = -2.8 + d * 2.3;
          lean = -0.23 + d * 0.8;
          crouch = d * 0.12;
        }
        leg = 0;
        break;
      }
      case 'charge':
        lean = 0.5;
        crouch = 0.14;
        armL = armR = 0.7;
        leg = 0.35 + Math.sin(time * 40) * 0.04; // pawing / trembling
        glow = Math.min(1, st / BOSS.chargeWindup);
        break;
      case 'charging':
        lean = 0.72;
        armL = armR = 0.9;
        leg = Math.sin(ph * 1.4) * 0.9;
        glow = 1;
        break;
      case 'recover':
        lean = 0.42;
        armL = armR = 0.15;
        headX = 0.45;
        leg = 0;
        break;
      case 'roar':
        lean = -0.22;
        headX = -0.6;
        armOut = Math.min(1, st / 0.4) * 1.1;
        armL = armR = -0.4;
        leg = 0;
        glow = 0.6 + 0.4 * Math.sin(time * 25);
        break;
      default:
        if (zb.state === 'attack') {
          const w = zb.type.windup;
          armR = zb.stateTime < w ? -0.3 - (zb.stateTime / w) * 2.2 : -2.5 + Math.min(1, (zb.stateTime - w) / 0.1) * 2.6;
          lean = zb.stateTime < w ? 0.05 : 0.45;
        }
    }
    if (zb.state === 'dying') {
      const t = Math.min(1, zb.deathTime / 0.9);
      fall = t * t * 1.5;
      sink = Math.max(0, zb.deathTime - (DEATH_DURATION - 0.9)) * 0.5;
      armL = armR = -0.6;
      leg = 0;
    }
    this.body.rotation.x = fall;
    this.root.position.y = -sink;
    this.body.position.y = -crouch;
    this.torso.rotation.x = lean;
    this.head.rotation.x = headX;
    this.armL.rotation.set(armL, 0, -armOut);
    this.armR.rotation.set(armR, 0, armOut);
    this.legL.rotation.x = leg;
    this.legR.rotation.x = -leg;

    // hit flash + telegraph glow
    const flash = zb.flash > 0 ? zb.flash / 0.12 : 0;
    for (const m of this.mats) m.emissive.setRGB(flash * 0.55 + glow * 0.04, flash * 0.3, flash * 0.28);
    this.eyes.color.setRGB(1, 0.2 + glow * 0.5, 0.1);

    // ground telegraphs
    const slam = zb.special === 'slam' && st < BOSS.slamWindup;
    this.slamRing.visible = this.slamFill.visible = slam;
    if (slam) {
      const k = st / BOSS.slamWindup;
      this.slamRing.position.set(x, 0.07, z);
      this.slamFill.position.set(x, 0.065, z);
      this.slamRing.scale.setScalar(BOSS.slamRadius);
      this.slamFill.scale.setScalar(BOSS.slamRadius * k);
      this.ringMat.opacity = 0.55 + 0.4 * Math.abs(Math.sin(time * 14));
    }
    const lane = zb.special === 'charge' || zb.special === 'charging';
    this.lane.visible = lane;
    if (lane) {
      if (zb.special === 'charge') this.lane.position.set(x, 0.06, z); // the lane stays put once he runs
      this.lane.rotation.y = Math.atan2(zb.chargeX, zb.chargeZ);
      const k = zb.special === 'charge' ? Math.min(1, st / BOSS.chargeWindup) : 1;
      this.laneFill.scale.set(BOSS.chargeWidth, 1, (BOSS.chargeLength + BOSS.chargeWidth / 2) * k);
      this.laneMat.opacity = 0.2 + 0.15 * Math.abs(Math.sin(time * 12));
      this.laneFillMat.opacity = zb.special === 'charging' ? Math.max(0, 0.45 - st * 0.4) : 0.45;
    }
  }
}
