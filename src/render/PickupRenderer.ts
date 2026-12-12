import * as THREE from 'three';
import type { Pickup, ItemKind } from '../loot/Pickups';
import { LOOT } from '../loot/Pickups';

/** Accent colour per item (ground ring, beam, icon border). */
export const ITEM_COLOR: Record<ItemKind, string> = {
  heal_s: '#5ee07a',
  heal_l: '#ff5a4e',
  ammo: '#f2b640',
  dmg: '#ff7a2a',
  speed: '#4ad4ff',
  w_breacher: '#c58bff',
  w_viper: '#c58bff',
  w_sentinel: '#c58bff',
};

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  if (typeof g.roundRect === 'function') g.roundRect(x, y, w, h, r);
  else g.rect(x, y, w, h); // very old WebKit
}

/** Draws an item icon (original, procedural) into a 2D context of size S×S. */
export function drawItemIcon(g: CanvasRenderingContext2D, kind: ItemKind, S: number): void {
  const col = ITEM_COLOR[kind];
  const u = S / 64;
  g.clearRect(0, 0, S, S);
  // badge
  g.fillStyle = 'rgba(10,12,16,0.88)';
  g.strokeStyle = col;
  g.lineWidth = 4 * u;
  roundRect(g, 5 * u, 5 * u, 54 * u, 54 * u, 12 * u);
  g.fill();
  g.stroke();
  g.fillStyle = col;
  g.strokeStyle = col;
  const rect = (x: number, y: number, w: number, h: number) => g.fillRect(x * u, y * u, w * u, h * u);
  switch (kind) {
    case 'heal_s':
      rect(27, 18, 10, 28);
      rect(18, 27, 28, 10);
      break;
    case 'heal_l':
      g.fillStyle = '#f2ece4';
      roundRect(g, 13 * u, 18 * u, 38 * u, 30 * u, 4 * u);
      g.fill();
      rect(26, 13, 12, 6);
      g.fillStyle = col;
      rect(28, 22, 8, 22);
      rect(21, 29, 22, 8);
      break;
    case 'ammo':
      for (const x of [16, 28, 40]) {
        rect(x, 26, 9, 22);
        g.beginPath();
        g.ellipse((x + 4.5) * u, 26 * u, 4.5 * u, 8 * u, 0, Math.PI, 0);
        g.fill();
        g.fillStyle = '#8a5a1a';
        rect(x, 44, 9, 4);
        g.fillStyle = col;
      }
      break;
    case 'dmg': // fist-like burst: jagged star
      g.beginPath();
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2, r = (i % 2 ? 9 : 20) * u;
        g.lineTo(32 * u + Math.cos(a) * r, 32 * u + Math.sin(a) * r);
      }
      g.closePath();
      g.fill();
      g.fillStyle = '#1a0c06';
      g.font = `bold ${13 * u}px sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('×', 32 * u, 33 * u);
      break;
    case 'speed':
      g.lineWidth = 6 * u;
      g.lineJoin = 'round';
      for (const x of [17, 31]) {
        g.beginPath();
        g.moveTo(x * u, 18 * u);
        g.lineTo((x + 13) * u, 32 * u);
        g.lineTo(x * u, 46 * u);
        g.stroke();
      }
      break;
    default: {
      // weapon silhouettes
      g.fillStyle = '#e8e2f2';
      if (kind === 'w_breacher') {
        rect(9, 27, 44, 6); // barrel
        rect(11, 34, 30, 4); // pump tube
        rect(22, 33, 10, 6); // pump
        rect(41, 27, 14, 9);
        rect(49, 33, 8, 12); // stock
      } else if (kind === 'w_viper') {
        rect(14, 25, 32, 10);
        rect(8, 28, 8, 4); // suppressor stub
        rect(30, 35, 6, 16); // magazine
        rect(40, 35, 6, 9); // grip
        rect(44, 27, 10, 4);
      } else {
        rect(6, 29, 50, 5); // long barrel + body
        rect(22, 25, 22, 10);
        rect(26, 19, 14, 5); // scope
        rect(30, 35, 5, 11); // mag
        rect(44, 30, 13, 9); // stock
      }
    }
  }
}

function iconTexture(kind: ItemKind): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  drawItemIcon(c.getContext('2d')!, kind, 128);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const MAX_ITEMS = LOOT.maxItems;

/**
 * Pickup rendering: XP orbs are one InstancedMesh (+ additive halo instances); items are a small
 * fixed pool of camera-facing icon cards with a coloured ground ring and light beam. Constant draw
 * calls, no per-frame allocation. Items blink during their last seconds.
 */
export class PickupRenderer {
  readonly group = new THREE.Group();
  private orbs: THREE.InstancedMesh;
  private halos: THREE.InstancedMesh;
  private items: { root: THREE.Group; card: THREE.Mesh; ring: THREE.Mesh; beam: THREE.Mesh; ringMat: THREE.MeshBasicMaterial; beamMat: THREE.MeshBasicMaterial }[] = [];
  private cardMats = new Map<ItemKind, THREE.MeshBasicMaterial>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private q2 = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();

  constructor(capacity: number, haloTex: THREE.Texture) {
    this.orbs = new THREE.InstancedMesh(new THREE.OctahedronGeometry(0.15, 0), new THREE.MeshBasicMaterial({ color: 0x7dffc0 }), capacity);
    this.halos = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.9, 0.9),
      new THREE.MeshBasicMaterial({ map: haloTex, color: 0x3cff9a, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }),
      capacity,
    );
    for (const m of [this.orbs, this.halos]) {
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.frustumCulled = false;
      this.group.add(m);
    }
    const kinds: ItemKind[] = ['heal_s', 'heal_l', 'ammo', 'dmg', 'speed', 'w_breacher', 'w_viper', 'w_sentinel'];
    for (const k of kinds) this.cardMats.set(k, new THREE.MeshBasicMaterial({ map: iconTexture(k), transparent: true, depthWrite: false, alphaTest: 0.05 }));
    const cardGeo = new THREE.PlaneGeometry(0.95, 0.95);
    const ringGeo = new THREE.RingGeometry(0.42, 0.55, 28).rotateX(-Math.PI / 2);
    const beamGeo = new THREE.CylinderGeometry(0.08, 0.2, 3.2, 8, 1, true).translate(0, 1.6, 0);
    for (let i = 0; i < MAX_ITEMS; i++) {
      const root = new THREE.Group();
      const card = new THREE.Mesh(cardGeo, this.cardMats.get('heal_s'));
      card.renderOrder = 3;
      const ringMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false });
      const ring = new THREE.Mesh(ringGeo, ringMat);
      ring.position.y = 0.06;
      const beamMat = new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const beam = new THREE.Mesh(beamGeo, beamMat);
      root.add(card, ring, beam);
      root.visible = false;
      this.items.push({ root, card, ring, beam, ringMat, beamMat });
      this.group.add(root);
    }
  }

  update(list: readonly Pickup[], time: number, camera: THREE.Camera): void {
    let n = 0, k = 0;
    // halos and cards face the camera (fixed isometric camera → shared orientation)
    this.q.copy(camera.quaternion);
    for (const p of list) {
      if (p.kind === 'xp') {
        if (n >= this.orbs.instanceMatrix.count) continue;
        const sc = 1 + Math.min(1.4, Math.log2(1 + p.value) * 0.3);
        const y = 0.45 + Math.sin(time * 4 + p.id) * 0.08;
        this.e.set(time * 2 + p.id, time * 3, 0);
        this.v.set(p.x, y, p.z);
        this.s.setScalar(sc);
        this.m.compose(this.v, this.q2.setFromEuler(this.e), this.s);
        this.orbs.setMatrixAt(n, this.m);
        this.m.compose(this.v, this.q, this.s);
        this.halos.setMatrixAt(n, this.m);
        n++;
      } else if (k < this.items.length) {
        const it = this.items[k++];
        const left = p.life - p.age;
        const blink = left < LOOT.blinkSec && Math.sin(time * (left < 2 ? 22 : 12)) < 0;
        it.root.visible = !blink;
        it.root.position.set(p.x, 0, p.z);
        it.card.material = this.cardMats.get(p.kind as ItemKind)!;
        it.card.position.y = 0.95 + Math.sin(time * 3 + p.id) * 0.1;
        it.card.quaternion.copy(this.q);
        const col = ITEM_COLOR[p.kind as ItemKind];
        it.ringMat.color.set(col);
        it.beamMat.color.set(col);
        it.ring.scale.setScalar(1 + 0.15 * Math.sin(time * 5 + p.id));
        // spawn pop-in
        it.root.scale.setScalar(Math.min(1, p.age * 5));
      }
    }
    for (let i = k; i < this.items.length; i++) this.items[i].root.visible = false;
    this.orbs.count = this.halos.count = n;
    this.orbs.instanceMatrix.needsUpdate = this.halos.instanceMatrix.needsUpdate = true;
  }
}
