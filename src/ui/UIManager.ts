import type { RoundResult } from '../game/GameSession';
import type { Settings, SaveData } from '../save/SaveSystem';
import type { VirtualJoystick } from '../input/VirtualJoystick';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export type ScreenId = 'menu' | 'pause' | 'settings' | 'result' | 'diag' | null;

export interface UICallbacks {
  start(): void;
  resume(): void;
  pause(): void;
  quit(): void;
  retry(): void;
  toggleAuto(): void;
  settingsChanged(s: Partial<Settings>): void;
  diagnostics(): string;
}

export const fmtTime = (s: number): string => {
  s = Math.max(0, Math.ceil(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/**
 * DOM-based UI layer (menus, HUD, touch stick visuals, overlays). DOM text is only written
 * when values change to avoid layout thrash on mobile.
 */
export class UIManager {
  private screen: ScreenId = null;
  private settingsReturn: ScreenId = 'menu';
  private last: Record<string, string | number> = {};
  private toastTimer = 0;
  private vignette = 0;
  readonly el = {
    hud: $('hud'),
    touch: $('touch-layer'),
    hpFill: $('hp-fill'),
    hpText: $('hp-text'),
    timer: $('timer'),
    wave: $('wave-label'),
    kills: $('kills'),
    ammo: $('ammo'),
    reload: $('reload'),
    reloadFill: $('reload-fill'),
    auto: $('btn-auto'),
    toast: $('toast'),
    vignette: $('vignette'),
    perf: $('perf'),
    stickL: $('stick-left'),
    stickR: $('stick-right'),
    rotate: $('rotate'),
    ctxlost: $('ctxlost'),
    loading: $('loading'),
  };

  private diagFn: () => string;

  constructor(cb: UICallbacks, version: string) {
    this.diagFn = cb.diagnostics;
    const click = (id: string, fn: () => void) =>
      $(id).addEventListener('click', (e) => {
        e.stopPropagation();
        fn();
      });
    click('btn-start', () => cb.start());
    click('btn-settings', () => this.openSettings('menu'));
    click('btn-resume', () => cb.resume());
    click('btn-pause-settings', () => this.openSettings('pause'));
    click('btn-quit', () => cb.quit());
    click('btn-retry', () => cb.retry());
    click('btn-menu', () => cb.quit());
    click('btn-settings-back', () => this.show(this.settingsReturn));
    click('btn-diag', () => {
      this.show('diag');
      this.refreshDiagnostics();
    });
    click('btn-diag-back', () => this.show('settings'));
    click('btn-diag-copy', () => void this.copyDiagnostics());
    click('btn-pause', () => cb.pause());
    click('btn-auto', () => cb.toggleAuto());
    // HUD buttons must not start joysticks
    for (const id of ['btn-pause', 'btn-auto']) $(id).addEventListener('pointerdown', (e) => e.stopPropagation());
    $<HTMLSelectElement>('set-quality').addEventListener('change', (e) => cb.settingsChanged({ quality: (e.target as HTMLSelectElement).value as Settings['quality'] }));
    $<HTMLInputElement>('set-autofire').addEventListener('change', (e) => cb.settingsChanged({ autoFire: (e.target as HTMLInputElement).checked }));
    $<HTMLInputElement>('set-sound').addEventListener('change', (e) => cb.settingsChanged({ sound: (e.target as HTMLInputElement).checked }));
    $<HTMLInputElement>('set-fps').addEventListener('change', (e) => cb.settingsChanged({ showFps: (e.target as HTMLInputElement).checked }));
    $('version').textContent = `v${version} · technical prototype`;
    const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    $('controls-hint').innerHTML = touch
      ? 'Left thumb: move · Right thumb: aim &amp; fire · AUTO: auto-aim fire'
      : 'WASD: move · Mouse: aim · Left click: fire · R: reload · P/Esc: pause · F3: perf';
  }

  get current(): ScreenId {
    return this.screen;
  }

  show(id: ScreenId): void {
    for (const s of ['menu', 'pause', 'settings', 'result', 'diag']) $(s).classList.toggle('hidden', s !== id);
    this.screen = id;
  }

  setHudVisible(on: boolean, touch: boolean): void {
    this.el.hud.classList.toggle('hidden', !on);
    this.el.touch.classList.toggle('hidden', !(on && touch));
  }

  hideLoading(): void {
    this.el.loading.classList.add('hidden');
  }

  openSettings(from: ScreenId): void {
    this.settingsReturn = from;
    this.show('settings');
  }

  applySettings(s: Settings): void {
    $<HTMLSelectElement>('set-quality').value = s.quality;
    $<HTMLInputElement>('set-autofire').checked = s.autoFire;
    $<HTMLInputElement>('set-sound').checked = s.sound;
    $<HTMLInputElement>('set-fps').checked = s.showFps;
    this.el.auto.classList.toggle('on', s.autoFire);
    this.el.perf.classList.toggle('hidden', !s.showFps);
  }

  setBest(save: SaveData): void {
    const s = save.stats;
    $('best').textContent = s.runs ? `Best: ${fmtTime(s.bestTime)} survived · ${s.bestKills} kills · score ${s.bestScore} · runs ${s.runs}` : '';
  }

  private set(key: string, el: HTMLElement, v: string | number): void {
    if (this.last[key] === v) return;
    this.last[key] = v;
    el.textContent = String(v);
  }

  updateHud(d: { hp: number; maxHp: number; remaining: number; kills: number; ammo: number; reloading: boolean; reloadProgress: number; surge: number }): void {
    const hpPct = Math.max(0, d.hp / d.maxHp);
    if (this.last.hp !== d.hp) {
      this.el.hpFill.style.transform = `scaleX(${hpPct})`;
      this.last.hp = d.hp;
    }
    this.set('hpt', this.el.hpText, Math.ceil(d.hp));
    this.set('timer', this.el.timer, fmtTime(d.remaining));
    this.set('kills', this.el.kills, d.kills);
    this.set('ammo', this.el.ammo, d.reloading ? 'RELOADING' : d.ammo);
    this.set('wave', this.el.wave, d.surge > 0 ? `SURGE ${d.surge}` : 'SURVIVE');
    this.el.reload.classList.toggle('on', d.reloading);
    if (d.reloading) this.el.reloadFill.style.width = `${Math.round(d.reloadProgress * 100)}%`;
  }

  hurt(): void {
    this.vignette = 1;
  }

  toast(msg: string, ms = 1800): void {
    this.el.toast.textContent = msg;
    this.el.toast.classList.add('show');
    clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => this.el.toast.classList.remove('show'), ms);
  }

  frame(dt: number, lowHp: boolean): void {
    this.vignette = Math.max(lowHp ? 0.45 : 0, this.vignette - dt * 2);
    const v = Math.round(this.vignette * 100) / 100;
    if (this.last.vig !== v) {
      this.el.vignette.style.opacity = String(v);
      this.last.vig = v;
    }
  }

  sticks(left: VirtualJoystick, right: VirtualJoystick, w: number, h: number, safeLeft = 24, safeRight = 24): void {
    const place = (el: HTMLElement, s: VirtualJoystick, defX: number, defY: number) => {
      const knob = el.firstElementChild as HTMLElement;
      const ox = s.active ? s.originX : defX, oy = s.active ? s.originY : defY;
      el.style.left = ox + 'px';
      el.style.top = oy + 'px';
      const scale = s.radius / 60;
      el.style.transform = `scale(${scale})`;
      const v = s.value();
      knob.style.transform = `translate(${(v.x * s.radius) / scale}px, ${(v.y * s.radius) / scale}px)`;
      el.classList.toggle('active', s.active);
    };
    place(this.el.stickL, left, safeLeft + 100, h - 110);
    place(this.el.stickR, right, w - safeRight - 100, h - 110);
  }

  showResult(r: RoundResult, best: { time: boolean; kills: boolean; score: boolean }, save: SaveData): void {
    $('result-title').textContent = r.survived ? 'YOU SURVIVED' : 'YOU DIED';
    const rows: [string, string][] = [
      ['Time survived', fmtTime(r.time)],
      ['Kills', String(r.kills)],
      ['Accuracy', `${Math.round(r.accuracy * 100)}%`],
      ['Damage taken', String(Math.round(r.damageTaken))],
      ['Score', String(r.score)],
      ['Best score', String(save.stats.bestScore)],
    ];
    $('result-stats').innerHTML = rows.map(([a, b]) => `<tr><td>${a}</td><td>${b}</td></tr>`).join('');
    const nb = [best.score && 'SCORE', best.kills && 'KILLS', best.time && 'TIME'].filter(Boolean);
    $('result-best').textContent = nb.length ? `NEW BEST: ${nb.join(' · ')}` : '';
    this.show('result');
  }

  refreshDiagnostics(): void {
    if (this.screen === 'diag') $('diag-text').textContent = this.diagFn();
  }

  /** Copies the compact report: Clipboard API (secure contexts), fallback execCommand for old WebKit. */
  async copyDiagnostics(): Promise<boolean> {
    const text = this.diagFn();
    $('diag-text').textContent = text;
    let ok = false;
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        ok = true;
      }
    } catch {
      ok = false;
    }
    if (!ok) {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      try {
        ok = document.execCommand('copy');
      } catch {
        ok = false;
      }
      ta.remove();
    }
    $('diag-copied').textContent = ok ? 'Copied to clipboard ✓' : 'Copy failed – select the text above and copy it manually';
    return ok;
  }

  setOverlay(id: 'rotate' | 'ctxlost', on: boolean): void {
    this.el[id].classList.toggle('hidden', !on);
  }

  perf(text: string): void {
    this.el.perf.textContent = text;
  }
}
