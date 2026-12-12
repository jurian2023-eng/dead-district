import * as THREE from 'three';
import { VERSION } from '../config';
import { GameLoop } from '../core/GameLoop';
import { GameSession } from './GameSession';
import { Renderer } from '../render/Renderer';
import { CameraRig } from '../render/CameraRig';
import { MaterialLibrary } from '../render/materials';
import { OcclusionController, occlusionUniforms } from '../render/Occlusion';
import { CityBuilder } from '../world/CityBuilder';
import { PlayerView } from '../render/PlayerView';
import { ZombieRenderer } from '../render/ZombieRenderer';
import { Effects } from '../render/Effects';
import { BossView } from '../render/BossView';
import { PickupRenderer, ITEM_COLOR } from '../render/PickupRenderer';
import { WEAPONS, type WeaponId } from '../combat/Weapons';
import { LOOT, type ItemKind } from '../loot/Pickups';
import { BOSS } from '../entities/EnemyTypes';
import { InputManager } from '../input/InputManager';
import { UIManager } from '../ui/UIManager';
import { AudioSystem } from '../audio/AudioSystem';
import { SaveSystem, browserStorage, type Settings } from '../save/SaveSystem';
import { PerfMonitor } from '../perf/PerfMonitor';
import { currentDeviceHints, detectQuality, resolveQuality, type QualityProfile } from '../render/Quality';
import { formatDiagnostics } from '../perf/Diagnostics';
import type { PlayerInput } from '../entities/Player';

/**
 * Browser composition root: wires the headless GameSession to rendering, input, UI,
 * audio, persistence and performance monitoring. Systems only talk via the session/event bus.
 */
export class Game {
  readonly session: GameSession;
  readonly renderer: Renderer;
  readonly scene = new THREE.Scene();
  readonly rig: CameraRig;
  readonly input = new InputManager();
  readonly ui: UIManager;
  readonly audio = new AudioSystem();
  readonly save = new SaveSystem(browserStorage());
  readonly perf = new PerfMonitor();
  readonly loop: GameLoop;
  quality: QualityProfile;
  private lib: MaterialLibrary;
  private playerView: PlayerView;
  private zombies: ZombieRenderer;
  private effects: Effects;
  private bossView: BossView;
  private pickupView: PickupRenderer;
  /** short window after closing the upgrade menu in which held fire input is ignored */
  private fireBlock = 0;
  private moon: THREE.DirectionalLight;
  private time = 0;
  private aim = { x: 0, z: -1 };
  private perfTimer = 0;
  /** Visual building fade (Phase 01.2); never touches collision/navigation. */
  readonly occlusion: OcclusionController;
  private surge = 0;
  frames = 0;

