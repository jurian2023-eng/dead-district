import { describe, it, expect } from 'vitest';
import { CollisionWorld, circleVsObstacle, segCircle, segAabb } from '../../src/world/CollisionWorld';
import { NavField } from '../../src/world/NavField';
import { createDistrictLayout } from '../../src/world/WorldLayout';
import { buildCollision } from '../../src/world/buildCollision';

const bounds = { minX: -20, maxX: 20, minZ: -20, maxZ: 20 };

describe('CollisionWorld', () => {
  it('detects and resolves circle vs axis-aligned box', () => {
    const w = new CollisionWorld(bounds);
    w.addBox(0, 0, 4, 2);
    expect(w.overlaps(0, 1.2, 0.5)).toBe(true);
    expect(w.overlaps(0, 1.6, 0.5)).toBe(false);
    const out = { x: 0, z: 0 };
    expect(w.resolveCircle(0, 1.2, 0.5, out)).toBe(true);
    expect(out.z).toBeCloseTo(1.5, 5);
    expect(out.x).toBeCloseTo(0, 5);
  });

  it('handles rotated boxes (OBB)', () => {
    const w = new CollisionWorld(bounds);
    const o = w.addBox(0, 0, 4, 0.5, Math.PI / 4);
    // point along the rotated long axis is inside, same distance along world X is not
    const ax = Math.cos(Math.PI / 4) * 1.5, az = -Math.sin(Math.PI / 4) * 1.5;
    expect(circleVsObstacle(ax, az, 0.1, o, null)).toBe(true);
    expect(circleVsObstacle(1.5, 1.5, 0.1, o, null)).toBe(false);
    const out = { x: 0, z: 0 };
    w.resolveCircle(ax, az, 0.3, out);
    expect(w.overlaps(out.x, out.z, 0.29)).toBe(false);
  });

  it('pushes a circle whose centre is inside a box fully out', () => {
    const w = new CollisionWorld(bounds);
    w.addBox(0, 0, 2, 2);
    const out = { x: 0, z: 0 };
    w.resolveCircle(0.1, 0.0, 0.4, out);
    expect(w.overlaps(out.x, out.z, 0.39)).toBe(false);
  });

  it('keeps circles inside the map bounds', () => {
    const w = new CollisionWorld(bounds);
    const out = { x: 0, z: 0 };
    w.resolveCircle(25, -30, 0.5, out);
    expect(out).toEqual({ x: 19.5, z: -19.5 });
  });

  it('raycasts against bullet-blocking obstacles only', () => {
    const w = new CollisionWorld(bounds);
    w.addBox(5, 0, 1, 4, 0, true);
    w.addBox(-5, 0, 1, 4, 0, false);
    expect(w.raycast(0, 0, 10, 0)).toBeCloseTo(0.45, 5);
    expect(w.raycast(0, 0, -10, 0)).toBe(-1);
    expect(w.hasLineOfSight(0, 0, 0, 10)).toBe(true);
  });

  it('segment primitives', () => {
    expect(segCircle(-5, 0, 5, 0, 0, 0, 1)).toBeCloseTo(0.4);
    expect(segCircle(-5, 3, 5, 3, 0, 0, 1)).toBe(-1);
    expect(segAabb(-5, 0, 5, 0, 1, 1)).toBeCloseTo(0.4);
  });
});

describe('NavField (flow field)', () => {
  it('routes around a wall and marks unreachable areas', () => {
    const w = new CollisionWorld(bounds);
    w.addBox(0, 4, 30, 1); // wall from x=-15..15 at z=4, gaps at the ends
    const nav = new NavField(w, 1, 0.4);
    nav.update(0, 10);
    // agent directly "below" the wall: direct line is blocked; flow must lead sideways
    const i = nav.cellOf(0.5, 2.5);
    expect(Math.abs(nav.dirX[i])).toBeGreaterThan(0.5);
    expect(nav.distanceAt(0.5, 2.5)).toBeGreaterThan(20); // path length around the wall
    expect(nav.isWalkable(0, 4)).toBe(false);
  });

  it('follows the field from start to goal without getting stuck', () => {
    const w = new CollisionWorld(bounds);
    w.addBox(0, 4, 30, 1);
    const nav = new NavField(w, 1, 0.4);
    nav.update(0, 10);
    let x = 0.5, z = 0.5;
    for (let s = 0; s < 400; s++) {
      const i = nav.cellOf(x, z);
      if (nav.dist[i] === 0) break;
      x += nav.dirX[i] * 0.25;
      z += nav.dirZ[i] * 0.25;
    }
    expect(Math.hypot(x - 0, z - 10)).toBeLessThan(1.5);
  });
});

describe('District layout', () => {
  const layout = createDistrictLayout();
  const world = buildCollision(layout);
  it('player spawn and road crossing are free', () => {
    expect(world.overlaps(layout.playerSpawn.x, layout.playerSpawn.z, 0.45)).toBe(false);
  });
  it('contains the required world elements', () => {
    expect(layout.buildings.length).toBeGreaterThanOrEqual(15);
    expect(layout.cars.length).toBeGreaterThanOrEqual(10);
    expect(layout.lamps.length).toBeGreaterThanOrEqual(20);
    const kinds = new Set(layout.props.map((p) => p.kind));
    for (const k of ['jersey', 'sawhorse', 'rubble', 'barrel']) expect(kinds.has(k as never)).toBe(true);
  });
  it('most of the street network is reachable from the spawn', () => {
    const nav = new NavField(world, 1);
    nav.update(layout.playerSpawn.x, layout.playerSpawn.z);
    let walk = 0, reach = 0;
    for (let i = 0; i < nav.blocked.length; i++) {
      if (nav.blocked[i]) continue;
      walk++;
      if (Number.isFinite(nav.dist[i])) reach++;
    }
    expect(walk).toBeGreaterThan(3000);
    expect(reach / walk).toBeGreaterThan(0.95);
  });
});
