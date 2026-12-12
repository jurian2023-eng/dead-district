import { ROUND, SPAWN } from '../config';
import { EventBus } from '../core/EventBus';
import { Rng } from '../core/math';
import { Player, type PlayerInput } from '../entities/Player';
import { EnemyManager } from '../entities/EnemyManager';
import { BOSS, ENEMY_TYPES, type EnemyKind } from '../entities/EnemyTypes';
import type { Zombie } from '../entities/Zombie';
import { ProjectileSystem, type ShotMods } from '../combat/ProjectileSystem';
import { WEAPONS } from '../combat/Weapons';
import { SpawnDirector } from '../spawn/SpawnDirector';
import { GameStateMachine } from '../state/GameStateMachine';
import { RoundStats } from '../state/RoundStats';
import { createDistrictLayout, type WorldLayout } from '../world/WorldLayout';
import { buildCollision } from '../world/buildCollision';
import type { CollisionWorld } from '../world/CollisionWorld';
import { NavField } from '../world/NavField';
import { XpState } from '../progression/Xp';
import { computeMods, rollChoices, UPGRADE_BY_ID, FALLBACK_UPGRADE, type UpgradeDef } from '../progression/Upgrades';
import { LOOT, PickupSystem, WEAPON_PICKUP, randomWeaponPickup, rollLoot, findWalkable, type Pickup } from '../loot/Pickups';

export interface SessionOptions {
  seed?: number;
  maxZombies?: number;
}

export type RoundOutcome = 'victory' | 'died' | 'timeout';

export interface RoundResult {
  /** true only when THE BUTCHER was defeated */
  survived: boolean;
  outcome: RoundOutcome;
  time: number;
  kills: number;
  accuracy: number;
  score: number;
  damageTaken: number;
  level: number;
  xpTotal: number;
  killsByType: Record<string, number>;
  weaponsUsed: string[];
  /** chosen upgrades with final level, e.g. [['Hollow Points', 2]] */
  upgrades: [string, number][];
  bossDefeated: boolean;
}

export type RoundPhase = 'survival' | 'bossIntro' | 'boss' | 'bossDown';

/** score bonus for beating THE BUTCHER (special reward, see also SaveData.stats.bossKills) */
export const BOSS_REWARD_SCORE = 5000;
/** auto-aim switches from the boss to another zombie only if that one is closer than this (m) */
export const AUTO_AIM_THREAT_R = 3.5;

