import * as THREE from 'three';
import { Rng } from '../core/math';
import type { MaterialLibrary } from '../render/materials';
import { batchStatic } from '../render/StaticBatcher';
import { MAX_OCCLUDERS, type OccluderBox } from '../render/Occlusion';
import { CAR_SIZE, type BuildingDef, type CarDef, type LampDef, type PropDef, type WorldLayout } from './WorldLayout';

/**
 * Builds the visual 3D district from layout data. All static pieces are generated from
 * primitives / extrusions + procedural textures, then merged by StaticBatcher.
 * Animated parts (flickering lamps, police light bars) keep dedicated materials.
 */
export class CityBuilder {
  private g = new THREE.Group();
  private rng = new Rng(4242);
  // shared geometries (cloned into batches)
  private unitBox = new THREE.BoxGeometry(1, 1, 1);
  private unitPlane = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  /** Bounding boxes of all buildings (playable + backdrop) for the visual occlusion fade. */
  readonly occluders: OccluderBox[] = [];

  constructor(private readonly m: MaterialLibrary, private readonly layout: WorldLayout) {}

  build(): THREE.Group {
    this.ground();
    this.markings();
    for (const b of this.layout.buildings) this.building(b, false);
    this.backdrop();
    for (const c of this.layout.cars) this.car(c);
    for (const l of this.layout.lamps) this.lamp(l);
    for (const p of this.layout.props) this.prop(p);
    this.scatter();
    const root = new THREE.Group();
    root.name = 'city';
    // Single chunk: for this map size fewer draw calls beat per-chunk frustum culling (measured).
    root.add(batchStatic(this.g, Infinity));
    return root;
  }