  constructor(container: HTMLElement) {
    const settings = this.save.data.settings;
    this.quality = resolveQuality(settings.quality, currentDeviceHints());
    // fixed seed via ?seed=N – only in the dev server and the e2e build (normal rounds are random)
    const seedParam = import.meta.env.DEV || import.meta.env.VITE_DD_DEBUG === 'true' ? new URLSearchParams(location.search).get('seed') : null;
    const seed = seedParam !== null && /^\d+$/.test(seedParam) ? Number(seedParam) : undefined;
    this.session = new GameSession({ maxZombies: this.quality.maxZombies, seed });
    this.session.autoFire = settings.autoFire;
    this.renderer = new Renderer(container, this.quality);
    this.rig = new CameraRig(this.renderer.width / this.renderer.height);
    this.lib = new MaterialLibrary(this.quality.level);

    // --- scene & atmosphere ---
    const fogColor = new THREE.Color(0x0b1016);
    this.scene.background = fogColor;
    this.scene.fog = new THREE.FogExp2(fogColor, 0.015);
    this.scene.add(new THREE.HemisphereLight(0x7a92bc, 0x30261c, 2.3));
    this.moon = new THREE.DirectionalLight(0xa8bce8, 2.1);
    this.moon.shadow.camera.left = this.moon.shadow.camera.bottom = -30;
    this.moon.shadow.camera.right = this.moon.shadow.camera.top = 30;
    this.moon.shadow.camera.near = 1;
    this.moon.shadow.camera.far = 120;
    this.moon.shadow.bias = -0.0006;
    this.moon.shadow.normalBias = 0.03;
    this.scene.add(this.moon, this.moon.target);
    this.applyShadowQuality();

    const city = new CityBuilder(this.lib, this.session.layout);
    this.scene.add(city.build());
    this.occlusion = new OcclusionController(city.occluders, undefined, occlusionUniforms.uOccFade.value);
    this.playerView = new PlayerView(this.lib, this.quality);
    this.scene.add(this.playerView.root);
    this.zombies = new ZombieRenderer(this.session.enemies.pool.max, this.lib, this.quality.zombieShadows);
    this.scene.add(this.zombies.group);
    this.effects = new Effects(this.quality.particles, this.lib);
    this.scene.add(this.effects.group);
    this.bossView = new BossView(this.lib);
    this.scene.add(this.bossView.root, this.bossView.telegraphs);
    this.pickupView = new PickupRenderer(LOOT.maxXpOrbs, this.lib.poolTex);
    this.scene.add(this.pickupView.group);

    this.session.isVisible = (x, z) => this.rig.isVisible(x, z);
    this.wireEvents();

    // --- UI ---
    this.ui = new UIManager(
      {
        start: () => this.startRound(),
        retry: () => this.startRound(),
        resume: () => this.resume(),
        pause: () => this.pause(),
        quit: () => this.quitToMenu(),
        toggleAuto: () => this.applySettings({ autoFire: !this.session.autoFire }),
        swap: () => this.swapWeapon(),
        chooseCard: (i) => this.chooseCard(i),
        settingsChanged: (s) => this.applySettings(s),
        diagnostics: () => this.diagnostics(),
      },
      VERSION,
    );
    this.ui.applySettings(settings);
    this.ui.setBest(this.save.data);
    this.audio.setEnabled(settings.sound);

    // --- input ---
    this.input.attach(this.renderer.canvas.parentElement!.parentElement!);
    this.input.setViewportWidth(this.renderer.width);
    this.input.onAction = (a) => {
      if (a === 'pause') this.session.fsm.state === 'paused' ? this.resume() : this.pause();
      else if (a === 'reload') this.session.fsm.state === 'playing' && this.session.player.weapon.startReload() && this.audio.reload();
      else if (a === 'swap') this.swapWeapon();
      else if (a === 'card1' || a === 'card2' || a === 'card3') this.chooseCard(Number(a.slice(4)) - 1);
      else if (a === 'debug') this.applySettings({ showFps: !this.save.data.settings.showFps });
      else if (a === 'confirm' && this.session.fsm.is('menu', 'gameover', 'victory') && this.ui.current !== 'settings') this.startRound();
    };
    // Audio unlock: iOS Safari only honours touchend/click as "user activation" for audio.
    for (const ev of ['pointerdown', 'touchend', 'click', 'keydown']) window.addEventListener(ev, () => this.audio.unlock(), { capture: true });

    // --- platform lifecycle ---
    this.renderer.onResize = (w, h) => {
      this.rig.setAspect(w / h);
      this.rig.setViewport(w, h);
      this.input.setViewportWidth(w);
      this.checkOrientation();
    };
    this.renderer.onResize(this.renderer.width, this.renderer.height);
    this.renderer.onContextLost = () => {
      this.pause();
      this.ui.setOverlay('ctxlost', true);
    };
    this.renderer.onContextRestored = () => {
      this.ui.setOverlay('ctxlost', false);
      this.applyShadowQuality();
    };
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) {
        this.pause();
        this.audio.suspend();
        this.loop.stop();
      } else {
        this.audio.resume();
        this.loop.resetClock();
        this.loop.start();
      }
    });
    window.addEventListener('pagehide', () => this.pause());

    this.rig.snapTo(this.session.player.x, this.session.player.z);
    this.loop = new GameLoop({ update: (dt) => this.update(dt), render: (a, fdt) => this.render(a, fdt) }, 60);
    this.ui.show('menu');
    this.ui.hideLoading();
    this.loop.start();
  }

  private wireEvents(): void {
    const ev = this.session.events;
    ev.on('weaponFired', (e) => {
      const id = (e.weapon ?? 'sidearm') as WeaponId;
      this.playerView.fireFlash();
      this.effects.muzzle(e.x, e.z, id === 'breacher' ? 1.7 : id === 'viper' ? 0.6 : 1);
      this.rig.addShake(WEAPONS[id].shake);
      this.audio.shot(id);
    });
    ev.on('weaponReload', () => this.audio.reload());
    ev.on('zombieHit', (e) => {
      const boss = e.kind === 'butcher';
      this.effects.blood(e.x, e.z, e.dirX, e.dirZ, e.killed);
      if (boss) this.effects.burst(e.x, 2.2, e.z, e.dirX, e.dirZ, 5, 0x6a0a06, 4, 0.12);
      if (e.crit) this.effects.burst(e.x, 1.4, e.z, e.dirX, e.dirZ, 4, 0xffe070, 4, 0.05);
      if (e.killed) this.audio.kill();
      else this.audio.hit();
    });
    ev.on('zombieAttack', (e) => {
      if (e.kind !== 'brute') return;
      this.audio.bruteSmash();
      this.effects.ring(e.x, e.z, 1.9, 0xff5030, 0.35);
      this.rig.addShake(0.22);
    });
    ev.on('bulletImpact', (e) => this.effects.sparks(e.x, e.z));
    ev.on('playerHit', () => {
      this.ui.hurt();
      this.rig.addShake(0.45);
      this.audio.hurt();
      if (navigator.vibrate) try { navigator.vibrate(40); } catch { /* ignore */ }
    });
    ev.on('playerDied', () => this.rig.addShake(0.8));
    ev.on('waveSurge', (e) => {
      this.surge = e.level;
      this.ui.toast(`SURGE ${e.level} – THEY'RE COMING`);
      this.audio.surge();
    });
    // --- progression & loot ---
    ev.on('xpCollected', () => this.audio.xp());
    ev.on('levelUp', () => this.showLevelUp());
    ev.on('pickupCollected', (e) => {
      const col = ITEM_COLOR[e.kind as ItemKind] ?? '#ffffff';
      this.effects.ring(e.x, e.z, 1.5, parseInt(col.slice(1), 16), 0.4);
      this.audio.pickup(e.kind);
      if (e.kind === 'dmg') this.ui.toast(`DAMAGE ×${LOOT.dmgBoost.mult} · ${LOOT.dmgBoost.sec}s`, 1400, 'loot');
      else if (e.kind === 'speed') this.ui.toast(`SPEED BOOST · ${LOOT.speedBoost.sec}s`, 1400, 'loot');
      else if (e.kind === 'ammo') this.ui.toast(`+${e.amount} AMMO`, 1200, 'loot');
      else if (e.kind === 'heal_s' || e.kind === 'heal_l') this.ui.toast(`+${Math.round(e.amount)} HP`, 1000, 'loot');
    });
    ev.on('weaponPickedUp', (e) => this.ui.toast(e.isNew ? `${WEAPONS[e.id as WeaponId].name.toUpperCase()} ACQUIRED` : `${WEAPONS[e.id as WeaponId].name.toUpperCase()} AMMO`, 1600, 'loot'));
    ev.on('weaponEmpty', (e) => {
      this.ui.toast(`${WEAPONS[e.id as WeaponId].name.toUpperCase()} EMPTY`, 1300, 'loot');
      this.audio.click();
    });
    ev.on('weaponSwitched', () => this.audio.click());
    ev.on('supplyDrop', () => this.ui.toast('SUPPLY DROP NEARBY', 2000, 'loot'));
    // --- boss ---
    ev.on('bossIncoming', () => {
      this.ui.toast('THE BUTCHER IS COMING', BOSS.introSec * 1000, 'boss');
      this.audio.bossIncoming();
      this.rig.addShake(0.3);
    });
    ev.on('bossSpawned', (e) => {
      this.effects.ring(e.x, e.z, 6, 0xff3020, 0.8);
      this.effects.burst(e.x, 0.4, e.z, 0, 1, 24, 0x4a4038, 5, 0.12);
    });
    ev.on('bossTelegraph', (e) => this.audio.bossTelegraph(e.kind));
    ev.on('bossSlam', (e) => {
      if (e.radius > 0) {
        this.effects.ring(e.x, e.z, e.radius, 0xffa060, 0.5);
        this.effects.burst(e.x, 0.3, e.z, 0, 1, 26, 0x5a5048, 7, 0.12);
        this.rig.addShake(0.7);
        this.audio.bossSlam();
      } else {
        // end of a charge (wall impact / out of breath)
        this.effects.burst(e.x, 0.3, e.z, 0, 1, 12, 0x5a5048, 4, 0.1);
        this.rig.addShake(0.3);
        this.audio.bruteSmash();
      }
    });
    ev.on('bossRoar', (e) => {
      this.audio.bossRoar();
      this.rig.addShake(0.45);
      this.effects.ring(e.x, e.z, 7, 0xff3020, 0.7);
    });
    ev.on('bossDefeated', (e) => {
      this.audio.bossDeath();
      this.rig.addShake(1.0);
      for (let i = 0; i < 4; i++) this.effects.blood(e.x + Math.sin(i * 1.6) * 0.8, e.z + Math.cos(i * 1.6) * 0.8, Math.sin(i * 1.6), Math.cos(i * 1.6), true);
      this.effects.ring(e.x, e.z, 8, 0xe8c46a, 1.0);
      this.ui.toast('THE BUTCHER IS DEAD', 2400, 'boss');
    });
    ev.on('stateChanged', (e) => {
      if (e.to === 'gameover' || e.to === 'victory') this.onRoundEnd();
      if (e.to === 'levelup') {
        // freeze input: nothing typed / touched in the menu may move or shoot
        this.input.releaseAll();
        this.input.enabled = false;
      } else if (e.from === 'levelup' && e.to === 'playing') {
        this.input.releaseAll();
        this.input.enabled = true;
        this.fireBlock = 0.3;
        this.ui.show(null);
        this.loop.resetClock();
      }
    });
  }

  private showLevelUp(): void {
    const s = this.session;
    this.audio.levelUp();
    this.ui.showLevelUp(s.choices, s.upgradeLevels, s.xp.level - s.xp.pending + 1, s.xp.pending);
  }

  /** Picks upgrade card `i` of the current level-up offer (touch, mouse or keys 1-3). */
  chooseCard(i: number): void {
    if (this.session.fsm.state !== 'levelup') return;
    if (this.session.chooseUpgrade(i)) this.audio.click();
  }

  swapWeapon(): void {
    this.session.switchWeapon();
  }

  private applyShadowQuality(): void {
    const q = this.quality;
    this.moon.castShadow = q.shadows;
    this.moon.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
    this.moon.shadow.map?.dispose();
    this.moon.shadow.map = null as unknown as THREE.WebGLRenderTarget;
  }

  applySettings(patch: Partial<Settings>): void {
    this.save.updateSettings(patch);
    const s = this.save.data.settings;
    if (patch.quality) {
      this.quality = resolveQuality(s.quality, currentDeviceHints());
      this.renderer.applyQuality(this.quality);
      this.applyShadowQuality();
      this.playerView.setQuality(this.quality);
      this.zombies.setShadows(this.quality.zombieShadows);
      this.session.setMaxZombies(this.quality.maxZombies);
      this.scene.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material | undefined;
        if (m) m.needsUpdate = true;
      });
      this.perf.renderScale = 1;
      this.renderer.setRenderScale(1);
    }
    this.session.autoFire = s.autoFire;
    this.audio.setEnabled(s.sound);
    this.ui.applySettings(s);
  }

  private checkOrientation(): void {
    const touch = currentDeviceHints().touch;
    const portrait = this.renderer.height > this.renderer.width;
    const show = touch && portrait;
    this.ui.setOverlay('rotate', show);
    if (show) this.pause();
  }

  startRound(): void {
    if (!this.session.startRound()) return;
    this.surge = 0;
    this.fireBlock = 0;
    this.ui.resetHud();
    this.effects.clear();
    this.occlusion.reset();
    this.input.releaseAll();
    this.input.enabled = true;
    this.ui.show(null);
    this.ui.setHudVisible(true, this.input.device === 'touch' || currentDeviceHints().touch);
    this.rig.snapTo(this.session.player.x, this.session.player.z);
    this.perf.reset();
    this.tryFullscreen();
  }

  private tryFullscreen(): void {
    if (!currentDeviceHints().touch) return;
    const el = document.documentElement as HTMLElement & { webkitRequestFullscreen?: () => void };
    try {
      if (!document.fullscreenElement && el.requestFullscreen) {
        el.requestFullscreen({ navigationUI: 'hide' })
          .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
          .catch(() => undefined);
      }
    } catch {
      /* iOS Safari: no element fullscreen on iPhone – ignored */
    }
  }

  pause(): void {
    if (this.session.pause()) {
      this.input.releaseAll();
      this.ui.show('pause');
    }
  }

  resume(): void {
    if (this.renderer.contextLost) return;
    if (this.session.resume()) {
      this.ui.show(null);
      this.input.releaseAll();
      this.loop.resetClock();
    }
  }

  quitToMenu(): void {
    if (this.session.quitToMenu()) {
      this.input.enabled = false;
      this.ui.setHudVisible(false, false);
      this.ui.setBest(this.save.data);
      this.ui.show('menu');
      this.effects.clear();
    }
  }

  private onRoundEnd(): void {
    const r = this.session.lastResult!;
    const best = this.save.recordRun(r);
    this.input.enabled = false;
    this.input.releaseAll();
    this.ui.setHudVisible(false, false);
    this.ui.showResult(r, best, this.save.data);
    this.ui.setBest(this.save.data);
  }

  /** Collect input for one simulation step. */
  private gatherInput(): PlayerInput {
    const p = this.session.player;
    const mv = this.input.move();
    let aimX = 0, aimZ = 0, fire = false;
    if (this.input.device === 'touch') {
      const a = this.input.touchAim();
      aimX = a.x;
      aimZ = a.z;
      fire = a.fire;
    } else if (this.input.hasMouse) {
      const hit = this.rig.screenToGround(this.input.mouseX, this.input.mouseY, this.renderer.width, this.renderer.height, 1.2);
      if (hit) {
        aimX = hit.x - p.x;
        aimZ = hit.z - p.z;
        const l = Math.hypot(aimX, aimZ);
        if (l < 0.3) aimX = aimZ = 0;
      }
      fire = this.input.mouseDown || this.input.keys.has('Space');
    }
    if (this.fireBlock > 0) fire = false;
    return { moveX: mv.x, moveZ: mv.z, aimX, aimZ, fire };
  }

  private update(dt: number): void {
    if (this.session.fsm.state !== 'playing') return;
    if (this.fireBlock > 0) this.fireBlock -= dt;
    this.session.update(dt, this.gatherInput());
  }

  private render(alpha: number, frameDt: number): void {
    this.frames++;
    this.time += frameDt;
    const s = this.session;
    const p = s.player;
    const playing = s.fsm.state === 'playing';
    const a = playing ? alpha : 1;

    // camera look-ahead follows facing direction
    this.aim.x += (Math.sin(p.yaw) - this.aim.x) * Math.min(1, frameDt * 3);
    this.aim.z += (Math.cos(p.yaw) - this.aim.z) * Math.min(1, frameDt * 3);
    const px = p.px + (p.x - p.px) * a, pz = p.pz + (p.z - p.pz) * a;
    if (s.fsm.state === 'menu') {
      // slow cinematic drift in the menu
      this.rig.update(frameDt, Math.sin(this.time * 0.08) * 6, Math.cos(this.time * 0.06) * 4, 0, 0);
    } else this.rig.update(playing ? frameDt : 0, px, pz, this.aim.x, this.aim.z);

    // moon shadow camera follows the action (texel-snapped to avoid shimmering)
    const snap = 60 / this.quality.shadowMapSize;
    const cx = Math.round(px / snap) * snap, cz = Math.round(pz / snap) * snap;
    this.moon.position.set(cx - 25, 55, cz + 18);
    this.moon.target.position.set(cx, 0, cz);
    this.moon.target.updateMatrixWorld();

    this.playerView.update(p, a, playing ? frameDt : 0);
    this.zombies.update(s.enemies.list, a, this.time);
    this.effects.update(playing ? frameDt : 0, s.projectiles.pool.active);
    this.bossView.update(s.boss, a, this.time);
    this.pickupView.update(s.pickups.list, this.time, this.rig.camera);
    this.animateWorld();

    // hide buildings that block the play area around the player (purely visual)
    if (s.fsm.state === 'menu') this.occlusion.update(frameDt, this.rig.camera.position, this.rig.focus.x, this.rig.focus.z);
    else this.occlusion.update(frameDt, this.rig.camera.position, px, pz, s.enemies.list);

    if (playing || s.fsm.state === 'levelup') {
      const w = p.weapon;
      const other = p.slot === 0 ? (p.special && !p.special.empty ? p.special : null) : p.sidearm;
      const boss = s.boss;
      this.ui.updateHud({
        hp: p.hp,
        maxHp: p.maxHp,
        remaining: s.remaining,
        kills: s.stats.kills,
        ammo: w.ammo,
        reserve: w.unlimited ? Infinity : w.reserve,
        magSize: w.magSize,
        reloading: w.reloading,
        reloadProgress: w.reloadProgress,
        surge: this.surge,
        level: s.xp.level - (s.fsm.state === 'levelup' ? s.xp.pending - 1 : 0),
        xpProgress: s.xp.progress,
        weaponName: w.def.name,
        special: p.slot === 1,
        nextWeapon: other ? other.def.name : '',
        boostDmg: p.boosts.dmg,
        boostSpeed: p.boosts.speed,
        phase: s.phase,
        bossHp: boss && (s.phase === 'boss' || s.phase === 'bossDown') ? Math.max(0, boss.hp / boss.maxHp) : -1,
        bossEnraged: !!boss && boss.hp < boss.maxHp * BOSS.enrage,
      });
    }
    if (playing) {
      this.ui.sticks(this.input.left, this.input.right, this.renderer.width, this.renderer.height);
      // ambient groans from the nearest zombie
      if (Math.random() < frameDt * 0.5 && s.enemies.list.length) {
        const zb = s.enemies.list[Math.floor(Math.random() * s.enemies.list.length)];
        this.audio.groan(Math.hypot(zb.x - p.x, zb.z - p.z));
      }
    }
    this.ui.frame(frameDt, playing && p.hp / p.maxHp < 0.3);

    this.renderer.render(this.scene, this.rig.camera);

    // performance monitoring + adaptive resolution
    this.perf.addFrame(frameDt);
    if (this.perf.dirty) {
      this.perf.dirty = false;
      this.renderer.setRenderScale(this.perf.renderScale);
    }
    this.perfTimer -= frameDt;
    if (this.perfTimer <= 0 && this.ui.current === 'diag') {
      this.perfTimer = 0.5;
      this.ui.refreshDiagnostics();
    }
    if (this.save.data.settings.showFps && this.perfTimer <= 0) {
      this.perfTimer = 0.5;
      const info = this.renderer.gl.info;
      this.ui.perf(
        `FPS ${this.perf.fps.toFixed(0)}  avg ${this.perf.avgFrameMs.toFixed(1)}ms  p95 ${this.perf.p95FrameMs.toFixed(1)}ms\n` +
          `draw ${info.render.calls}  tris ${(info.render.triangles / 1000).toFixed(0)}k  scale ${this.perf.renderScale.toFixed(2)}  pr ${this.renderer.pixelRatio.toFixed(2)}\n` +
          `zombies ${s.enemies.aliveCount}/${s.enemies.list.length}  orbs ${s.pickups.xpCount} items ${s.pickups.itemCount}  quality ${this.quality.level}`,
      );
    }
  }

  /** Local-only diagnostics report (shown in Settings → Diagnostics, copyable). */
  diagnostics(): string {
    const gl = this.renderer.gl.getContext();
    let gpu = 'unknown';
    try {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      gpu = String(gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    } catch {
      /* ignore */
    }
    const h = currentDeviceHints();
    const info = this.renderer.gl.info.render;
    const s = this.session;
    return formatDiagnostics({
      version: VERSION,
      state: s.fsm.state,
      fpsNow: this.perf.lastFrameMs ? 1000 / this.perf.lastFrameMs : 0,
      fpsAvg: this.perf.fps,
      frameAvgMs: this.perf.avgFrameMs,
      frameP95Ms: this.perf.p95FrameMs,
      drawCalls: info.calls,
      triangles: info.triangles,
      zombiesAlive: s.enemies.aliveCount,
      zombiesTotal: s.enemies.list.length,
      occludersHidden: this.occlusion.hiddenCount,
      game: { phase: s.phase, level: s.xp.level, xpOrbs: s.pickups.xpCount, items: s.pickups.itemCount, weapon: s.player.weapon.def.name },
      quality: this.quality.level,
      qualitySetting: this.save.data.settings.quality,
      autoReason: `auto → ${detectQuality(h)} (touch ${h.touch ? 'yes' : 'no'}, ${h.cores} cores, mem ${h.memoryGb ?? '?'} GB)`,
      renderScale: this.perf.renderScale,
      pixelRatio: this.renderer.pixelRatio,
      cssW: this.renderer.width,
      cssH: this.renderer.height,
      bufferW: gl.drawingBufferWidth,
      bufferH: gl.drawingBufferHeight,
      dpr: window.devicePixelRatio || 1,
      screenW: screen.width,
      screenH: screen.height,
      webgl: typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext ? 'WebGL 2' : 'WebGL 1',
      gpu,
      maxTexture: gl.getParameter(gl.MAX_TEXTURE_SIZE) as number,
      cores: h.cores,
      memoryGb: h.memoryGb,
      touch: h.touch,
      audio: this.audio.state,
      storage: this.save.available,
      userAgent: navigator.userAgent,
    });
  }

  /** Flickering street lamps + police light bars. */
  private animateWorld(): void {
    const t = this.time;
    const flick = Math.sin(t * 23) * Math.sin(t * 7.3) > 0.15 || Math.sin(t * 1.7) > 0.6 ? 1 : 0.08;
    this.lib.lampFlicker.color.setRGB(flick, flick * 0.85, flick * 0.63);
    this.lib.poolFlicker.opacity = 0.62 * flick;
    const ph = Math.floor(t * 3) % 2;
    this.lib.policeRed.color.setRGB(ph ? 1 : 0.15, 0.05, 0.05);
    this.lib.policeBlue.color.setRGB(0.05, 0.1, ph ? 0.15 : 1);
  }
}
