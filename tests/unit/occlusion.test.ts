import { describe, expect, it } from 'vitest';
import { CAMERA } from '../../src/config';
import { OcclusionController, segmentHitsBox, type OccluderBox } from '../../src/render/Occlusion';

// camera sits south (+z) of the player, like CameraRig (without look-ahead)
const cam = (x: number, z: number) => ({ x, y: CAMERA.height, z: z + CAMERA.distance });
// a 12 m building occupying x -7..7, z 3..15 (south of the origin, i.e. between camera and player)
const SOUTH: OccluderBox = { id: 1, minX: -7, maxX: 7, minZ: 3, maxZ: 15, h: 17 };
// a building north of the player (behind them as seen from the camera)
const NORTH: OccluderBox = { id: 2, minX: -7, maxX: 7, minZ: -20, maxZ: -6, h: 17 };
// a building far away
const FAR: OccluderBox = { id: 3, minX: 80, maxX: 90, minZ: 80, maxZ: 90, h: 30 };

function run(c: OcclusionController, seconds: number, x: number, z: number, zombies: { x: number; z: number }[] = [], dt = 1 / 30) {
  for (let t = 0; t < seconds; t += dt) c.update(dt, cam(x, z), x, z, zombies);
}

describe('segmentHitsBox', () => {
  it('detects a segment through a box and misses one beside it', () => {
    expect(segmentHitsBox(0, 1, 0, 0, 10, 20, -2, 2, 5, 5, 8)).toBe(true);
    expect(segmentHitsBox(10, 1, 0, 10, 10, 20, -2, 2, 5, 5, 8)).toBe(false);
    // passes above a low box
    expect(segmentHitsBox(0, 1, 0, 0, 10, 20, -2, 2, 1, 15, 18)).toBe(false);
  });
});

describe('OcclusionController', () => {
  it('hides a building between camera and player and keeps it fully hidden (no oscillation)', () => {
    const c = new OcclusionController([SOUTH, NORTH, FAR]);
    run(c, 0.5, 0, 0);
    const seen: number[] = [];
    // at low frame rates too (regression: fade dropped back from 1 every frame at 15 fps)
    for (let i = 0; i < 60; i++) {
      c.update(1 / 15, cam(0, 0), 0, 0);
      seen.push(c.fade[1]);
    }
    expect(Math.min(...seen)).toBe(1);
    expect(c.fade[2]).toBe(0); // building behind the player stays visible
    expect(c.fade[3]).toBe(0); // far building stays visible
  });

  it('does not hide a building the player stands in front of (camera side)', () => {
    const c = new OcclusionController([NORTH]);
    run(c, 1, 0, -5.6); // touching NORTH's south wall
    expect(c.fade[2]).toBe(0);
  });

  it('hides a building when the player hugs its far wall', () => {
    const c = new OcclusionController([SOUTH]);
    run(c, 1, 0, 2.6); // touching SOUTH's north wall
    expect(c.fade[1]).toBe(1);
  });

  it('hides several occluders at once', () => {
    const west: OccluderBox = { id: 4, minX: -20, maxX: -9, minZ: 2, maxZ: 14, h: 15 };
    const c = new OcclusionController([SOUTH, west]);
    run(c, 1, -4, 0);
    expect(c.fade[1]).toBe(1);
    expect(c.fade[4]).toBe(1);
    expect(c.hiddenCount).toBe(2);
  });

  it('reveals zombies approaching behind a building outside the player ring', () => {
    // building far to the side: only a zombie standing north of it is blocked
    const side: OccluderBox = { id: 5, minX: 12, maxX: 22, minZ: 2, maxZ: 12, h: 17 };
    const noZombie = new OcclusionController([side]);
    run(noZombie, 1, 0, 0);
    expect(noZombie.fade[5]).toBe(0);
    const withZombie = new OcclusionController([side]);
    run(withZombie, 1, 0, 0, [{ x: 17, z: 0.5 }]);
    expect(withZombie.fade[5]).toBe(1);
  });

  it('shows the building again after the player leaves, never stays invisible', () => {
    const c = new OcclusionController([SOUTH]);
    run(c, 1, 0, 0);
    expect(c.fade[1]).toBe(1);
    run(c, 0.2, 0, -40);
    expect(c.fade[1]).toBe(1); // hold time keeps it hidden briefly (anti-flicker)
    run(c, 1, 0, -40);
    expect(c.fade[1]).toBe(0);
    expect(c.hiddenCount).toBe(0);
  });

  it('does not flicker when the player jitters across the decision edge', () => {
    // the edge where SOUTH stops hiding the player: walking east along z=0
    const c = new OcclusionController([SOUTH], { rings: [], pointsPerRing: 0, maxZombies: 0, zombieRadius: 0, sampleY: 0.8, margin: 0.6, hold: 0.35, fadeOut: 0.18, fadeIn: 0.32 });
    let edge = 0;
    for (let x = 0; x < 15; x += 0.05) {
      const k = new OcclusionController([SOUTH], c.p);
      run(k, 0.2, x, 0);
      if (k.fade[1] === 0) {
        edge = x;
        break;
      }
    }
    expect(edge).toBeGreaterThan(6);
    // jitter ±0.3 m around the edge every 0.1 s, after the building was hidden
    run(c, 1, edge - 1, 0);
    let min = 1;
    for (let i = 0; i < 40; i++) {
      run(c, 0.1, edge + (i % 2 ? 0.3 : -0.3), 0);
      min = Math.min(min, c.fade[1]);
    }
    expect(min).toBe(1);
  });

  it('fast run along the building edge changes direction at most once', () => {
    const c = new OcclusionController([SOUTH]);
    let changes = 0, prev = 0, dir = 0;
    // sprint (8 m/s) from far west past the building to far east at 30 fps
    for (let x = -30; x < 30; x += 8 / 30) {
      c.update(1 / 30, cam(x, 0), x, 0);
      const d = Math.sign(c.fade[1] - prev);
      if (d !== 0 && dir !== 0 && d !== dir) changes++;
      if (d !== 0) dir = d;
      prev = c.fade[1];
    }
    expect(changes).toBeLessThanOrEqual(1);
  });

  it('rejects invalid ids', () => {
    expect(() => new OcclusionController([{ ...SOUTH, id: 0 }])).toThrow();
    expect(() => new OcclusionController([{ ...SOUTH, id: 128 }])).toThrow();
  });
});
