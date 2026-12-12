import type { RoundResult } from '../game/GameSession';
import type { Settings, SaveData } from '../save/SaveSystem';
import type { VirtualJoystick } from '../input/VirtualJoystick';
import type { UpgradeDef } from '../progression/Upgrades';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export type ScreenId = 'menu' | 'pause' | 'settings' | 'result' | 'diag' | 'levelup' | null;

export interface HudData {
  hp: number;
  maxHp: number;
  remaining: number;
  kills: number;
  ammo: number;
  reserve: number; // Infinity = unlimited
  magSize: number;
  reloading: boolean;
  reloadProgress: number;
  surge: number;
  level: number;
  xpProgress: number;
  weaponName: string;
  special: boolean;
  nextWeapon: string; // '' = no second weapon
  boostDmg: number;
  boostSpeed: number;
  phase: 'survival' | 'bossIntro' | 'boss' | 'bossDown';
  bossHp: number; // 0..1, <0 = hidden
  bossEnraged: boolean;
}

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface UICallbacks {
  start(): void;
  resume(): void;
  pause(): void;
  quit(): void;
  retry(): void;
  toggleAuto(): void;
  swap(): void;
  chooseCard(index: number): void;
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
    lvl: $('lvl'),
    xpFill: $('xp-fill'),
    boostDmg: $('boost-dmg'),
    boostSpeed: $('boost-speed'),
    bossbar: $('bossbar'),
    bossFill: $('boss-fill'),
    weaponBtn: $('btn-weapon'),
    weaponName: $('weapon-name'),
    reserve: $('reserve'),
    weaponNext: $('weapon-next'),
    cards: $('cards'),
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
    click('btn-weapon', () => cb.swap());
    // HUD buttons must not start joysticks / fire
    for (const id of ['btn-pause', 'btn-auto', 'btn-weapon', 'levelup']) $(id).addEventListener('pointerdown', (e) => e.stopPropagation());
    // upgrade cards: chosen on click (= pointer released on the card), never on a stray press
    this.el.cards.addEventListener('click', (e) => {
      e.stopPropagation();
      const card = (e.target as Element).closest<HTMLElement>('.card');
      if (card && this.screen === 'levelup') cb.chooseCard(Number(card.dataset.i));
    });
    $<HTMLSelectElement>('set-quality').addEventListener('change', (e) => cb.settingsChanged({ quality: (e.target as HTMLSelectElement).value as Settings['quality'] }));
    $<HTMLInputElement>('set-autofire').addEventListener('change', (e) => cb.settingsChanged({ autoFire: (e.target as HTMLInputElement).checked }));
    $<HTMLInputElement>('set-sound').addEventListener('change', (e) => cb.settingsChanged({ sound: (e.target as HTMLInputElement).checked }));
    $<HTMLInputElement>('set-fps').addEventListener('change', (e) => cb.settingsChanged({ showFps: (e.target as HTMLInputElement).checked }));
    $('version').textContent = `v${version} · technical prototype`;
    const touch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    $('controls-hint').innerHTML = touch
      ? 'Left thumb: move · Right thumb: aim &amp; fire · AUTO: auto-aim fire'
      : 'WASD: move · Mouse: aim · Left click: fire · R: reload · Q / wheel: switch weapon · 1-3: pick upgrade · P/Esc: pause · F3: perf';
  }

  get current(): ScreenId {
    return this.screen;
  }

  show(id: ScreenId): void {
    for (const s of ['menu', 'pause', 'settings', 'result', 'diag', 'levelup']) $(s).classList.toggle('hidden', s !== id);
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
    $('best').textContent = s.runs
      ? `Best: score ${s.bestScore} · ${s.bestKills} kills · level ${s.bestLevel} · Butcher kills ${s.bossKills} · runs ${s.runs}`
      : '';
  }

  private set(key: string, el: HTMLElement, v: string | number): void {
    if (this.last[key] === v) return;
    this.last[key] = v;
    el.textContent = String(v);
  }

  updateHud(d: HudData): void {
    const hpPct = Math.max(0, d.hp / d.maxHp);
    if (this.last.hp !== hpPct) {
      this.el.hpFill.style.transform = `scaleX(${hpPct})`;
      this.last.hp = hpPct;
    }
    this.set('hpt', this.el.hpText, Math.ceil(d.hp));
    this.set('timer', this.el.timer, fmtTime(d.remaining));
    this.set('kills', this.el.kills, d.kills);
    this.set('ammo', this.el.ammo, d.reloading ? 'RELOAD' : d.ammo);
    this.set('reserve', this.el.reserve, Number.isFinite(d.reserve) ? `/ ${d.reserve}` : '/ ∞');
    this.set('wname', this.el.weaponName, d.weaponName.toUpperCase());
    this.set('wnext', this.el.weaponNext, d.nextWeapon ? `⇄ ${d.nextWeapon.toUpperCase()}` : '');
    this.toggle('wspecial', this.el.weaponBtn, 'special', d.special);
    this.toggle('wlow', this.el.weaponBtn, 'low', !d.reloading && d.ammo <= Math.max(1, Math.floor(d.magSize * 0.25)));
    const label = d.phase === 'boss' ? 'BOSS FIGHT' : d.phase === 'bossIntro' ? 'BOSS INCOMING' : d.phase === 'bossDown' ? 'BOSS DOWN' : d.surge > 0 ? `SURGE ${d.surge}` : 'SURVIVE';
    this.set('wave', this.el.wave, label);
    this.el.reload.classList.toggle('on', d.reloading);
    if (d.reloading) this.el.reloadFill.style.width = `${Math.round(d.reloadProgress * 100)}%`;
    // progression
    if (this.last.level !== undefined && d.level > (this.last.level as number)) {
      this.el.lvl.classList.remove('pulse');
      void this.el.lvl.offsetWidth; // restart animation
      this.el.lvl.classList.add('pulse');
    }
    this.set('level', this.el.lvl, d.level);
    const xp = Math.round(d.xpProgress * 100) / 100;
    if (this.last.xp !== xp) {
      this.el.xpFill.style.transform = `scaleX(${xp})`;
      this.last.xp = xp;
    }
    this.toggle('bd', this.el.boostDmg, 'hidden', d.boostDmg <= 0);
    this.toggle('bs', this.el.boostSpeed, 'hidden', d.boostSpeed <= 0);
    if (d.boostDmg > 0) this.set('bdt', this.el.boostDmg.lastElementChild as HTMLElement, Math.ceil(d.boostDmg));
    if (d.boostSpeed > 0) this.set('bst', this.el.boostSpeed.lastElementChild as HTMLElement, Math.ceil(d.boostSpeed));
    // boss
    this.toggle('bossbar', this.el.bossbar, 'hidden', d.bossHp < 0);
    if (d.bossHp >= 0) {
      const b = Math.round(d.bossHp * 200) / 200;
      if (this.last.boss !== b) {
        this.el.bossFill.style.transform = `scaleX(${b})`;
        this.last.boss = b;
      }
      this.toggle('rage', this.el.bossbar, 'enraged', d.bossEnraged);
    }
  }

  private toggle(key: string, el: HTMLElement, cls: string, on: boolean): void {
    const v = on ? 1 : 0;
    if (this.last[key] === v) return;
    this.last[key] = v;
    el.classList.toggle(cls, on);
  }

  /** Clears cached HUD values (new round). */
  resetHud(): void {
    this.last = {};
  }

  /** Level-up offer: three (or fewer) upgrade cards. */
  showLevelUp(choices: readonly UpgradeDef[], levels: Readonly<Record<string, number>>, level: number, pending: number): void {
    $('lu-level').textContent = String(level);
    $('lu-sub').textContent = pending > 1 ? `Choose an upgrade · ${pending - 1} more to pick` : 'Choose an upgrade';
    this.el.cards.innerHTML = choices
      .map((u, i) => {
        const cur = levels[u.id] ?? 0;
        const max = Number.isFinite(u.maxLevel) ? u.maxLevel : 0;
        const pips = max ? `<div class="pips">${Array.from({ length: max }, (_, k) => `<i class="pip${k <= cur ? ' on' : ''}"></i>`).join('')}</div>` : '';
        const lv = max ? `LV ${cur + 1}/${max}` : 'ALWAYS';
        return `<button class="card ${u.rarity}" data-i="${i}" data-id="${u.id}"><span class="key">${i + 1}</span><span class="rar">${u.rarity.toUpperCase()} · ${lv}</span><span class="nm">${esc(u.name)}</span><span class="ds">${esc(u.desc)}</span>${pips}</button>`;
      })
      .join('');
    this.show('levelup');
  }

  hurt(): void {
    this.vignette = 1;
  }

  toast(msg: string, ms = 1800, kind: '' | 'boss' | 'loot' | 'level' = ''): void {
    this.el.toast.textContent = msg;
    this.el.toast.className = kind;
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
    const title = $('result-title');
    title.textContent = r.outcome === 'victory' ? 'DISTRICT CLEARED' : r.outcome === 'timeout' ? 'THE BUTCHER PREVAILS' : 'YOU DIED';
    title.classList.toggle('win', r.outcome === 'victory');
    $('result-sub').textContent = r.outcome === 'victory' ? 'The Butcher is dead.' : r.outcome === 'timeout' ? 'Out of time – the boss fight was lost.' : '';
    const kt = r.killsByType;
    const byType = [['walker', 'Walkers'], ['runner', 'Runners'], ['brute', 'Brutes']]
      .filter(([k]) => kt[k])
      .map(([k, n]) => `${n} ${kt[k]}`)
      .join(' · ');
    const rows: [string, string][] = [
      ['Time survived', fmtTime(r.time)],
      ['Level', `${r.level} (${r.xpTotal} XP)`],
      ['Kills', `${r.kills}${byType ? ` — ${byType}` : ''}`],
      ['Boss defeated', r.bossDefeated ? 'YES' : 'no'],
      ['Weapons used', r.weaponsUsed.join(', ') || '—'],
      ['Accuracy', `${Math.round(r.accuracy * 100)}%`],
      ['Damage taken', String(Math.round(r.damageTaken))],
      ['Score', String(r.score)],
      ['Best score', String(save.stats.bestScore)],
    ];
    $('result-stats').innerHTML = rows.map(([a, b]) => `<tr><td>${a}</td><td>${esc(b)}</td></tr>`).join('');
    $('result-upgrades').innerHTML = r.upgrades.length
      ? r.upgrades.map(([n, c]) => `<span class="chip">${esc(n)}${c > 1 ? ` ×${c}` : ''}</span>`).join('')
      : '<span class="chip">no upgrades chosen</span>';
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