  // ---------- helpers ----------
  private box(w: number, h: number, d: number, mat: THREE.Material, x: number, y: number, z: number, ry = 0, parent: THREE.Object3D = this.g, cast = true): THREE.Mesh {
    const m = new THREE.Mesh(this.unitBox, mat);
    m.scale.set(w, h, d);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    m.castShadow = cast;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  private flat(w: number, d: number, mat: THREE.Material, x: number, y: number, z: number, ry = 0, parent: THREE.Object3D = this.g): THREE.Mesh {
    const m = new THREE.Mesh(this.unitPlane, mat);
    m.scale.set(w, 1, d);
    m.position.set(x, y, z);
    m.rotation.y = ry;
    m.receiveShadow = true;
    parent.add(m);
    return m;
  }

  /** Plane with UVs scaled to world size so textures keep their physical scale. */
  private wall(len: number, h: number, tileW: number, tileH: number, mat: THREE.Material): THREE.Mesh {
    const geo = new THREE.PlaneGeometry(len, h);
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (len / tileW), uv.getY(i) * (h / tileH));
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  private group(x: number, z: number, ry: number): THREE.Group {
    const grp = new THREE.Group();
    grp.position.set(x, 0, z);
    grp.rotation.y = ry;
    this.g.add(grp);
    return grp;
  }

  // ---------- ground ----------
  private ground(): void {
    const S = 260;
    const geo = new THREE.PlaneGeometry(S, S).rotateX(-Math.PI / 2);
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * (S / 9), uv.getY(i) * (S / 9));
    const gm = new THREE.Mesh(geo, this.m.asphalt);
    gm.receiveShadow = true;
    this.g.add(gm);
    // sidewalks (raised slabs with curbs) along both roads
    const { roadHalf: r, walkHalf: w } = this.layout;
    const sw = w - r, L = 110;
    const slab = (x: number, z: number, lx: number, lz: number) => {
      const geo2 = new THREE.BoxGeometry(lx, 0.16, lz);
      const uv2 = geo2.attributes.uv as THREE.BufferAttribute;
      for (let i = 0; i < uv2.count; i++) uv2.setXY(i, uv2.getX(i) * Math.max(lx, 0.5) / 2.5, uv2.getY(i) * Math.max(lz, 0.5) / 2.5);
      const mm = new THREE.Mesh(geo2, this.m.sidewalk);
      mm.position.set(x, 0.08, z);
      mm.receiveShadow = true;
      this.g.add(mm);
    };
    for (const s of [-1, 1]) {
      slab(s * (r + L / 2), -(r + sw / 2), L, sw);
      slab(s * (r + L / 2), r + sw / 2, L, sw);
      slab(-(r + sw / 2), s * (w + (L - sw) / 2), sw, L - sw);
      slab(r + sw / 2, s * (w + (L - sw) / 2), sw, L - sw);
    }
    // inner block ground: darker concrete lots behind sidewalks
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) this.flat(52, 52, this.m.get('lot', { color: 0x2f302f, roughness: 0.95 }), sx * (w + 26), 0.012, sz * (w + 26));
    // puddles and stains
    for (let i = 0; i < 16; i++) {
      const onX = this.rng.chance(0.5);
      const a = this.rng.range(-55, 55), b = this.rng.range(-r + 1, r - 1);
      const p = this.flat(this.rng.range(1.2, 3.2), this.rng.range(0.8, 2), this.m.puddle, onX ? a : b, 0.015, onX ? b : a, this.rng.range(0, 3));
      p.castShadow = false;
    }
    for (let i = 0; i < 14; i++) {
      const s = this.rng.range(1.5, 4);
      this.flat(s, s, this.m.stain, this.rng.range(-50, 50), 0.02, this.rng.range(-5, 5) + (this.rng.chance(0.5) ? 0 : this.rng.range(-40, 40)), 0);
    }
    // manholes
    for (const [x, z] of [[-3, -22], [3, 30], [22, 2], [-30, -2], [0, 0]] as const) {
      const c = new THREE.Mesh(new THREE.CircleGeometry(0.5, 14).rotateX(-Math.PI / 2), this.m.metalDark);
      c.position.set(x + 0.01, 0.018, z);
      c.receiveShadow = true;
      this.g.add(c);
    }
  }

  private markings(): void {
    const { roadHalf: r } = this.layout;
    const Y = 0.02;
    const W = this.m.lineWhite, Yl = this.m.lineYellow;
    for (const s of [-1, 1]) {
      // double yellow center lines (both roads, skipping the intersection)
      for (const off of [-0.12, 0.12]) {
        this.flat(100, 0.1, Yl, s * (r + 4 + 50), Y, off);
        this.flat(0.1, 100, Yl, off, Y, s * (r + 4 + 50));
      }
      // dashed lane separators
      for (let d = r + 6; d < 110; d += 6) {
        for (const lane of [-3, 3]) {
          this.flat(2.6, 0.12, W, s * d, Y, lane);
          this.flat(0.12, 2.6, W, lane, Y, s * d);
        }
      }
      // stop lines + crosswalks
      this.flat(0.4, r, W, s * (r + 3.4), Y, s * -r / 2);
      this.flat(r, 0.4, W, s * r / 2, Y, s * (r + 3.4));
      for (let k = -r + 0.8; k < r; k += 1.2) {
        this.flat(2.6, 0.55, W, s * (r + 1.6), Y, k);
        this.flat(0.55, 2.6, W, k, Y, s * (r + 1.6));
      }
    }
    // parking bays in the SW lot
    for (let x = -42; x <= -12; x += 3.2) {
      this.flat(0.12, 5, W, x, Y, 16.5);
      this.flat(0.12, 5, W, x, Y, 29.5);
    }
  }

  // ---------- buildings ----------
  private building(b: BuildingDef, backdrop: boolean): void {
    const rng = new Rng(b.seed);
    const facades = this.m.facades[b.style];
    const fac = facades[rng.int(0, facades.length - 1)];
    const hw = b.w / 2, hd = b.d / 2;
    const grp = this.group(b.x, b.z, 0);
    const id = this.occluders.length + 1;
    if (id < MAX_OCCLUDERS) {
      grp.userData.occluderId = id;
      // +5 m covers parapet, roof units and water tanks
      this.occluders.push({ id, minX: b.x - hw, maxX: b.x + hw, minZ: b.z - hd, maxZ: b.z + hd, h: b.h + 5 });
    }
    const sides = [
      { yaw: 0, len: b.w, px: 0, pz: hd },
      { yaw: Math.PI, len: b.w, px: 0, pz: -hd },
      { yaw: Math.PI / 2, len: b.d, px: hw, pz: 0 },
      { yaw: -Math.PI / 2, len: b.d, px: -hw, pz: 0 },
    ];
    const front = sides.reduce((best, s) => (Math.abs(Math.cos(s.yaw - b.frontYaw) - 1) < Math.abs(Math.cos(best.yaw - b.frontYaw) - 1) ? s : best), sides[0]);
    for (const s of sides) {
      const w = this.wall(s.len, b.h, 16, 12.8, fac);
      w.position.set(s.px, b.h / 2, s.pz);
      w.rotation.y = s.yaw;
      grp.add(w);
      const nx = Math.sin(s.yaw), nz = Math.cos(s.yaw);
      // base band
      this.box(s.len + 0.3, 0.9, 0.18, this.m.trimDark, s.px + nx * 0.06, 0.45, s.pz + nz * 0.06, s.yaw, grp);
      if (backdrop) continue;
      if (s === front) {
        if (b.style === 'store') {
          const sf = this.wall(s.len - 1, 3.6, 8, 3.6, this.m.storefronts[rng.int(0, 2)]);
          sf.position.set(s.px + nx * 0.05, 1.8 + 0.05, s.pz + nz * 0.05);
          sf.rotation.y = s.yaw;
          grp.add(sf);
          // awning
          const aw = this.box(s.len - 1.4, 0.12, 1.6, this.m.paint(rng.pick([0x3b1f1f, 0x1f2f3b, 0x24331f])), s.px + nx * 0.85, 3.9, s.pz + nz * 0.85, s.yaw, grp);
          aw.rotateX(-0.25);
        } else {
          // entrance door + canopy
          const dx = rng.range(-s.len / 4, s.len / 4);
          const tx = Math.cos(s.yaw), tz = -Math.sin(s.yaw);
          this.box(1.8, 2.6, 0.12, this.m.trimDark, s.px + nx * 0.08 + tx * dx, 1.3, s.pz + nz * 0.08 + tz * dx, s.yaw, grp);
          this.box(2.4, 0.15, 1.1, this.m.trim, s.px + nx * 0.55 + tx * dx, 3.0, s.pz + nz * 0.55 + tz * dx, s.yaw, grp);
        }
      }
    }
    // roof + parapet
    const roof = this.wall(b.w, b.d, 4, 4, this.m.roof);
    roof.rotation.x = -Math.PI / 2;
    roof.position.set(0, b.h, 0);
    roof.castShadow = false;
    grp.add(roof);
    const ph = 0.7, pt = 0.25;
    this.box(b.w, ph, pt, this.m.trim, 0, b.h + ph / 2, hd - pt / 2, 0, grp);
    this.box(b.w, ph, pt, this.m.trim, 0, b.h + ph / 2, -hd + pt / 2, 0, grp);
    this.box(pt, ph, b.d, this.m.trim, hw - pt / 2, b.h + ph / 2, 0, 0, grp);
    this.box(pt, ph, b.d, this.m.trim, -hw + pt / 2, b.h + ph / 2, 0, 0, grp);
    if (backdrop) return;
    // rooftop clutter
    const units = rng.int(1, 3);
    for (let i = 0; i < units; i++) {
      const ux = rng.range(-hw + 2, hw - 2), uz = rng.range(-hd + 2, hd - 2);
      this.box(rng.range(1.4, 2.4), rng.range(0.8, 1.3), rng.range(1, 1.8), this.m.metal, ux, b.h + 0.5, uz, rng.range(0, 1) > 0.5 ? 0 : Math.PI / 2, grp);
    }
    if (b.h > 14 && rng.chance(0.6)) {
      const tx = rng.range(-hw + 2.5, hw - 2.5), tz = rng.range(-hd + 2.5, hd - 2.5);
      const tank = new THREE.Mesh(new THREE.CylinderGeometry(1.3, 1.3, 2.4, 12), this.m.get('wood', { color: 0x4a3524, roughness: 1 }));
      tank.position.set(tx, b.h + 2.6, tz);
      tank.castShadow = true;
      grp.add(tank);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(1.4, 0.8, 12), this.m.trimDark);
      cone.position.set(tx, b.h + 4.2, tz);
      grp.add(cone);
      for (const [lx, lz] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]]) this.box(0.15, 1.4, 0.15, this.m.trimDark, tx + lx, b.h + 0.7, tz + lz, 0, grp);
    }
    // fire escape on brick buildings (side wall)
    if (b.style === 'brick' && b.h > 8) {
      const s = sides[2];
      for (let y = 3.6; y < b.h - 1; y += 3.2) {
        this.box(0.9, 0.08, 3.2, this.m.trimDark, s.px + 0.5, y, 0, 0, grp);
        this.box(0.05, 0.9, 3.2, this.m.trimDark, s.px + 0.95, y + 0.45, 0, 0, grp);
      }
    }
  }

  /** Non-playable buildings beyond the map bounds so the city continues into the fog. */
  private backdrop(): void {
    const r = new Rng(99);
    const styles = ['brick', 'concrete', 'office', 'store'] as const;
    const add = (x0: number, x1: number, z0: number, z1: number) =>
      this.building({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, h: r.range(10, 30), style: r.pick(styles), seed: r.int(1, 1e6), frontYaw: 0 }, true);
    for (const s of [-1, 1]) {
      for (let p = 64; p < 120; p += 18) {
        const a = s * p, b = s * (p + 16);
        add(Math.min(a, b), Math.max(a, b), 11, 30); // along X road, south
        add(Math.min(a, b), Math.max(a, b), -30, -11); // north
        add(11, 30, Math.min(a, b), Math.max(a, b));
        add(-30, -11, Math.min(a, b), Math.max(a, b));
      }
      for (let p = 32; p < 64; p += 16) {
        add(s * 64 - (s > 0 ? 0 : 18), s * 64 + (s > 0 ? 18 : 0), p, p + 14);
        add(s * 64 - (s > 0 ? 0 : 18), s * 64 + (s > 0 ? 18 : 0), -p - 14, -p);
        add(p, p + 14, s * 64 - (s > 0 ? 0 : 18), s * 64 + (s > 0 ? 18 : 0));
        add(-p - 14, -p, s * 64 - (s > 0 ? 0 : 18), s * 64 + (s > 0 ? 18 : 0));
      }
    }
  }

  // ---------- vehicles ----------
  private carBody(L: number, W: number, prof: number[][], mat: THREE.Material): THREE.Mesh {
    const shape = new THREE.Shape();
    shape.moveTo(prof[0][0] * L, prof[0][1]);
    for (let i = 1; i < prof.length; i++) shape.lineTo(prof[i][0] * L, prof[i][1]);
    const bevel = 0.06;
    const geo = new THREE.ExtrudeGeometry(shape, { depth: W - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 2 });
    geo.translate(0, 0, -(W - bevel * 2) / 2);
    geo.rotateY(-Math.PI / 2);
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    return m;
  }

  private car(c: CarDef): void {
    const rng = new Rng(c.seed * 31);
    const { w: W, d: L } = CAR_SIZE[c.kind];
    const burnt = c.kind === 'burnt';
    const suv = c.kind === 'suv';
    const grp = this.group(c.x, c.z, c.yaw);
    grp.rotation.z = rng.range(-0.025, 0.025);
    const lift = burnt ? 0.12 : 0.26;
    // side profile (fractions of length along z, absolute heights)
    const prof = suv
      ? [[-0.5, 0], [-0.5, 1.45], [-0.42, 1.62], [0.2, 1.62], [0.3, 1.0], [0.5, 0.88], [0.5, 0]]
      : [[-0.5, 0], [-0.5, 0.55], [-0.4, 0.62], [-0.22, 0.66], [-0.1, 1.08], [0.12, 1.1], [0.24, 0.68], [0.5, 0.56], [0.5, 0]];
    const paint = burnt ? this.m.burnt : c.kind === 'police' ? this.m.paint(0x111418) : this.m.paint(rng.pick([0x5a1b17, 0x24384a, 0x6a6a62, 0x2b3b2b, 0x8a7a5a, 0x1a1a1c]));
    const body = this.carBody(L, W, prof, paint);
    body.position.y = lift;
    grp.add(body);
    // glass greenhouse (slightly wider than body, sits over the cabin)
    const gprof = suv
      ? [[-0.47, 1.0], [-0.47, 1.45], [-0.41, 1.58], [0.18, 1.58], [0.27, 1.02]]
      : [[-0.2, 0.7], [-0.09, 1.04], [0.11, 1.06], [0.22, 0.7]];
    const glass = this.carBody(L, W + 0.03, gprof, burnt ? this.m.rubber : this.m.glass);
    glass.position.y = lift;
    glass.castShadow = false;
    grp.add(glass);
    if (c.kind === 'police') {
      // white doors
      this.box(W + 0.05, 0.35, L * 0.32, this.m.paint(0xd8d8d0), 0, lift + 0.42, 0, 0, grp);
      const roofY = lift + 1.15;
      const red = new THREE.Mesh(this.unitBox, this.m.policeRed);
      red.scale.set(0.55, 0.12, 0.22);
      red.position.set(-0.3, roofY, 0);
      const blue = new THREE.Mesh(this.unitBox, this.m.policeBlue);
      blue.scale.set(0.55, 0.12, 0.22);
      blue.position.set(0.3, roofY, 0);
      grp.add(red, blue);
    }
    // wheels
    const wheelGeo = new THREE.CylinderGeometry(0.34, 0.34, 0.24, 12).rotateZ(Math.PI / 2);
    for (const sx of [-1, 1])
      for (const sz of [-1, 1]) {
        const wm = new THREE.Mesh(wheelGeo, burnt ? this.m.rust : this.m.rubber);
        wm.position.set(sx * (W / 2 - 0.12), burnt ? 0.22 : 0.34, sz * (L / 2 - 0.85));
        wm.castShadow = false;
        grp.add(wm);
      }
    if (!burnt) {
      const hl = this.m.get('headlight', { color: 0x9a9a90, emissive: 0x332f25, roughness: 0.3 });
      const tl = this.m.get('taillight', { color: 0x400000, emissive: 0x300000, roughness: 0.4 });
      for (const sx of [-1, 1]) {
        this.box(0.36, 0.12, 0.05, hl, sx * (W / 2 - 0.35), lift + (suv ? 0.75 : 0.45), L / 2 + 0.04, 0, grp, false);
        this.box(0.3, 0.12, 0.05, tl, sx * (W / 2 - 0.3), lift + (suv ? 1.05 : 0.5), -L / 2 - 0.04, 0, grp, false);
      }
    } else {
      // scorch mark under burnt cars
      this.flat(L * 1.4, L * 1.4, this.m.stain, c.x, 0.021, c.z);
    }
  }

  // ---------- lamps ----------
  private lamp(l: LampDef): void {
    const grp = this.group(l.x, l.z, l.yaw);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.11, 6.2, 8), this.m.metalDark);
    pole.position.y = 3.1;
    pole.castShadow = true;
    grp.add(pole);
    this.box(0.08, 0.08, 1.9, this.m.metalDark, 0, 6.15, 0.9, 0, grp);
    const headMat = l.state === 'off' ? this.m.lampOff : l.state === 'flicker' ? this.m.lampFlicker : this.m.lampOn;
    this.box(0.32, 0.14, 0.65, this.m.metalDark, 0, 6.12, 1.8, 0, grp);
    const lens = this.box(0.26, 0.04, 0.55, headMat, 0, 6.03, 1.8, 0, grp, false);
    lens.receiveShadow = false;
    if (l.state !== 'off') {
      const ox = l.x + Math.sin(l.yaw) * 1.8, oz = l.z + Math.cos(l.yaw) * 1.8;
      const poolMat = l.state === 'flicker' ? this.m.poolFlicker : this.m.pool(0xffb766, 0.62);
      const p = this.flat(11, 11, poolMat, ox, 0.17, oz);
      p.receiveShadow = false;
    }
  }

  // ---------- props ----------
  private prop(p: PropDef): void {
    const rng = new Rng(p.seed);
    const grp = this.group(p.x, p.z, p.yaw);
    const m = this.m;
    switch (p.kind) {
      case 'jersey': {
        const s = new THREE.Shape();
        s.moveTo(-0.35, 0); s.lineTo(0.35, 0); s.lineTo(0.22, 0.28); s.lineTo(0.11, 0.82); s.lineTo(-0.11, 0.82); s.lineTo(-0.22, 0.28); s.closePath();
        const geo = new THREE.ExtrudeGeometry(s, { depth: 3.0, bevelEnabled: false });
        geo.translate(0, 0, -1.5);
        geo.rotateY(Math.PI / 2);
        const mesh = new THREE.Mesh(geo, m.concrete);
        mesh.castShadow = mesh.receiveShadow = true;
        grp.add(mesh);
        this.box(2.6, 0.12, 0.25, m.stripes('hazard', '#c8c2b0', '#a8381e'), 0, 0.62, 0, 0, grp, false).position.z = 0.0;
        break;
      }
      case 'sawhorse': {
        this.box(2.2, 0.22, 0.05, m.stripes('saw', '#d9d3c4', '#c25a12'), 0, 0.95, 0, 0, grp);
        this.box(2.2, 0.22, 0.05, m.stripes('saw', '#d9d3c4', '#c25a12'), 0, 0.55, 0, 0, grp);
        for (const sx of [-0.95, 0.95]) for (const sz of [-0.2, 0.2]) this.box(0.06, 1.05, 0.06, m.get('wood', { color: 0x4a3524, roughness: 1 }), sx, 0.5, sz, 0, grp).rotateX(sz * 0.8);
        break;
      }
      case 'barrel': {
        const b = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.9, 12), rng.chance(0.5) ? m.rust : m.paint(0x2c4a2c));
        b.position.y = 0.45;
        b.castShadow = b.receiveShadow = true;
        grp.add(b);
        break;
      }
      case 'dumpster':
        this.box(2.0, 1.15, 1.2, m.paint(0x1f3a2a), 0, 0.62, 0, 0, grp);
        this.box(2.05, 0.08, 0.7, m.rubber, 0, 1.25, -0.25, 0, grp).rotateX(-0.25);
        for (const sx of [-0.8, 0.8]) this.box(0.15, 0.12, 0.15, m.rubber, sx, 0.06, 0.45, 0, grp, false);
        break;
      case 'rubble':
        for (let i = 0; i < 7; i++) {
          const s = rng.range(0.25, 0.7);
          const mesh = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), rng.chance(0.4) ? m.paint(0x5a3127) : m.concrete);
          mesh.position.set(rng.range(-0.7, 0.7), s * 0.4, rng.range(-0.7, 0.7));
          mesh.rotation.set(rng.range(0, 3), rng.range(0, 3), rng.range(0, 3));
          mesh.castShadow = mesh.receiveShadow = true;
          grp.add(mesh);
        }
        this.box(1.6, 0.1, 0.12, m.rust, 0.1, 0.5, 0.1, 0.6, grp).rotateZ(0.4); // rebar
        break;
      case 'trashbags':
        for (let i = 0; i < 4; i++) {
          const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6), m.get('bag', { color: 0x0c0c0e, roughness: 0.35 }));
          mesh.scale.set(1, rng.range(0.7, 1), rng.range(0.8, 1.1));
          mesh.position.set(rng.range(-0.4, 0.4), 0.26, rng.range(-0.4, 0.4));
          mesh.castShadow = mesh.receiveShadow = true;
          grp.add(mesh);
        }
        break;
      case 'bus': {
        this.box(11, 2.4, 2.6, m.paint(0x4c5a62), 0, 1.6, 0, 0, grp);
        this.box(11.05, 0.8, 2.62, m.glass, 0, 2.1, 0, 0, grp, false);
        this.box(11, 0.2, 2.5, m.trimDark, 0, 2.9, 0, 0, grp);
        for (const sx of [-3.8, 3.4]) for (const sz of [-1.15, 1.15]) {
          const wm = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 0.3, 12).rotateX(Math.PI / 2), m.rubber);
          wm.position.set(sx, 0.5, sz);
          grp.add(wm);
        }
        break;
      }
      case 'container':
        this.box(6.1, 2.6, 2.45, m.paint(0x6a2a1a), 0, 1.3, 0, 0, grp);
        for (let x = -2.8; x <= 2.8; x += 0.7) this.box(0.08, 2.4, 2.5, m.paint(0x5a2416), x, 1.3, 0, 0, grp, false);
        break;
      case 'sandbags':
        for (let row = 0; row < 3; row++)
          for (let i = 0; i < 5 - row; i++) {
            const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.3, 8, 5), m.get('sand', { color: 0x6f6550, roughness: 1 }));
            mesh.scale.set(1.0, 0.45, 0.6);
            mesh.position.set(-1.1 + i * 0.55 + row * 0.27, 0.13 + row * 0.25, rng.range(-0.05, 0.05));
            mesh.castShadow = mesh.receiveShadow = true;
            grp.add(mesh);
          }
        break;
      case 'hydrant': {
        const h = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.7, 10), m.paint(0x8a1c14));
        h.position.y = 0.35;
        h.castShadow = true;
        grp.add(h);
        const cap = new THREE.Mesh(new THREE.SphereGeometry(0.17, 10, 6), m.paint(0x8a1c14));
        cap.position.y = 0.72;
        grp.add(cap);
        break;
      }
    }
  }

  /** Cosmetic debris: paper, cans, small rocks, dried blood. No collision. */
  private scatter(): void {
    const r = this.rng;
    const paper = this.m.get('paper', { color: 0x8c877a, roughness: 1, side: THREE.DoubleSide });
    for (let i = 0; i < 140; i++) {
      const onX = r.chance(0.5);
      const a = r.range(-58, 58), b = r.range(-9.5, 9.5);
      const x = onX ? a : b, z = onX ? b : a;
      const kind = r.next();
      if (kind < 0.5) this.flat(r.range(0.2, 0.4), r.range(0.25, 0.45), paper, x, 0.03 + (Math.abs(b) > 6 ? 0.16 : 0), z, r.range(0, 6));
      else if (kind < 0.8) {
        const s = r.range(0.08, 0.22);
        const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(s, 0), this.m.concrete);
        rock.position.set(x, s * 0.5, z);
        rock.rotation.set(r.range(0, 3), r.range(0, 3), 0);
        rock.receiveShadow = true;
        this.g.add(rock);
      } else if (kind < 0.9) this.box(0.07, 0.12, 0.07, this.m.metal, x, 0.06, z, r.range(0, 3), this.g, false).rotateZ(Math.PI / 2);
      else {
        const s = r.range(1.2, 2.4);
        this.flat(s, s, this.m.bloodDecal, x, 0.025 + (Math.abs(b) > 6 ? 0.16 : 0), z, r.range(0, 6));
      }
    }
  }
}
