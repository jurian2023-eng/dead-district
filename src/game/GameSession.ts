import { AUTO_AIM, ROUND, SPAWN } from '../config';
import { EventBus } from '../core/EventBus';
import { Rng } from '../core/math';
import { Player, type PlayerInput } from '../entities/Player';
import { EnemyManager } from '../entities/EnemyManager';
import { ENEMY_TYPES } from '../entities/EnemyTypes';
import type { Zombie } from '../entities/Zombie';
import { ProjectileSystem } from '../combat/ProjectileSystem';
import { SpawnDirector } from '../spawn/SpawnDirector';
import { GameStateMachine } from '../state/GameStateMachine';
import { RoundStats } from '../state/RoundStats';
import { createDistrictLayout, type WorldLayout } from '../world/WorldLayout';
import { buildCollision } from '../world/buildCollision';
import type { CollisionWorld } from '../world/CollisionWorld';
import { NavField } from '../world/NavField';

export interface SessionOptions {
  seed?: number;
  maxZombies?: number;
}

export interface RoundResult {
  survived: boolean;
  time: number;
  kills: number;
  accuracy: number;
  score: number;
  damageTaken: number;
}

/**
 * Headless gameplay simulation: owns world collision, navigation, player, enemies, projectiles,
 * spawning, statistics and the game state machine. Contains NO rendering / DOM code, so the
 * complete gameplay loop runs in unit tests (Node) exactly as in the browser.
 */
export class GameSession {
  readonly events = new EventBus();
  readonly fsm = new GameStateMachine(this.events);
  readonly layout: WorldLayout;
  readonly world: CollisionWorld;
  readonly nav: NavField;
  readonly player = new Player();
  readonly enemies: EnemyManager;
  readonly projectiles: ProjectileSystem;
  readonly director: SpawnDirector;
  readonly stats = new RoundStats();
  readonly rng: Rng;
  autoFire = false;
  autoTarget: Zombie | null = null;
  isVisible?: (x: number, z: number) => boolean;
  private navTimer = 0;
  private retargetTimer = 0;
  roundsStarted = 0;
  lastResult: RoundResult | null = null;

  constructor(opts: SessionOptions = {}) {
    this.rng = new Rng(opts.seed ?? (Date.now() & 0xffffffff));
    const r = () => this.rng.next();
    this.layout = createDistrictLayout();
    this.world = buildCollision(this.layout);
    this.nav = new NavField(this.world, 1);
    const maxZ = Math.min(opts.maxZombies ?? SPAWN.hardCap, SPAWN.hardCap);
    this.enemies = new EnemyManager(maxZ + 40, this.events, r); // + room for dying bodies
    this.projectiles = new ProjectileSystem(96, this.events, r);
    this.director = new SpawnDirector(this.nav, this.rng);
    this.director.capOverride = maxZ;
    this.events.on('zombieKilled', () => this.stats.kills++);
    this.events.on('playerHit', (e) => (this.stats.damageTaken += e.damage));
    this.fsm.transition('menu');
  }

  setMaxZombies(n: number): void {
    this.director.capOverride = Math.min(n, SPAWN.hardCap);
  }

  /** Start (or restart) a round from menu / game over / victory. */
  startRound(): boolean {
    if (!this.fsm.can('playing') || this.fsm.state === 'paused') return false;
    this.resetWorldState();
    this.roundsStarted++;
    return this.fsm.transition('playing');
  }

  private resetWorldState(): void {
    this.enemies.clear();
    this.projectiles.clear();
    this.stats.reset();
    this.director.reset();
    this.player.reset(this.layout.playerSpawn.x, this.layout.playerSpawn.z);
    this.nav.update(this.player.x, this.player.z, true);
    this.navTimer = 0;
    this.autoTarget = null;
    this.lastResult = null;
  }

  pause(): boolean {
    return this.fsm.state === 'playing' && this.fsm.transition('paused');
  }
  resume(): boolean {
    return this.fsm.state === 'paused' && this.fsm.transition('playing');
  }
  quitToMenu(): boolean {
    const ok = this.fsm.transition('menu');
    if (ok) {
      this.enemies.clear();
      this.projectiles.clear();
    }
    return ok;
  }

  get remaining(): number {
    return Math.max(0, ROUND.durationSec - this.stats.time);
  }

