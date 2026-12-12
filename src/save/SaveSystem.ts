import type { QualitySetting } from '../render/Quality';

export interface Settings {
  quality: QualitySetting;
  autoFire: boolean;
  sound: boolean;
  showFps: boolean;
}

export interface SaveData {
  version: 1;
  settings: Settings;
  stats: { runs: number; totalKills: number; bestTime: number; bestKills: number; bestScore: number; wins: number; bossKills: number; bestLevel: number };
}

export interface StorageLike {
  getItem(k: string): string | null;
  setItem(k: string, v: string): void;
}

export const SAVE_KEY = 'deaddistrict.save';

export function defaultSave(): SaveData {
  return {
    version: 1,
    settings: { quality: 'auto', autoFire: false, sound: true, showFps: false },
    stats: { runs: 0, totalKills: 0, bestTime: 0, bestKills: 0, bestScore: 0, wins: 0, bossKills: 0, bestLevel: 0 },
  };
}

const QUALITIES: QualitySetting[] = ['auto', 'low', 'medium', 'high'];
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d);

/**
 * Versioned local persistence (localStorage). Corrupted or foreign data never crashes the game:
 * every field is validated and falls back to defaults. Storage failures (Safari private mode,
 * quota) are swallowed – the game simply runs without persistence.
 */
export class SaveSystem {
  data: SaveData;

  constructor(private readonly storage: StorageLike | null) {
    this.data = this.load();
  }

  get available(): boolean {
    return this.storage !== null;
  }

  load(): SaveData {
    const d = defaultSave();
    let raw: string | null = null;
    try {
      raw = this.storage?.getItem(SAVE_KEY) ?? null;
    } catch {
      return d;
    }
    if (!raw) return d;
    try {
      const p = JSON.parse(raw) as { settings?: Partial<Settings>; stats?: Partial<SaveData['stats']> } | null;
      const s: Partial<Settings> = p?.settings ?? {};
      const st: Partial<SaveData['stats']> = p?.stats ?? {};
      d.settings.quality = QUALITIES.includes(s.quality as QualitySetting) ? (s.quality as QualitySetting) : 'auto';
      d.settings.autoFire = bool(s.autoFire, d.settings.autoFire);
      d.settings.sound = bool(s.sound, d.settings.sound);
      d.settings.showFps = bool(s.showFps, d.settings.showFps);
      for (const k of Object.keys(d.stats) as (keyof SaveData['stats'])[]) d.stats[k] = num(st[k], 0);
    } catch {
      /* corrupted JSON -> defaults */
    }
    return d;
  }

  persist(): boolean {
    try {
      this.storage?.setItem(SAVE_KEY, JSON.stringify(this.data));
      return true;
    } catch {
      return false;
    }
  }

  updateSettings(patch: Partial<Settings>): void {
    Object.assign(this.data.settings, patch);
    this.persist();
  }

  /** Record a finished run; returns which personal bests were beaten. */
  recordRun(r: { time: number; kills: number; score: number; survived: boolean; bossDefeated?: boolean; level?: number }): { time: boolean; kills: boolean; score: boolean } {
    const s = this.data.stats;
    const nb = { time: r.time > s.bestTime, kills: r.kills > s.bestKills, score: r.score > s.bestScore };
    s.runs++;
    s.totalKills += r.kills;
    if (r.survived) s.wins++;
    if (r.bossDefeated) s.bossKills++;
    if ((r.level ?? 0) > s.bestLevel) s.bestLevel = r.level ?? 0;
    if (nb.time) s.bestTime = r.time;
    if (nb.kills) s.bestKills = r.kills;
    if (nb.score) s.bestScore = r.score;
    this.persist();
    return nb;
  }
}

export function browserStorage(): StorageLike | null {
  try {
    const k = '__dd_probe__';
    localStorage.setItem(k, '1');
    localStorage.removeItem(k);
    return localStorage;
  } catch {
    return null;
  }
}