/**
 * Headless gameplay simulation: owns world collision, navigation, player, enemies, projectiles,
 * spawning, XP / upgrades, loot, the boss fight, statistics and the game state machine. Contains
 * NO rendering / DOM code, so the complete gameplay loop runs in unit tests (Node) exactly as in
 * the browser.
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
  readonly pickups = new PickupSystem();
  readonly xp = new XpState();
  readonly stats = new RoundStats();
  readonly rng: Rng;
  /** chosen upgrade levels by id */
  upgradeLevels: Record<string, number> = {};
  /** current level-up offer (state 'levelup') */
  choices: UpgradeDef[] = [];
  autoFire = false;
  autoTarget: Zombie | null = null;
  isVisible?: (x: number, z: number) => boolean;
  phase: RoundPhase = 'survival';
  /** seconds into the current phase (intro / boss fight / boss death) */
  phaseTime = 0;
  boss: Zombie | null = null;
  private bossLeash = 0;
  private supplyTimer = 0;
  private navTimer = 0;
  private retargetTimer = 0;
  private readonly shot: ShotMods = { damageMult: 1, critChanceAdd: 0, critDamageAdd: 0, rangeMult: 1, knockbackMult: 1, pierce: 0 };
  roundsStarted = 0;
  lastResult: RoundResult | null = null;

  constructor(opts: SessionOptions = {}) {
    this.rng = new Rng(opts.seed ?? (Date.now() & 0xffffffff));
    const r = () => this.rng.next();
    this.layout = createDistrictLayout();
    this.world = buildCollision(this.layout);
    this.nav = new NavField(this.world, 1);
    const maxZ = Math.min(opts.maxZombies ?? SPAWN.hardCap, SPAWN.hardCap);
    this.enemies = new EnemyManager(maxZ + 40, this.events, r); // + room for dying bodies / boss adds
    this.projectiles = new ProjectileSystem(160, this.events, r); // shotgun pellets need headroom
    this.director = new SpawnDirector(this.nav, this.rng);
    this.director.capOverride = maxZ;
    this.events.on('zombieKilled', (e) => this.onKill(e.x, e.z, e.type ?? 'walker', e.xp ?? 1));
    this.events.on('playerHit', (e) => (this.stats.damageTaken += e.damage));
    this.events.on('bossRoar', (e) => this.spawnAdds(e.x, e.z, e.count));
    this.fsm.transition('menu');
  }

  setMaxZombies(n: number): void {
    this.director.capOverride = Math.min(n, SPAWN.hardCap);
  }

  /** Start (or restart) a round from menu / game over / victory. */
  startRound(): boolean {
    if (!this.fsm.can('playing') || this.fsm.state === 'paused' || this.fsm.state === 'levelup') return false;
    this.resetWorldState();
    this.roundsStarted++;
    return this.fsm.transition('playing');
  }

  /** Complete reset of all in-run state (restart must never leak progression). */
  private resetWorldState(): void {
    this.enemies.clear();
    this.projectiles.clear();
    this.pickups.clear();
    this.stats.reset();
    this.director.reset();
    this.xp.reset();
    this.upgradeLevels = {};
    this.choices = [];
    this.player.reset(this.layout.playerSpawn.x, this.layout.playerSpawn.z);
    this.nav.update(this.player.x, this.player.z, true);
    this.navTimer = 0;
    this.autoTarget = null;
    this.lastResult = null;
    this.phase = 'survival';
    this.phaseTime = 0;
    this.boss = null;
    this.bossLeash = 0;
    this.supplyTimer = LOOT.firstSupplySec;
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
      this.pickups.clear();
      this.choices = [];
    }
    return ok;
  }

  /** Seconds left in the current phase: survival countdown, then the boss fight limit. */
  get remaining(): number {
    if (this.phase === 'survival') return Math.max(0, ROUND.durationSec - this.stats.time);
    if (this.phase === 'bossIntro') return BOSS.timeLimit;
    return Math.max(0, BOSS.timeLimit - this.stats.bossTime);
  }

  /** Applies the chosen card of the current level-up offer. */
  chooseUpgrade(index: number): boolean {
    if (this.fsm.state !== 'levelup') return false;
    const u = this.choices[index];
    if (!u) return false;
    if (u !== FALLBACK_UPGRADE) this.upgradeLevels[u.id] = Math.min(u.maxLevel, (this.upgradeLevels[u.id] ?? 0) + 1);
    this.player.applyMods(computeMods(this.upgradeLevels)); // Thick Skin: applyMods also adds the new max HP to current HP
    if (u.instantHealPct) this.player.heal(this.player.maxHp * u.instantHealPct);
    this.stats.upgrades.push(u.id);
    this.events.emit('upgradeChosen', { id: u.id, level: this.upgradeLevels[u.id] ?? 1 });
    this.xp.pending = Math.max(0, this.xp.pending - 1);
    if (this.xp.pending > 0) {
      this.choices = rollChoices(this.upgradeLevels, () => this.rng.next());
      this.events.emit('levelUp', { level: this.xp.level, pending: this.xp.pending });
      return true;
    }
    this.choices = [];
    return this.fsm.transition('playing');
  }

  /** One fixed simulation step. */
  update(dt: number, input: PlayerInput): void {
    if (this.fsm.state !== 'playing') return;
    const p = this.player;
    if (p.alive) {
      this.stats.time += dt;
      if (this.phase === 'boss') this.stats.bossTime += dt;
    }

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
        aimX = t.x - p.x;
        aimZ = t.z - p.z;
        fire = true;
      }
    } else this.autoTarget = null;
    p.update(dt, { moveX: input.moveX, moveZ: input.moveZ, aimX, aimZ, fire }, this.world);

    // --- weapons ---
    p.sidearm.update(dt);
    if (p.special) p.special.update(dt);
    if (p.slot === 1 && p.special?.empty) {
      // special ran dry: fall back to the sidearm (unlimited) – never left without ammo
      this.events.emit('weaponEmpty', { id: p.special.def.id });
      p.switchWeapon(0);
      this.events.emit('weaponSwitched', { id: p.weapon.def.id });
    }
    const w = p.weapon;
    if (p.alive && fire && (aimX !== 0 || aimZ !== 0)) {
      const l = Math.hypot(aimX, aimZ);
      const dx = aimX / l, dz = aimZ / l;
      if (w.tryFire()) {
        const mx = p.x + dx * 0.75, mz = p.z + dz * 0.75;
        const m = p.mods, s = this.shot;
        s.damageMult = m.damageMult * (p.boosts.dmg > 0 ? LOOT.dmgBoost.mult : 1);
        s.critChanceAdd = m.critChanceAdd;
        s.critDamageAdd = m.critDamageAdd;
        s.rangeMult = m.rangeMult;
        s.knockbackMult = m.knockbackMult;
        s.pierce = m.pierce;
        // accuracy is measured per projectile (a shotgun blast = 7 shots)
        this.stats.shots += this.projectiles.fire(w.def, mx, mz, dx, dz, s);
        this.stats.weaponsUsed.add(w.def.id);
        p.recoil = 1;
        this.events.emit('weaponFired', { x: mx, z: mz, dirX: dx, dirZ: dz, weapon: w.def.id });
        if (w.reloading) this.events.emit('weaponReload', { duration: w.reloadTime });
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

    // --- pickups (XP magnet, loot) ---
    this.pickups.update(dt, p.x, p.z, p.mods.pickupRadiusMult, p.alive, (pk) => this.collect(pk));

    // --- supply drops guarantee access to special weapons ---
    if (p.alive && this.phase !== 'bossDown') {
      this.supplyTimer -= dt;
      if (this.supplyTimer <= 0) {
        this.supplyTimer = LOOT.supplyEverySec;
        this.supplyDrop();
      }
    }

    // --- spawning ---
    if (p.alive && this.phase !== 'bossDown') {
      let brutes = 0;
      for (const zb of this.enemies.list) if (zb.alive && zb.type.id === 'brute') brutes++;
      const res = this.director.update(dt, {
        playerX: p.x,
        playerZ: p.z,
        aliveCount: this.enemies.aliveCount,
        isVisible: this.isVisible,
        brutes,
        bossPhase: this.phase !== 'survival',
        spawn: (x, z, d, kind) => this.spawnEnemy(kind, x, z, d.hpMult, d.speedMult),
      });
      if (res.surge) this.events.emit('waveSurge', { level: res.surge });
    }
    this.stats.peakAlive = Math.max(this.stats.peakAlive, this.enemies.aliveCount);

    // --- round phases: survival → boss intro → boss fight → victory / timeout ---
    this.updatePhase(dt);

    // --- round end / level-up ---
    if (!p.alive && p.deadTime >= ROUND.deathToGameOverSec) this.finish('died');
    else if (p.alive && this.xp.pending > 0 && this.fsm.state === 'playing' && this.phase !== 'bossDown') this.openLevelUp();
  }

  private openLevelUp(): void {
    this.choices = rollChoices(this.upgradeLevels, () => this.rng.next());
    if (this.fsm.transition('levelup')) this.events.emit('levelUp', { level: this.xp.level, pending: this.xp.pending });
  }

  private updatePhase(dt: number): void {
    const p = this.player;
    if (!p.alive) return;
    this.phaseTime += dt;
    if (this.phase === 'survival' && this.stats.time >= ROUND.durationSec) {
      this.phase = 'bossIntro';
      this.phaseTime = 0;
      this.events.emit('bossIncoming', {});
    } else if (this.phase === 'bossIntro' && this.phaseTime >= BOSS.introSec) {
      // spawn on a walkable, reachable cell 14–22 m away (never inside buildings)
      const pt = this.director.findSpawnPoint(p.x, p.z, this.isVisible, 40, 14, 22);
      let zb = pt ? this.enemies.spawn(ENEMY_TYPES.butcher, pt.x, pt.z, 1, 1) : null;
      // pool exhausted (huge horde + bodies): recycle one slot – the boss must always arrive
      if (pt && !zb && this.enemies.freeSlot(p.x, p.z)) zb = this.enemies.spawn(ENEMY_TYPES.butcher, pt.x, pt.z, 1, 1);
      if (zb) {
        this.enemies.aliveCount++;
        this.boss = zb;
        this.phase = 'boss';
        this.phaseTime = 0;
        this.events.emit('bossSpawned', { x: zb.x, z: zb.z });
      }
    } else if (this.phase === 'boss') {
      const b = this.boss!;
      if (!b.alive) {
        this.phase = 'bossDown';
        this.phaseTime = 0;
        this.stats.bossDefeated = true;
        this.events.emit('bossDefeated', { x: b.x, z: b.z });
        // the remaining horde collapses with its leader
        for (const zb of this.enemies.list) if (zb.alive) this.enemies.damage(zb, 1e6, 0, 1, 0);
        return;
      }
      if (this.stats.bossTime >= BOSS.timeLimit) {
        this.finish('timeout');
        return;
      }
      // leash: if the boss got separated (stuck / lost), bring him back into play
      this.bossLeash = Math.hypot(b.x - p.x, b.z - p.z) > 28 ? this.bossLeash + dt : 0;
      if (this.bossLeash > 6 && b.special === 'none') {
        const pt = this.director.findSpawnPoint(p.x, p.z, this.isVisible, 40, 14, 20);
        if (pt) {
          b.x = b.px = pt.x;
          b.z = b.pz = pt.z;
        }
        this.bossLeash = 0;
      }
    } else if (this.phase === 'bossDown' && this.phaseTime >= 2.5) this.finish('victory');
  }

  private spawnEnemy(kind: EnemyKind, x: number, z: number, hpMult = 1, speedMult = 1): boolean {
    const zb = this.enemies.spawn(ENEMY_TYPES[kind], x, z, hpMult, speedMult);
    if (zb) this.enemies.aliveCount++;
    return !!zb;
  }

  /** Boss roar: a few runners burst out around him (walkable cells only). */
  private spawnAdds(x: number, z: number, count: number): void {
    let n = 0;
    for (let i = 0; i < count * 4 && n < count; i++) {
      const a = this.rng.range(0, Math.PI * 2), d = this.rng.range(2.5, 4.5);
      const qx = x + Math.sin(a) * d, qz = z + Math.cos(a) * d;
      if (this.nav.isWalkable(qx, qz) && this.spawnEnemy('runner', qx, qz)) n++;
    }
  }

  private onKill(x: number, z: number, type: string, xp: number): void {
    this.stats.kills++;
    this.stats.killsByType[type] = (this.stats.killsByType[type] ?? 0) + 1;
    if (type === 'butcher') return;
    const spot = findWalkable(this.nav, x, z);
    if (!spot) return;
    this.pickups.spawnXp(spot.x, spot.z, xp);
    const kind = rollLoot(type, () => this.rng.next(), { hasSpecial: !!this.player.special, hpFrac: this.player.hp / this.player.maxHp });
    if (kind) {
      const pk = this.pickups.spawnItem(kind, spot.x + 0.4, spot.z, this.nav);
      if (pk) this.events.emit('pickupSpawned', { kind: pk.kind, x: pk.x, z: pk.z });
    }
  }

  private supplyDrop(): void {
    const p = this.player;
    const pt = this.director.findSpawnPoint(p.x, p.z, undefined, 30, 5, 10);
    if (!pt) return;
    const kind = randomWeaponPickup(() => this.rng.next(), p.special?.def.id ?? null);
    const pk = this.pickups.spawnItem(kind, pt.x, pt.z, this.nav);
    if (pk) {
      this.events.emit('supplyDrop', { x: pk.x, z: pk.z });
      this.events.emit('pickupSpawned', { kind: pk.kind, x: pk.x, z: pk.z });
    }
  }

  /** Applies a pickup. Returns false to leave it on the ground (e.g. health already full). */
  private collect(pk: Pickup): boolean {
    const p = this.player;
    let amount = 0;
    switch (pk.kind) {
      case 'xp': {
        amount = pk.value;
        this.xp.add(pk.value);
        this.events.emit('xpCollected', { amount, total: this.xp.total });
        return true;
      }
      case 'heal_s':
      case 'heal_l':
        if (p.hp >= p.maxHp) return false;
        amount = p.heal(pk.kind === 'heal_s' ? LOOT.healSmall : LOOT.healLarge);
        break;
      case 'ammo':
        if (!p.special || p.special.reserve >= p.special.def.reserveMax) return false;
        amount = p.special.addReserve(Math.ceil(p.special.def.reserveMax * LOOT.ammoFraction));
        if (p.slot === 0) p.switchWeapon(1);
        break;
      case 'dmg':
        p.boosts.dmg = LOOT.dmgBoost.sec;
        amount = LOOT.dmgBoost.sec;
        break;
      case 'speed':
        p.boosts.speed = LOOT.speedBoost.sec;
        amount = LOOT.speedBoost.sec;
        break;
      default: {
        const id = WEAPON_PICKUP[pk.kind];
        const isNew = p.giveWeapon(id);
        this.events.emit('weaponPickedUp', { id, isNew });
        this.events.emit('weaponSwitched', { id: p.weapon.def.id });
      }
    }
    this.stats.pickups++;
    this.events.emit('pickupCollected', { kind: pk.kind, x: pk.x, z: pk.z, amount });
    return true;
  }

  /** Switches weapon slot (input action). */
  switchWeapon(): boolean {
    if (this.fsm.state !== 'playing' || !this.player.alive) return false;
    const ok = this.player.switchWeapon();
    if (ok) this.events.emit('weaponSwitched', { id: this.player.weapon.def.id });
    return ok;
  }

  private finish(outcome: RoundOutcome): void {
    if (this.lastResult) return;
    const s = this.stats;
    const victory = outcome === 'victory';
    const upgrades = new Map<string, number>();
    for (const id of s.upgrades) upgrades.set(id, (upgrades.get(id) ?? 0) + 1);
    this.lastResult = {
      survived: victory,
      outcome,
      time: s.time,
      kills: s.kills,
      accuracy: s.accuracy,
      score: s.score + (victory ? BOSS_REWARD_SCORE : 0) + this.xp.total * 5,
      damageTaken: s.damageTaken,
      level: this.xp.level,
      xpTotal: this.xp.total,
      killsByType: { ...s.killsByType },
      weaponsUsed: [...s.weaponsUsed].map((id) => WEAPONS[id as keyof typeof WEAPONS]?.name ?? id),
      upgrades: [...upgrades].map(([id, n]) => [(UPGRADE_BY_ID[id] ?? FALLBACK_UPGRADE).name, n]),
      bossDefeated: s.bossDefeated,
    };
    this.fsm.transition(victory ? 'victory' : 'gameover');
  }

  /** Nearest living zombie in (weapon-dependent) range with line of sight. */
  findAutoTarget(): Zombie | null {
    const p = this.player;
    const range = p.weapon.def.autoAimRange * p.mods.rangeMult;
    let best: Zombie | null = null, bestD = range * range;
    for (const zb of this.enemies.list) {
      if (!zb.alive) continue;
      const dx = zb.x - p.x, dz = zb.z - p.z;
      const d = dx * dx + dz * dz;
      if (d < bestD && this.world.hasLineOfSight(p.x, p.z, zb.x, zb.z)) {
        bestD = d;
        best = zb;
      }
    }
    // boss priority: auto-aim focuses the Butcher unless something is already in the player's face
    const b = this.boss;
    if (b && b.alive && best !== b && bestD > AUTO_AIM_THREAT_R * AUTO_AIM_THREAT_R) {
      const dx = b.x - p.x, dz = b.z - p.z;
      if (dx * dx + dz * dz < range * range && this.world.hasLineOfSight(p.x, p.z, b.x, b.z)) return b;
    }
    return best;
  }

  /**
   * Debug/test helper: spawn `n` zombies on walkable cells in a ring around the player.
   * Used by browser performance tests (enemy count scaling) and screenshots.
   */
  debugSpawn(n: number, minR = 7, maxR = 16, kind: EnemyKind = 'walker'): number {
    let c = 0;
    for (let i = 0; i < n * 6 && c < n; i++) {
      const a = this.rng.range(0, Math.PI * 2), d = this.rng.range(minR, maxR);
      const x = this.player.x + Math.sin(a) * d, z = this.player.z + Math.cos(a) * d;
      if (!this.nav.isWalkable(x, z)) continue;
      if (this.spawnEnemy(kind, x, z)) c++;
    }
    return c;
  }

  /** Debug/test helper: kill one enemy as if shot (drops XP / loot, counts as a kill). */
  debugKill(zb: Zombie): boolean {
    if (!zb.alive || !this.enemies.damage(zb, 1e9, 0, 1, 0)) return false;
    this.events.emit('zombieKilled', { x: zb.x, z: zb.z, total: 0, type: zb.type.id, xp: zb.type.xp });
    return true;
  }

  /** Debug/test helper: jump to the end of the survival phase (boss intro starts next step). */
  debugSkipToBoss(): void {
    this.stats.time = Math.max(this.stats.time, ROUND.durationSec - 0.01);
    this.director.elapsed = Math.max(this.director.elapsed, ROUND.durationSec - 0.01);
  }

  /** Debug/test helper: force player death. */
  debugKillPlayer(): void {
    this.player.invuln = 0;
    if (this.player.takeDamage(99999)) this.events.emit('playerDied', {});
  }
}
