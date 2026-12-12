import { Rng } from '../core/math';

/**
 * Pure-data description of the playable district. Shared by the collision/nav build
 * (headless, testable) and the 3D city builder. Extending the world = adding entries/modules.
 */
export type BuildingStyle = 'brick' | 'concrete' | 'store' | 'office';

export interface BuildingDef { x: number; z: number; w: number; d: number; h: number; style: BuildingStyle; seed: number; frontYaw: number }
export interface CarDef { x: number; z: number; yaw: number; kind: 'sedan' | 'suv' | 'police' | 'burnt'; seed: number }
export interface LampDef { x: number; z: number; yaw: number; state: 'on' | 'off' | 'flicker' }
export interface PropDef { x: number; z: number; yaw: number; kind: PropKind; seed: number }
export type PropKind = 'jersey' | 'sawhorse' | 'barrel' | 'dumpster' | 'rubble' | 'trashbags' | 'bus' | 'container' | 'sandbags' | 'hydrant';

export interface WorldLayout {
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  roadHalf: number; // road half width
  walkHalf: number; // road + sidewalk half width
  buildings: BuildingDef[];
  cars: CarDef[];
  lamps: LampDef[];
  props: PropDef[];
  playerSpawn: { x: number; z: number };
}

/** Collision footprint (w,d) and whether it blocks bullets, per prop type. Circles use w as diameter. */
export const PROP_FOOTPRINT: Record<PropKind, { w: number; d: number; circle?: boolean; bullets: boolean; solid: boolean }> = {
  jersey: { w: 3.0, d: 0.7, bullets: true, solid: true },
  sawhorse: { w: 2.2, d: 0.5, bullets: false, solid: true },
  barrel: { w: 0.7, d: 0.7, circle: true, bullets: true, solid: true },
  dumpster: { w: 2.0, d: 1.2, bullets: true, solid: true },
  rubble: { w: 1.8, d: 1.8, circle: true, bullets: false, solid: true },
  trashbags: { w: 1.2, d: 1.2, circle: true, bullets: false, solid: false },
  bus: { w: 11, d: 2.6, bullets: true, solid: true },
  container: { w: 6.1, d: 2.45, bullets: true, solid: true },
  sandbags: { w: 2.6, d: 0.8, bullets: true, solid: true },
  hydrant: { w: 0.45, d: 0.45, circle: true, bullets: false, solid: true },
};

export const CAR_SIZE: Record<CarDef['kind'], { w: number; d: number }> = {
  sedan: { w: 1.85, d: 4.5 },
  suv: { w: 2.0, d: 4.8 },
  police: { w: 1.9, d: 4.7 },
  burnt: { w: 1.85, d: 4.5 },
};

const H = 60;

