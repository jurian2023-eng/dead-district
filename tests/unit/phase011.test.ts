import { describe, it, expect } from 'vitest';
import { legPose } from '../../src/entities/locomotion';
import { smallScreenZoom } from '../../src/render/CameraRig';
import { formatDiagnostics, type DiagInfo } from '../../src/perf/Diagnostics';

describe('legPose (strafe / back-pedal locomotion)', () => {
  const yaw = Math.PI; // facing -Z (up-screen)
  it('walking forward: no hip twist, forward stride', () => {
    expect(legPose(0, -5, yaw)).toEqual({ hipYaw: expect.closeTo(0, 5), stride: 1 });
  });
  it('walking backward while aiming forward: back-pedal stride, no twist', () => {
    const p = legPose(0, 5, yaw);
    expect(p.stride).toBe(-1);
    expect(Math.abs(p.hipYaw)).toBeLessThan(1e-6);
  });
  it('strafing sideways twists the hips towards the movement, clamped', () => {
    const right = legPose(5, 0, yaw);
    const left = legPose(-5, 0, yaw);
    expect(Math.abs(right.hipYaw)).toBeGreaterThan(0.8);
    expect(Math.abs(right.hipYaw)).toBeLessThanOrEqual(1.1);
    expect(Math.sign(right.hipYaw)).toBe(-Math.sign(left.hipYaw));
  });
  it('diagonal backwards uses back-pedal with a moderate twist', () => {
    const p = legPose(3.5, 3.5, yaw);
    expect(p.stride).toBe(-1);
    expect(Math.abs(p.hipYaw)).toBeGreaterThan(0.3);
    expect(Math.abs(p.hipYaw)).toBeLessThan(0.8);
  });
  it('standing still is neutral', () => {
    expect(legPose(0, 0, 1)).toEqual({ hipYaw: 0, stride: 1 });
  });
});

describe('small screen camera zoom', () => {
  it('is 1 on desktops/tablets and closer on phones', () => {
    expect(smallScreenZoom(1280, 720)).toBe(1);
    expect(smallScreenZoom(1024, 768)).toBe(1);
    expect(smallScreenZoom(844, 390)).toBeLessThan(1);
    expect(smallScreenZoom(568, 320)).toBeCloseTo(0.84);
    expect(smallScreenZoom(844, 390)).toBeGreaterThan(smallScreenZoom(568, 320));
  });
});

describe('diagnostics report', () => {
  const info: DiagInfo = {
    version: '0.1.1-alpha', state: 'playing', fpsNow: 59.6, fpsAvg: 58.24, frameAvgMs: 17.17, frameP95Ms: 21.4,
    drawCalls: 140, triangles: 55432, zombiesAlive: 34, zombiesTotal: 40, quality: 'medium', qualitySetting: 'auto',
    autoReason: 'auto → medium (touch yes, 8 cores, mem 4 GB)', renderScale: 1, pixelRatio: 1.5, cssW: 844, cssH: 390,
    bufferW: 1266, bufferH: 585, dpr: 3, screenW: 390, screenH: 844, webgl: 'WebGL 2', gpu: 'Apple GPU', maxTexture: 16384,
    cores: 8, memoryGb: undefined, touch: true, audio: 'running', storage: true, userAgent: 'TestUA',
  };
  it('contains all required fields in a compact form', () => {
    const r = formatDiagnostics(info);
    for (const s of ['v0.1.1-alpha', 'now 60', 'avg 58.2', 'frame avg 17.2 ms', 'p95 21.4', '140 draw calls', '55k triangles', '34 alive', 'medium', 'render 1.00', '844x390', '1266x585', 'WebGL 2', 'Apple GPU', 'mem ? GB', 'touch yes'])
      expect(r).toContain(s);
    expect(r.split('\n').length).toBeLessThanOrEqual(12);
  });
  it('contains no personal data fields (only device/runtime metrics)', () => {
    const r = formatDiagnostics(info).toLowerCase();
    for (const s of ['email', 'name:', 'ip ', 'location']) expect(r).not.toContain(s);
  });
});
