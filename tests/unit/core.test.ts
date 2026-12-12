import { describe, it, expect } from 'vitest';
import { Rng, rotateTowards, wrapAngle, clamp, yawFromDir } from '../../src/core/math';
import { ObjectPool } from '../../src/core/ObjectPool';
import { SpatialHash } from '../../src/core/SpatialHash';
import { GameLoop } from '../../src/core/GameLoop';
import { EventBus } from '../../src/core/EventBus';

describe('math', () => {
  it('wraps angles into (-PI, PI]', () => {
    expect(wrapAngle(3 * Math.PI)).toBeCloseTo(Math.PI);
    expect(wrapAngle(-3 * Math.PI / 2)).toBeCloseTo(Math.PI / 2);
    expect(wrapAngle(0.5)).toBeCloseTo(0.5);
  });
  it('rotates towards target along the shortest arc with a max step', () => {
    expect(rotateTowards(3, -3, 0.1)).toBeCloseTo(wrapAngle(3.1));
    expect(rotateTowards(0, 0.05, 0.1)).toBe(0.05);
  });
  it('yaw convention matches (sin, cos) direction', () => {
    const y = yawFromDir(1, 0);
    expect(Math.sin(y)).toBeCloseTo(1);
    expect(Math.cos(y)).toBeCloseTo(0);
  });
  it('seeded RNG is deterministic and in range', () => {
    const a = new Rng(42), b = new Rng(42);
    for (let i = 0; i < 100; i++) {
      const v = a.next();
      expect(v).toBe(b.next());
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
    }
    expect(clamp(5, 0, 1)).toBe(1);
  });
});

describe('ObjectPool', () => {
  it('reuses objects and respects max size', () => {
    let created = 0;
    const pool = new ObjectPool(() => ({ id: created++, used: false }), (o) => (o.used = false), 3);
    const a = pool.acquire()!, b = pool.acquire()!, c = pool.acquire()!;
    expect(pool.acquire()).toBeNull();
    expect(pool.activeCount).toBe(3);
    pool.release(b);
    const d = pool.acquire();
    expect(d).toBe(b);
    expect(created).toBe(3);
    pool.releaseAll();
    expect(pool.activeCount).toBe(0);
    expect([a, c].every((o) => !o.used)).toBe(true);
  });
  it('ignores double release', () => {
    const pool = new ObjectPool(() => ({}), () => undefined, 2);
    const a = pool.acquire()!;
    pool.release(a);
    pool.release(a);
    expect(pool.acquire()).toBe(a);
    expect(pool.acquire()).not.toBe(a);
  });
});

describe('SpatialHash', () => {
  it('returns items from overlapping cells only', () => {
    const h = new SpatialHash<{ x: number; z: number; radius: number }>(2);
    const near = { x: 1, z: 1, radius: 0.4 }, far = { x: 30, z: 30, radius: 0.4 };
    h.insert(near);
    h.insert(far);
    const out: typeof near[] = [];
    expect(h.query(0, 0, 2, out)).toContain(near);
    expect(out).not.toContain(far);
    h.clear();
    expect(h.query(0, 0, 2, out).length).toBe(0);
  });
});

describe('GameLoop', () => {
  it('runs fixed steps and clamps long frames', () => {
    let steps = 0;
    const loop = new GameLoop({ update: () => steps++, render: () => undefined }, 60);
    (loop as unknown as { last: number }).last = 0;
    loop.frame(1000 / 60 + 0.01);
    expect(steps).toBe(1);
    steps = 0;
    loop.frame(10_000); // huge stall (tab switch) -> clamped to max steps
    expect(steps).toBeLessThanOrEqual(loop.maxStepsPerFrame);
  });
});

describe('EventBus', () => {
  it('delivers and unsubscribes', () => {
    const bus = new EventBus();
    let n = 0;
    const off = bus.on('waveSurge', (e) => (n += e.level));
    bus.emit('waveSurge', { level: 2 });
    off();
    bus.emit('waveSurge', { level: 5 });
    expect(n).toBe(2);
  });
});
