/** Graphics quality profiles. 'auto' picks a starting tier; PerfMonitor then adapts render scale. */
export type QualityLevel = 'low' | 'medium' | 'high';
export type QualitySetting = QualityLevel | 'auto';

export interface QualityProfile {
  level: QualityLevel;
  pixelRatioCap: number;
  shadows: boolean;
  shadowMapSize: number;
  zombieShadows: boolean;
  flashlightShadow: boolean;
  maxZombies: number;
  particles: number;
  antialias: boolean;
}

export const QUALITY: Record<QualityLevel, QualityProfile> = {
  low: { level: 'low', pixelRatioCap: 1, shadows: false, shadowMapSize: 512, zombieShadows: false, flashlightShadow: false, maxZombies: 70, particles: 120, antialias: false },
  medium: { level: 'medium', pixelRatioCap: 1.5, shadows: true, shadowMapSize: 1024, zombieShadows: false, flashlightShadow: false, maxZombies: 110, particles: 220, antialias: false },
  high: { level: 'high', pixelRatioCap: 2, shadows: true, shadowMapSize: 2048, zombieShadows: true, flashlightShadow: true, maxZombies: 150, particles: 360, antialias: true },
};

export interface DeviceHints {
  touch: boolean;
  dpr: number;
  cores: number;
  memoryGb?: number;
  screenMin: number;
}

/** Heuristic first guess; real performance is then measured at runtime (adaptive scaling). */
export function detectQuality(h: DeviceHints): QualityLevel {
  if (h.touch) {
    if ((h.memoryGb !== undefined && h.memoryGb <= 3) || h.cores <= 4) return 'low';
    return 'medium';
  }
  if (h.cores <= 2) return 'low';
  if (h.cores <= 4) return 'medium';
  return 'high';
}

export function resolveQuality(setting: QualitySetting, hints: DeviceHints): QualityProfile {
  return QUALITY[setting === 'auto' ? detectQuality(hints) : setting];
}

export function currentDeviceHints(): DeviceHints {
  const nav = navigator as Navigator & { deviceMemory?: number };
  return {
    touch: 'ontouchstart' in window || navigator.maxTouchPoints > 0,
    dpr: window.devicePixelRatio || 1,
    cores: navigator.hardwareConcurrency || 4,
    memoryGb: nav.deviceMemory,
    screenMin: Math.min(screen.width, screen.height),
  };
}