export function createDistrictLayout(seed = 1337): WorldLayout {
  const rng = new Rng(seed);
  const roadHalf = 6, walkHalf = 10;
  const buildings: BuildingDef[] = [];
  const B = (x0: number, x1: number, z0: number, z1: number, h: number, style: BuildingStyle, frontYaw: number) =>
    buildings.push({ x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, h, style, seed: rng.int(1, 1e6), frontYaw });

  // Quadrant NE (+x, -z): row of buildings with an alley courtyard
  B(10.5, 26, -30, -10.5, 15, 'brick', Math.PI);
  B(30, 44, -24, -10.5, 8, 'store', Math.PI);
  B(30, 44, -42, -28, 12, 'concrete', Math.PI);
  B(46, 62, -36, -10.5, 22, 'office', Math.PI);
  B(10.5, 26, -62, -34, 18, 'concrete', Math.PI / 2);
  B(28, 62, -62, -46, 13, 'brick', Math.PI);
  // Quadrant NW (-x, -z)
  B(-26, -10.5, -22, -10.5, 7, 'store', Math.PI);
  B(-26, -10.5, -40, -26, 16, 'brick', -Math.PI / 2);
  B(-44, -30, -30, -10.5, 11, 'concrete', Math.PI);
  B(-62, -48, -34, -10.5, 24, 'office', Math.PI);
  B(-62, -30, -62, -44, 14, 'brick', Math.PI);
  B(-26, -10.5, -62, -44, 10, 'store', -Math.PI / 2);
  // Quadrant SE (+x, +z)
  B(10.5, 24, 10.5, 28, 12, 'concrete', 0);
  B(28, 40, 10.5, 22, 7, 'store', 0);
  B(44, 62, 10.5, 30, 17, 'brick', 0);
  B(10.5, 24, 32, 62, 20, 'office', Math.PI / 2);
  B(28, 62, 40, 62, 11, 'concrete', 0);
  // Quadrant SW (-x, +z): parking lot open area + buildings behind
  B(-62, -44, 10.5, 34, 13, 'brick', 0);
  B(-62, -10.5, 44, 62, 9, 'store', 0);
  B(-40, -26, 38, 44, 4, 'concrete', 0); // low kiosk building at back of the lot

  const cars: CarDef[] = [
    { x: -2.8, z: -18, yaw: 0.15, kind: 'sedan', seed: 1 },
    { x: 3.0, z: -31, yaw: Math.PI + 0.4, kind: 'suv', seed: 2 },
    { x: -3.1, z: 24, yaw: -0.25, kind: 'burnt', seed: 3 },
    { x: 2.4, z: 38, yaw: Math.PI - 0.1, kind: 'sedan', seed: 4 },
    { x: 18, z: 2.8, yaw: Math.PI / 2 + 0.3, kind: 'police', seed: 5 },
    { x: 23.2, z: -1.2, yaw: -Math.PI / 2 + 0.9, kind: 'sedan', seed: 6 },
    { x: -20, z: -3, yaw: Math.PI / 2 - 0.12, kind: 'suv', seed: 7 },
    { x: -36, z: 3.2, yaw: -Math.PI / 2 + 0.2, kind: 'burnt', seed: 8 },
    { x: 40, z: -3.4, yaw: Math.PI / 2, kind: 'sedan', seed: 9 },
    { x: 4.2, z: 4.8, yaw: 0.85, kind: 'police', seed: 10 },
    // parking lot
    { x: -17, z: 16, yaw: 0, kind: 'sedan', seed: 11 },
    { x: -21, z: 16.4, yaw: 0.05, kind: 'suv', seed: 12 },
    { x: -33, z: 15.8, yaw: -0.08, kind: 'sedan', seed: 13 },
    { x: -26, z: 30, yaw: Math.PI + 0.1, kind: 'burnt', seed: 14 },
    { x: -38, z: 29, yaw: Math.PI, kind: 'sedan', seed: 15 },
  ];

  const lamps: LampDef[] = [];
  for (let p = -52; p <= 52; p += 17) {
    if (Math.abs(p) < 12) continue;
    const st = (): LampDef['state'] => (rng.chance(0.18) ? 'off' : rng.chance(0.2) ? 'flicker' : 'on');
    lamps.push({ x: p, z: -8.8, yaw: 0, state: st() });
    lamps.push({ x: p + 8, z: 8.8, yaw: Math.PI, state: st() });
    lamps.push({ x: -8.8, z: p, yaw: Math.PI / 2, state: st() });
    lamps.push({ x: 8.8, z: p + 8, yaw: -Math.PI / 2, state: st() });
  }
  lamps.push({ x: -22, z: 24, yaw: 0, state: 'on' }, { x: -36, z: 22, yaw: 0, state: 'flicker' });

  const props: PropDef[] = [];
  const P = (x: number, z: number, yaw: number, kind: PropKind) => props.push({ x, z, yaw, kind, seed: rng.int(1, 1e6) });
  // Road-end barricades (map edges) – quarantine perimeter
  P(55, -3.5, Math.PI / 2, 'jersey'); P(55, 0, Math.PI / 2, 'jersey'); P(55.5, 3.5, Math.PI / 2 + 0.1, 'jersey');
  P(57.5, 0, Math.PI / 2, 'bus');
  P(-56, 0, Math.PI / 2 + 0.06, 'container'); P(-53, -4.2, 0.3, 'sawhorse'); P(-53.5, 4, -0.2, 'sandbags');
  P(0, 56, 0.1, 'container'); P(-3.8, 53, 0, 'jersey'); P(3.6, 53.4, 0.1, 'jersey');
  P(-2.5, -55, 0, 'jersey'); P(1, -55.5, 0.05, 'jersey'); P(4.5, -55, 0, 'jersey'); P(0, -58, 0, 'bus');
  // Checkpoint remnants near the crossing
  P(-6.5, -12, 0, 'sandbags'); P(12, -6.8, Math.PI / 2, 'sandbags'); P(-12.5, 6.5, Math.PI / 2, 'sawhorse');
  P(14, 9, 0.3, 'sawhorse'); P(-9, -13.5, 0.5, 'barrel'); P(-8.2, -14.5, 0, 'barrel');
  // Street clutter
  P(28.5, -14, 0, 'dumpster'); P(-28, -14, Math.PI, 'dumpster'); P(26, 12.5, 0, 'dumpster');
  P(11, -40, 0, 'rubble'); P(-9.5, 30, 0, 'rubble'); P(31, 8.5, 0, 'rubble'); P(-44, -8, 0, 'rubble');
  P(9.4, 20, 0, 'trashbags'); P(-9.6, -24, 0, 'trashbags'); P(36, -9.3, 0, 'trashbags'); P(-24, 9.4, 0, 'trashbags');
  P(9.2, -15.5, 0, 'hydrant'); P(-9.2, 36, 0, 'hydrant');
  P(-24, 21, 0, 'barrel'); P(-42, 36, 0, 'barrel'); P(-12, 40, 0, 'sawhorse');

  return {
    bounds: { minX: -H, maxX: H, minZ: -H, maxZ: H },
    roadHalf,
    walkHalf,
    buildings,
    cars,
    lamps,
    props,
    playerSpawn: { x: 0, z: 0.5 },
  };
}
