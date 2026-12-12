/**
 * Compact, local-only diagnostics report (no telemetry, nothing is transmitted).
 * Pure formatting function so it is unit-testable; Game collects the values.
 */
export interface DiagInfo {
  version: string;
  state: string;
  fpsNow: number;
  fpsAvg: number;
  frameAvgMs: number;
  frameP95Ms: number;
  drawCalls: number;
  triangles: number;
  zombiesAlive: number;
  zombiesTotal: number;
  /** buildings currently faded out by the occlusion system */
  occludersHidden?: number;
  /** Phase 02: progression / loot counters (optional for older callers) */
  game?: { phase: string; level: number; xpOrbs: number; items: number; weapon: string };
  quality: string;
  qualitySetting: string;
  autoReason: string;
  renderScale: number;
  pixelRatio: number;
  cssW: number;
  cssH: number;
  bufferW: number;
  bufferH: number;
  dpr: number;
  screenW: number;
  screenH: number;
  webgl: string;
  gpu: string;
  maxTexture: number;
  cores: number;
  memoryGb?: number;
  touch: boolean;
  audio: string;
  storage: boolean;
  userAgent: string;
}

const f = (n: number, d = 1) => (Number.isFinite(n) ? n.toFixed(d) : '-');

export function formatDiagnostics(i: DiagInfo): string {
  return [
    `DEAD DISTRICT diagnostics v${i.version}`,
    `state: ${i.state}`,
    `fps: now ${f(i.fpsNow, 0)} | avg ${f(i.fpsAvg)} | frame avg ${f(i.frameAvgMs)} ms, p95 ${f(i.frameP95Ms)} ms`,
    `render: ${i.drawCalls} draw calls | ${Math.round(i.triangles / 1000)}k triangles`,
    `zombies: ${i.zombiesAlive} alive (${i.zombiesTotal} incl. dying) | hidden buildings: ${i.occludersHidden ?? 0}`,
    ...(i.game ? [`round: ${i.game.phase} | level ${i.game.level} | weapon ${i.game.weapon} | xp orbs ${i.game.xpOrbs} | items ${i.game.items}`] : []),
    `quality: ${i.quality} (setting ${i.qualitySetting}${i.qualitySetting === 'auto' ? `: ${i.autoReason}` : ''})`,
    `scale: render ${f(i.renderScale, 2)} | pixelRatio ${f(i.pixelRatio, 2)} | dpr ${f(i.dpr, 2)}`,
    `viewport: ${i.cssW}x${i.cssH} css | buffer ${i.bufferW}x${i.bufferH} | screen ${i.screenW}x${i.screenH}`,
    `webgl: ${i.webgl} | maxTex ${i.maxTexture} | gpu: ${i.gpu}`,
    `device: ${i.cores} cores | mem ${i.memoryGb ?? '?'} GB | touch ${i.touch ? 'yes' : 'no'} | audio ${i.audio} | storage ${i.storage ? 'ok' : 'unavailable'}`,
    `ua: ${i.userAgent}`,
  ].join('\n');
}
