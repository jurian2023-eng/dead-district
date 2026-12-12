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
const KINDS: ItemKind[] = ['heal_s', 'heal_l', 'ammo', 'dmg', 'speed', 'w_breacher', 'w_viper', 'w_sentinel'];

/**
 * Pickup rendering, fully instanced: XP orbs (+ additive halos), item ground rings and light beams
 * are one InstancedMesh each; icon cards are one InstancedMesh per item kind (hidden when unused).
 * Constant, small number of draw calls, no per-frame allocation. Items blink in their last seconds.
 */
export class PickupRenderer {
  readonly group = new THREE.Group();
  private orbs: THREE.InstancedMesh;
  private halos: THREE.InstancedMesh;
  private rings: THREE.InstancedMesh;
  private beams: THREE.InstancedMesh;
  private cards = new Map<ItemKind, THREE.InstancedMesh>();
  private cardCount = new Map<ItemKind, number>();
  private colors = new Map<ItemKind, THREE.Color>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private q2 = new THREE.Quaternion();
  private e = new THREE.Euler();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3();
  private ident = new THREE.Quaternion();

  constructor(capacity: number, haloTex: THREE.Texture) {
    const add = (color: number, opacity: number, extra: THREE.MeshBasicMaterialParameters = {}) =>
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity, blending: THREE.AdditiveBlending, depthWrite: false, ...extra });
    const inst = (geo: THREE.BufferGeometry, mat: THREE.Material, n: number) => {
      const m = new THREE.InstancedMesh(geo, mat, n);
      m.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      m.count = 0;
      m.frustumCulled = false;
      this.group.add(m);
      return m;
    };
    this.orbs = inst(new THREE.OctahedronGeometry(0.15, 0), new THREE.MeshBasicMaterial({ color: 0x7dffc0 }), capacity);
    this.halos = inst(new THREE.PlaneGeometry(0.9, 0.9), add(0x3cff9a, 0.55, { map: haloTex }), capacity);
    this.rings = inst(new THREE.RingGeometry(0.42, 0.55, 28).rotateX(-Math.PI / 2), add(0xffffff, 0.8), MAX_ITEMS);
    this.beams = inst(new THREE.CylinderGeometry(0.08, 0.2, 3.2, 8, 1, true).translate(0, 1.6, 0), add(0xffffff, 0.14, { side: THREE.DoubleSide }), MAX_ITEMS);
    for (const m of [this.rings, this.beams]) for (let i = 0; i < MAX_ITEMS; i++) m.setColorAt(i, new THREE.Color(1, 1, 1));
    const cardGeo = new THREE.PlaneGeometry(0.95, 0.95);
    for (const k of KINDS) {
      const c = inst(cardGeo, new THREE.MeshBasicMaterial({ map: iconTexture(k), transparent: true, depthWrite: false, alphaTest: 0.05 }), MAX_ITEMS);
      c.renderOrder = 3;
      c.visible = false;
      this.cards.set(k, c);
      this.colors.set(k, new THREE.Color(ITEM_COLOR[k]));
    }
  }

  update(list: readonly Pickup[], time: number, camera: THREE.Camera): void {
    let n = 0, k = 0;
    // halos and cards face the camera (fixed isometric camera → shared orientation)
    this.q.copy(camera.quaternion);
    for (const kind of KINDS) this.cardCount.set(kind, 0);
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
      } else if (k < MAX_ITEMS) {
        const kind = p.kind as ItemKind;
        const left = p.life - p.age;
        if (left < LOOT.blinkSec && Math.sin(time * (left < 2 ? 22 : 12)) < 0) continue; // blinking
        const pop = Math.min(1, p.age * 5); // spawn pop-in
        // ground ring
        this.s.setScalar(pop * (1 + 0.15 * Math.sin(time * 5 + p.id)));
        this.v.set(p.x, 0.06, p.z);
        this.m.compose(this.v, this.ident, this.s);
        this.rings.setMatrixAt(k, this.m);
        this.rings.setColorAt(k, this.colors.get(kind)!);
        // beam
        this.v.set(p.x, 0, p.z);
        this.s.setScalar(pop);
        this.m.compose(this.v, this.ident, this.s);
        this.beams.setMatrixAt(k, this.m);
        this.beams.setColorAt(k, this.colors.get(kind)!);
        // icon card (camera-facing)
        const ci = this.cardCount.get(kind)!;
        this.v.set(p.x, 0.95 + Math.sin(time * 3 + p.id) * 0.1, p.z);
        this.s.setScalar(pop);
        this.m.compose(this.v, this.q, this.s);
        this.cards.get(kind)!.setMatrixAt(ci, this.m);
        this.cardCount.set(kind, ci + 1);
        k++;
      }
    }
    this.orbs.count = this.halos.count = n;
    this.orbs.instanceMatrix.needsUpdate = this.halos.instanceMatrix.needsUpdate = true;
    this.rings.count = this.beams.count = k;
    for (const m of [this.rings, this.beams]) {
      m.visible = k > 0;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
    }
    for (const kind of KINDS) {
      const c = this.cards.get(kind)!, cnt = this.cardCount.get(kind)!;
      c.count = cnt;
      c.visible = cnt > 0;
      if (cnt) c.instanceMatrix.needsUpdate = true;
    }
    this.orbs.visible = this.halos.visible = n > 0;
  }
}