  /** One fixed simulation step. */
  update(dt: number, input: PlayerInput): void {
    if (this.fsm.state !== 'playing') return;
    const p = this.player;
    if (p.alive) this.stats.time += dt;

    // --- aiming (manual aim has priority over auto-aim) ---
    let aimX = input.aimX, aimZ = input.aimZ, fire = input.fire;
    const manualAim = aimX !== 0 || aimZ !== 0;
    if (this.autoFire && !(manualAim && fire)) {
      this.retargetTimer -= dt;
      if (!this.autoTarget || !this.autoTarget.alive || this.retargetTimer <= 0) {
        this.retargetTimer = 0.12;
        this.autoTarget = this.findAutoTarget();
      }
      const t = this.autoTarget;
      if (t) {
        this.autoTarget = t;
        aimX = t.x - p.x;
        aimZ = t.z - p.z;
        fire = true;
      }
    } else this.autoTarget = null;
    p.update(dt, { moveX: input.moveX, moveZ: input.moveZ, aimX, aimZ, fire }, this.world);

    // --- weapon ---
    if (p.weapon.update(dt)) {
      /* reload finished */
    }
    if (p.alive && fire && (aimX !== 0 || aimZ !== 0)) {
      const l = Math.hypot(aimX, aimZ);
      const dx = aimX / l, dz = aimZ / l;
      if (p.weapon.tryFire()) {
        const mx = p.x + dx * 0.75, mz = p.z + dz * 0.75;
        this.projectiles.fire(p.weapon.def, mx, mz, dx, dz);
        this.stats.shots++;
        p.recoil = 1;
        this.events.emit('weaponFired', { x: mx, z: mz, dirX: dx, dirZ: dz });
        if (p.weapon.reloading) this.events.emit('weaponReload', { duration: p.weapon.def.reloadTime });
      }
    }

    // --- navigation field (throttled; only recomputed when player changes cell) ---
    this.navTimer -= dt;
    if (this.navTimer <= 0) {
      this.navTimer = 0.2;
      this.nav.update(p.x, p.z);
    }

    this.enemies.update(dt, p, this.world, this.nav);
    this.enemies.rebuildHash();
    this.projectiles.update(dt, this.world, this.enemies);
    this.stats.hits = this.projectiles.hits;

    if (p.alive) {
      const res = this.director.update(dt, {
        playerX: p.x,
        playerZ: p.z,
        aliveCount: this.enemies.aliveCount,
        isVisible: this.isVisible,
        spawn: (x, z, d) => {
          const zb = this.enemies.spawn(ENEMY_TYPES.walker, x, z, d.hpMult, d.speedMult);
          if (zb) this.enemies.aliveCount++;
          return !!zb;
        },
      });
      if (res.surge) this.events.emit('waveSurge', { level: res.surge });
    }
    this.stats.peakAlive = Math.max(this.stats.peakAlive, this.enemies.aliveCount);

    // --- round end conditions ---
    if (!p.alive && p.deadTime >= ROUND.deathToGameOverSec) this.finish(false);
    else if (p.alive && this.stats.time >= ROUND.durationSec) this.finish(true);
  }

  private finish(survived: boolean): void {
    this.lastResult = {
      survived,
      time: this.stats.time,
      kills: this.stats.kills,
      accuracy: this.stats.accuracy,
      score: this.stats.score + (survived ? 2500 : 0),
      damageTaken: this.stats.damageTaken,
    };
    this.fsm.transition(survived ? 'victory' : 'gameover');
  }

  /** Nearest living zombie in range with line of sight. */
  findAutoTarget(): Zombie | null {
    const p = this.player;
    let best: Zombie | null = null, bestD = AUTO_AIM.range * AUTO_AIM.range;
    for (const zb of this.enemies.list) {
      if (!zb.alive) continue;
      const dx = zb.x - p.x, dz = zb.z - p.z;
      const d = dx * dx + dz * dz;
      if (d < bestD && this.world.hasLineOfSight(p.x, p.z, zb.x, zb.z)) {
        bestD = d;
        best = zb;
      }
    }
    return best;
  }

  /**
   * Debug/test helper: spawn `n` walkers on walkable cells in a ring around the player.
   * Used by browser performance tests (enemy count scaling) and screenshots.
   */
  debugSpawn(n: number, minR = 7, maxR = 16): number {
    let c = 0;
    for (let i = 0; i < n * 6 && c < n; i++) {
      const a = this.rng.range(0, Math.PI * 2), d = this.rng.range(minR, maxR);
      const x = this.player.x + Math.sin(a) * d, z = this.player.z + Math.cos(a) * d;
      if (!this.nav.isWalkable(x, z)) continue;
      if (this.enemies.spawn(ENEMY_TYPES.walker, x, z)) {
        this.enemies.aliveCount++;
        c++;
      }
    }
    return c;
  }

  /** Debug/test helper: force player death. */
  debugKillPlayer(): void {
    this.player.invuln = 0;
    if (this.player.takeDamage(99999)) this.events.emit('playerDied', {});
  }
}
