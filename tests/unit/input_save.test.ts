import { describe, it, expect } from 'vitest';
import { VirtualJoystick } from '../../src/input/VirtualJoystick';
import { InputManager } from '../../src/input/InputManager';
import { SaveSystem, SAVE_KEY, type StorageLike } from '../../src/save/SaveSystem';
import { PerfMonitor } from '../../src/perf/PerfMonitor';
import { detectQuality, resolveQuality } from '../../src/render/Quality';

describe('VirtualJoystick', () => {
  it('applies dead zone, clamps magnitude and drags origin', () => {
    const j = new VirtualJoystick(50, 0.1);
    expect(j.start(1, 100, 100)).toBe(true);
    expect(j.start(2, 0, 0)).toBe(false); // already owned
    j.move(1, 103, 100);
    expect(j.value().mag).toBe(0); // inside dead zone
    j.move(1, 150, 100);
    expect(j.value().x).toBeCloseTo(1);
    j.move(1, 400, 100); // far beyond radius -> origin follows
    expect(j.value().mag).toBeCloseTo(1);
    expect(j.originX).toBeGreaterThan(100);
    expect(j.move(2, 0, 0)).toBe(false); // foreign pointer ignored
    j.end(1);
    expect(j.active).toBe(false);
    expect(j.value()).toEqual({ x: 0, y: 0, mag: 0 });
  });
});

describe('InputManager (touch / multitouch / keyboard)', () => {
  const touch = (id: number, x: number, y: number) => ({ pointerId: id, pointerType: 'touch', clientX: x, clientY: y });
  const mk = () => {
    const im = new InputManager();
    im.enabled = true;
    im.setViewportWidth(1000);
    return im;
  };
  it('two simultaneous touches drive move and aim sticks independently', () => {
    const im = mk();
    im.pointerDown(touch(1, 200, 500));
    im.pointerDown(touch(2, 800, 500));
    im.pointerMove(touch(1, 200, 400)); // up
    im.pointerMove(touch(2, 900, 500)); // right
    expect(im.move().z).toBeLessThan(-0.9);
    const aim = im.touchAim();
    expect(aim.x).toBeGreaterThan(0.9);
    expect(aim.fire).toBe(true);
    expect(im.device).toBe('touch');
    im.pointerUp(touch(1, 200, 400));
    expect(im.move()).toEqual({ x: 0, z: 0 });
    expect(im.touchAim().fire).toBe(true);
  });
  it('small aim deflection aims without firing', () => {
    const im = mk();
    im.pointerDown(touch(3, 800, 500));
    im.pointerMove(touch(3, 800 + im.right.radius * 0.3, 500));
    const a = im.touchAim();
    expect(a.x).toBeGreaterThan(0);
    expect(a.fire).toBe(false);
  });
  it('a second touch on an occupied side takes the free stick', () => {
    const im = mk();
    im.pointerDown(touch(1, 100, 500));
    im.pointerDown(touch(2, 300, 500));
    expect(im.left.pointerId).toBe(1);
    expect(im.right.pointerId).toBe(2);
  });
  it('ignores touches while disabled (menus)', () => {
    const im = new InputManager();
    im.pointerDown(touch(1, 100, 100));
    expect(im.left.active).toBe(false);
  });
  it('keyboard movement is normalised and overrides the stick', () => {
    const im = mk();
    im.keys.add('KeyW');
    im.keys.add('KeyD');
    const m = im.move();
    expect(Math.hypot(m.x, m.z)).toBeCloseTo(1);
    expect(m.x).toBeGreaterThan(0);
    expect(m.z).toBeLessThan(0);
  });
  it('mouse never creates virtual sticks', () => {
    const im = mk();
    im.pointerDown({ pointerId: 1, pointerType: 'mouse', clientX: 100, clientY: 100, button: 0 });
    expect(im.left.active).toBe(false);
    expect(im.mouseDown).toBe(true);
    im.pointerUp({ pointerId: 1, pointerType: 'mouse', clientX: 100, clientY: 100, button: 0 });
    expect(im.mouseDown).toBe(false);
  });
});

class MemStorage implements StorageLike {
  m = new Map<string, string>();
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, v); }
}

describe('SaveSystem', () => {
  it('returns defaults without storage and survives throwing storage', () => {
    expect(new SaveSystem(null).data.settings.quality).toBe('auto');
    const bad: StorageLike = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('quota'); } };
    const s = new SaveSystem(bad);
    expect(s.persist()).toBe(false);
    expect(s.data.stats.runs).toBe(0);
  });
  it('falls back to defaults on corrupted or invalid data', () => {
    const st = new MemStorage();
    st.setItem(SAVE_KEY, '{not json');
    expect(new SaveSystem(st).data.settings.sound).toBe(true);
    st.setItem(SAVE_KEY, JSON.stringify({ settings: { quality: 'ultra', autoFire: 'yes', sound: false }, stats: { bestScore: -5, runs: 3 } }));
    const d = new SaveSystem(st).data;
    expect(d.settings.quality).toBe('auto');
    expect(d.settings.autoFire).toBe(false);
    expect(d.settings.sound).toBe(false);
    expect(d.stats.bestScore).toBe(0);
    expect(d.stats.runs).toBe(3);
  });
  it('persists settings and personal bests', () => {
    const st = new MemStorage();
    const s = new SaveSystem(st);
    s.updateSettings({ quality: 'low', autoFire: true });
    expect(s.recordRun({ time: 100, kills: 20, score: 500, survived: false })).toEqual({ time: true, kills: true, score: true });
    expect(s.recordRun({ time: 50, kills: 30, score: 400, survived: true })).toEqual({ time: false, kills: true, score: false });
    const re = new SaveSystem(st).data;
    expect(re.settings.quality).toBe('low');
    expect(re.stats).toMatchObject({ runs: 2, wins: 1, bestTime: 100, bestKills: 30, bestScore: 500, totalKills: 50 });
  });
});

describe('PerfMonitor (adaptive resolution)', () => {
  it('reduces render scale under sustained low FPS and recovers with head-room', () => {
    const pm = new PerfMonitor();
    for (let i = 0; i < 400; i++) pm.addFrame(1 / 25);
    expect(pm.renderScale).toBeLessThan(1);
    expect(pm.renderScale).toBeGreaterThanOrEqual(pm.minScale);
    const low = pm.renderScale;
    for (let i = 0; i < 3000; i++) pm.addFrame(1 / 120);
    expect(pm.renderScale).toBeGreaterThan(low);
    expect(pm.fps).toBeGreaterThan(100);
    expect(pm.p95FrameMs).toBeCloseTo(1000 / 120, 0);
  });
  it('ignores pauses (huge frame gaps)', () => {
    const pm = new PerfMonitor();
    pm.addFrame(5);
    expect(pm.fps).toBe(0);
  });
});

describe('Quality detection', () => {
  it('chooses conservative tiers for weak touch devices', () => {
    expect(detectQuality({ touch: true, dpr: 3, cores: 4, memoryGb: 2, screenMin: 390 })).toBe('low');
    expect(detectQuality({ touch: true, dpr: 2, cores: 8, memoryGb: 6, screenMin: 820 })).toBe('medium');
    expect(detectQuality({ touch: false, dpr: 1, cores: 12, screenMin: 1080 })).toBe('high');
    expect(resolveQuality('low', { touch: false, dpr: 1, cores: 16, screenMin: 1080 }).shadows).toBe(false);
  });
});
