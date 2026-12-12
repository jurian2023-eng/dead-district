import { describe, it, expect } from 'vitest';
import { XpState, xpForLevel, XP_CURVE } from '../../src/progression/Xp';
import { UPGRADES, UPGRADE_BY_ID, FALLBACK_UPGRADE, MOD_LIMITS, BASE_MODS, computeMods, availableUpgrades, rollChoices, type PlayerMods } from '../../src/progression/Upgrades';
import { WEAPONS, SPECIAL_WEAPONS, Weapon } from '../../src/combat/Weapons';
import { ProjectileSystem } from '../../src/combat/ProjectileSystem';
import { PickupSystem, LOOT, rollLoot, findWalkable, randomWeaponPickup } from '../../src/loot/Pickups';
import { ENEMY_TYPES, BOSS } from '../../src/entities/EnemyTypes';
import { EnemyManager } from '../../src/entities/EnemyManager';
import { Player } from '../../src/entities/Player';
import { EventBus } from '../../src/core/EventBus';
import { Rng } from '../../src/core/math';
import { CollisionWorld } from '../../src/world/CollisionWorld';
import { NavField } from '../../src/world/NavField';
import { difficultyAt, SpawnDirector } from '../../src/spawn/SpawnDirector';
import { GameSession, BOSS_REWARD_SCORE } from '../../src/game/GameSession';
import { ROUND, SPAWN, PLAYER } from '../../src/config';

const DT = 1 / 60;
const idle = { moveX: 0, moveZ: 0, aimX: 0, aimZ: 0, fire: false };
const mkWorld = () => new CollisionWorld({ minX: -30, maxX: 30, minZ: -30, maxZ: 30 });
const seq = (vals: number[]) => {
  let i = 0;
  return () => vals[i++ % vals.length];
};

/* ------------------------------------------------------------------ XP */
describe('XP and levels', () => {
  it('requirements rise monotonically and the first level-up is cheap', () => {
    expect(xpForLevel(1)).toBeLessThanOrEqual(3);
    for (let l = 1; l < 40; l++) expect(xpForLevel(l + 1)).toBeGreaterThan(xpForLevel(l));
  });
  it('handles several level-ups from one large XP gain', () => {
    const x = new XpState();
    const need = xpForLevel(1) + xpForLevel(2) + xpForLevel(3);
    expect(x.add(need + 1)).toBe(3);
    expect(x.level).toBe(4);
    expect(x.pending).toBe(3);
    expect(x.xp).toBe(1);
    expect(x.total).toBe(need + 1);
    expect(x.progress).toBeGreaterThan(0);
    expect(x.progress).toBeLessThan(1);
  });
  it('ignores invalid amounts and stops at max level', () => {
    const x = new XpState();
    for (const v of [NaN, -5, 0, Infinity, -Infinity]) expect(x.add(v)).toBe(0);
    expect(x.total).toBe(0);
    x.add(1e7);
    expect(x.level).toBe(XP_CURVE.maxLevel);
    expect(x.add(1000)).toBe(0);
    expect(x.progress).toBe(1);
  });
  it('reset clears everything', () => {
    const x = new XpState();
    x.add(100);
    x.reset();
    expect([x.level, x.xp, x.total, x.pending]).toEqual([1, 0, 0, 0]);
  });
});

/* ------------------------------------------------------------------ upgrades */
describe('Upgrades', () => {
  it('has at least 12 well-formed, data-driven upgrades', () => {
    expect(UPGRADES.length).toBeGreaterThanOrEqual(12);
    const ids = new Set(UPGRADES.map((u) => u.id));
    expect(ids.size).toBe(UPGRADES.length);
    for (const u of UPGRADES) {
      expect(['common', 'rare', 'epic']).toContain(u.rarity);
      expect(u.maxLevel).toBeGreaterThanOrEqual(1);
      expect(Number.isFinite(u.maxLevel)).toBe(true);
      expect(u.desc.length).toBeGreaterThan(5);
      expect(Object.keys(u.perLevel).length + (u.instantHealPct ? 1 : 0)).toBeGreaterThan(0);
      for (const k of Object.keys(u.perLevel)) expect(MOD_LIMITS).toHaveProperty(k);
    }
    expect(new Set(UPGRADES.map((u) => u.rarity)).size).toBe(3);
  });
  it('every upgrade changes its modifier in the intended direction', () => {
    for (const u of UPGRADES) {
      const m = computeMods({ [u.id]: 1 });
      for (const [k, v] of Object.entries(u.perLevel) as [keyof PlayerMods, number][]) {
        expect(Math.sign(m[k] - BASE_MODS[k])).toBe(Math.sign(v));
      }
    }
  });
  it('clamps absurd / invalid levels to the limits', () => {
    const levels: Record<string, number> = { bogus: 99, hollow: NaN, trigger: -3 };
    for (const u of UPGRADES) if (!(u.id in levels)) levels[u.id] = 1e6;
    const m = computeMods(levels);
    for (const k of Object.keys(MOD_LIMITS) as (keyof PlayerMods)[]) {
      expect(Number.isFinite(m[k])).toBe(true);
      expect(m[k]).toBeGreaterThanOrEqual(MOD_LIMITS[k][0]);
      expect(m[k]).toBeLessThanOrEqual(MOD_LIMITS[k][1]);
    }
    expect(m.damageMult).toBe(1); // NaN ignored
    expect(m.fireRateMult).toBe(1); // negative ignored
    expect(Number.isInteger(m.pierce)).toBe(true);
  });
  it('fully stacked upgrades stay within limits (sensible combinations)', () => {
    const levels = Object.fromEntries(UPGRADES.map((u) => [u.id, u.maxLevel]));
    const m = computeMods(levels);
    expect(m.damageMult).toBeCloseTo(1.6, 5);
    expect(m.fireRateMult).toBeCloseTo(1.5, 5);
    expect(m.reloadTimeMult).toBeCloseTo(0.52, 5);
    expect(m.damageReduction).toBeCloseTo(0.32, 5);
    expect(m.pierce).toBe(2);
    expect(m.maxHpAdd).toBe(100);
  });
  it('rolls 3 distinct choices and never offers maxed upgrades', () => {
    const rng = new Rng(3);
    const levels = { hollow: 5, trigger: 5, penetrator: 2 };
    for (let i = 0; i < 300; i++) {
      const c = rollChoices(levels, () => rng.next());
      expect(c.length).toBe(3);
      expect(new Set(c.map((u) => u.id)).size).toBe(3);
      for (const u of c) expect(['hollow', 'trigger', 'penetrator']).not.toContain(u.id);
    }
  });
  it('fills with the fallback card when fewer than 3 upgrades remain', () => {
    const levels = Object.fromEntries(UPGRADES.map((u) => [u.id, u.maxLevel]));
    expect(availableUpgrades(levels).length).toBe(0);
    expect(rollChoices(levels, Math.random)).toEqual([FALLBACK_UPGRADE]);
    delete levels.hollow;
    const c = rollChoices(levels, Math.random);
    expect(c.map((u) => u.id)).toEqual(['hollow', FALLBACK_UPGRADE.id]);
  });
  it('rarity weighting: commons are offered far more often than epics', () => {
    const rng = new Rng(11);
    const count: Record<string, number> = { common: 0, rare: 0, epic: 0 };
    for (let i = 0; i < 3000; i++) count[rollChoices({}, () => rng.next(), 1)[0].rarity]++;
    const perCommon = count.common / UPGRADES.filter((u) => u.rarity === 'common').length;
    const perEpic = count.epic / UPGRADES.filter((u) => u.rarity === 'epic').length;
    expect(perCommon / perEpic).toBeGreaterThan(3);
    expect(count.epic).toBeGreaterThan(0);
  });
});

/* ------------------------------------------------------------------ weapons */
describe('Weapons', () => {
  it('four weapons with distinct roles', () => {
    const { sidearm, breacher, viper, sentinel } = WEAPONS;
    expect(SPECIAL_WEAPONS).toEqual(['breacher', 'viper', 'sentinel']);
    expect(breacher.pellets).toBeGreaterThan(1);
    expect(breacher.range).toBeLessThan(sidearm.range);
    expect(breacher.fireRate).toBeLessThan(sidearm.fireRate);
    expect(viper.fireRate).toBeGreaterThan(sidearm.fireRate * 2);
    expect(viper.damage).toBeLessThan(sidearm.damage);
    expect(sentinel.range).toBeGreaterThan(sidearm.range);
    expect(sentinel.spread).toBeLessThan(sidearm.spread);
    expect(Number.isFinite(sidearm.reserveMax)).toBe(false);
    for (const id of SPECIAL_WEAPONS) {
      const d = WEAPONS[id];
      expect(d.reserveStart).toBeGreaterThan(0);
      expect(d.reserveMax).toBeGreaterThanOrEqual(d.reserveStart);
    }
  });
  it('reload draws from the reserve; empty reserve blocks reloading', () => {
    const w = new Weapon(WEAPONS.breacher);
    w.reserve = 4;
    w.ammo = 0;
    expect(w.startReload()).toBe(true);
    for (let t = 0; t < 3; t += DT) w.update(DT);
    expect(w.ammo).toBe(4);
    expect(w.reserve).toBe(0);
    w.ammo = 0;
    expect(w.startReload()).toBe(false);
    expect(w.empty).toBe(true);
    expect(w.addReserve(1e6)).toBe(WEAPONS.breacher.reserveMax);
  });
  it('the sidearm never runs dry', () => {
    const w = new Weapon(WEAPONS.sidearm);
    let shots = 0;
    for (let t = 0; t < 60; t += DT) {
      w.update(DT);
      if (w.tryFire()) shots++;
    }
    expect(shots).toBeGreaterThan(150);
    expect(w.empty).toBe(false);
    expect(w.addReserve(10)).toBe(0);
  });
  it('fire-rate / reload / magazine mods apply live', () => {
    const mods = { fireRateMult: 1, reloadTimeMult: 1, magMult: 1 };
    const w = new Weapon(WEAPONS.viper, mods);
    const iv = w.fireInterval, rt = w.reloadTime;
    mods.fireRateMult = 1.5;
    mods.reloadTimeMult = 0.5;
    mods.magMult = 1.5;
    expect(w.fireInterval).toBeCloseTo(iv / 1.5, 6);
    expect(w.reloadTime).toBeCloseTo(rt * 0.5, 6);
    expect(w.magSize).toBe(48);
  });
  it('shotgun fires all pellets; pierce hits several enemies in a line', () => {
    const ev = new EventBus();
    const ps = new ProjectileSystem(64, ev, seq([0.5]));
    expect(ps.fire(WEAPONS.breacher, 0, 0, 0, 1)).toBe(WEAPONS.breacher.pellets);
    ps.clear();
    const em = new EnemyManager(10, ev, seq([0.5]));
    const a = em.spawn(ENEMY_TYPES.walker, 0, 5, 1, 1)!;
    const b = em.spawn(ENEMY_TYPES.walker, 0, 8, 1, 1)!;
    em.rebuildHash();
    const w = mkWorld();
    ps.fire(WEAPONS.sentinel, 0, 0, 0, 1); // Sentinel pierce 1
    for (let i = 0; i < 30; i++) ps.update(DT, w, em);
    expect(a.hp).toBeLessThan(a.maxHp);
    expect(b.hp).toBeLessThan(b.maxHp);
  });
  it('range upgrade extends the bullet range', () => {
    const run = (rangeMult: number) => {
      const ev = new EventBus();
      const ps = new ProjectileSystem(8, ev, seq([0.5]));
      const em = new EnemyManager(4, ev, seq([0.5]));
      const zb = em.spawn(ENEMY_TYPES.walker, 0, 28, 1, 1)!;
      em.rebuildHash();
      ps.fire(WEAPONS.sidearm, 0, 0, 0, 1, { damageMult: 1, critChanceAdd: 0, critDamageAdd: 0, rangeMult, knockbackMult: 1, pierce: 0 });
      for (let i = 0; i < 60; i++) ps.update(DT, mkWorld(), em);
      return zb.hp < zb.maxHp;
    };
    expect(run(1)).toBe(false); // 28 m > 26 m
    expect(run(1.2)).toBe(true);
  });
});

/* ------------------------------------------------------------------ player / switching */
describe('Player weapons and mods', () => {
  it('pick up, switch, same-type pickup adds reserve, empty special cannot be selected', () => {
    const p = new Player();
    p.reset(0, 0);
    expect(p.switchWeapon()).toBe(false); // no special yet
    expect(p.giveWeapon('viper')).toBe(true);
    expect(p.weapon.def.id).toBe('viper');
    expect(p.switchWeapon()).toBe(true);
    expect(p.weapon.def.id).toBe('sidearm');
    const r = p.special!.reserve;
    p.special!.reserve = 10;
    expect(p.giveWeapon('viper')).toBe(false);
    expect(p.special!.reserve).toBe(10 + WEAPONS.viper.reserveStart);
    expect(r).toBe(WEAPONS.viper.reserveStart);
    expect(p.giveWeapon('breacher')).toBe(true);
    expect(p.special!.def.id).toBe('breacher');
    p.special!.ammo = 0;
    p.special!.reserve = 0;
    p.switchWeapon(0);
    expect(p.switchWeapon(1)).toBe(false);
  });
  it('applies max HP, damage reduction and speed boosts', () => {
    const p = new Player();
    p.reset(0, 0);
    p.applyMods(computeMods({ thickskin: 2, kevlar: 2 }));
    expect(p.maxHp).toBe(PLAYER.maxHp + 40);
    expect(p.hp).toBe(p.maxHp);
    p.takeDamage(100);
    expect(p.lastDamage).toBeCloseTo(84, 5);
    const base = p.moveSpeed;
    p.boosts.speed = 5;
    expect(p.moveSpeed).toBeCloseTo(base * LOOT.speedBoost.mult, 6);
    p.reset(0, 0);
    expect(p.maxHp).toBe(PLAYER.maxHp);
    expect(p.special).toBeNull();
    expect(p.mods).toEqual({ ...BASE_MODS });
  });
});

/* ------------------------------------------------------------------ loot */
describe('Loot and pickups', () => {
  it('merges XP orbs and caps their number', () => {
    const ps = new PickupSystem();
    ps.spawnXp(0, 0, 1);
    ps.spawnXp(0.5, 0, 2);
    expect(ps.xpCount).toBe(1);
    expect(ps.list[0].value).toBe(3);
    for (let i = 0; i < 1000; i++) ps.spawnXp((i % 40) * 3, Math.floor(i / 40) * 3, 1);
    expect(ps.xpCount).toBeLessThanOrEqual(LOOT.maxXpOrbs);
    const total = ps.list.reduce((s, p) => s + p.value, 0);
    expect(total).toBe(1003); // no XP lost by the cap
  });
  it('caps items, expires them and never places them inside obstacles', () => {
    const w = mkWorld();
    w.addBox(0, 0, 4, 4);
    const nav = new NavField(w, 1);
    const ps = new PickupSystem();
    for (let i = 0; i < 25; i++) ps.spawnItem('heal_s', 0.2 * (i % 5), 0, nav);
    expect(ps.itemCount).toBe(LOOT.maxItems);
    for (const p of ps.list) expect(nav.isWalkable(p.x, p.z)).toBe(true);
    for (let t = 0; t < LOOT.itemLife + 1; t += 0.1) ps.update(0.1, 100, 100, 1, true, () => true);
    expect(ps.itemCount).toBe(0);
    expect(findWalkable(nav, -10, -10)).toEqual({ x: -10, z: -10 });
  });
  it('magnet pulls XP in; refused items stay on the ground', () => {
    const ps = new PickupSystem();
    ps.spawnXp(3, 0, 5);
    const nav = new NavField(mkWorld(), 1);
    ps.spawnItem('heal_l', 0.3, 0, nav);
    const got: string[] = [];
    for (let i = 0; i < 120; i++) ps.update(DT, 0, 0, 1, true, (p) => (p.kind === 'xp' ? (got.push('xp'), true) : false));
    expect(got).toEqual(['xp']);
    expect(ps.itemCount).toBe(1);
    expect(ps.xpCount).toBe(0);
  });
  it('drop tables: no ammo without a special weapon, no drops from the boss', () => {
    const rng = new Rng(5);
    const r = () => rng.next();
    const kinds = new Set<string>();
    let drops = 0;
    for (let i = 0; i < 5000; i++) {
      const k = rollLoot('walker', r, { hasSpecial: false, hpFrac: 1 });
      if (k) {
        drops++;
        kinds.add(k);
      }
      expect(rollLoot('butcher', r, { hasSpecial: true, hpFrac: 1 })).toBeNull();
    }
    expect(kinds.has('ammo')).toBe(false);
    expect(drops / 5000).toBeGreaterThan(LOOT.dropChance.walker * 0.7);
    expect(drops / 5000).toBeLessThan(LOOT.dropChance.walker * 1.3);
    for (let i = 0; i < 50; i++) expect(randomWeaponPickup(r, 'viper')).not.toBe('w_viper');
  });
});

/* ------------------------------------------------------------------ enemies / spawning */
describe('Enemy types and mix', () => {
  it('runner is fast and fragile, brute slow and tough, butcher is the boss', () => {
    const { walker, runner, brute, butcher } = ENEMY_TYPES;
    expect(runner.speedMin).toBeGreaterThan(walker.speedMax * 1.4);
    expect(runner.hp).toBeLessThan(walker.hp);
    expect(brute.hp).toBeGreaterThan(walker.hp * 4);
    expect(brute.speedMax).toBeLessThan(walker.speedMin);
    expect(brute.damage).toBeGreaterThan(walker.damage);
    expect(brute.windup).toBeGreaterThan(walker.windup * 1.5); // telegraphed
    expect(butcher.boss).toBe(true);
    expect(butcher.hp).toBeGreaterThan(brute.hp * 5);
  });
  it('introduces runners and brutes gradually', () => {
    expect(difficultyAt(10).runnerShare).toBe(0);
    expect(difficultyAt(10).bruteShare).toBe(0);
    expect(difficultyAt(SPAWN.runnersFrom + 1).runnerShare).toBeGreaterThan(0);
    expect(difficultyAt(SPAWN.brutesFrom - 1).bruteShare).toBe(0);
    expect(difficultyAt(SPAWN.brutesFrom + 1).bruteShare).toBeGreaterThan(0);
    expect(difficultyAt(299).runnerShare).toBeGreaterThan(difficultyAt(60).runnerShare);
  });
  it('director spawns the right kinds, honours the brute cap and keeps spawn distance', () => {
    const s = new GameSession({ seed: 9 });
    const d = new SpawnDirector(s.nav, new Rng(2));
    d.elapsed = 250;
    const kinds: Record<string, number> = {};
    let brutes = 0;
    s.nav.update(0, 0, true);
    for (let i = 0; i < 60 * 60; i++) {
      d.update(DT, {
        playerX: 0,
        playerZ: 0,
        aliveCount: 0,
        brutes,
        spawn: (x, z, _p, kind) => {
          kinds[kind] = (kinds[kind] ?? 0) + 1;
          if (kind === 'brute') brutes++;
          expect(Math.hypot(x, z)).toBeGreaterThanOrEqual(SPAWN.minDist - 4);
          return true;
        },
      });
    }
    expect(kinds.walker).toBeGreaterThan(0);
    expect(kinds.runner).toBeGreaterThan(0);
    expect(brutes).toBeLessThanOrEqual(difficultyAt(310).maxBrutes);
  });
});

/* ------------------------------------------------------------------ boss AI */
describe('THE BUTCHER', () => {
  const setup = (px: number) => {
    const ev = new EventBus();
    const em = new EnemyManager(20, ev, seq([0.5]));
    const w = mkWorld();
    const nav = new NavField(w, 1);
    const p = new Player();
    p.reset(px, 0);
    nav.update(p.x, p.z, true);
    const boss = em.spawn(ENEMY_TYPES.butcher, 0, 0, 1, 1)!;
    boss.nextSpecial = 0;
    const log: { t: number; e: string; kind?: string }[] = [];
    let t = 0;
    ev.on('bossTelegraph', (e) => log.push({ t, e: 'telegraph', kind: e.kind }));
    ev.on('playerHit', () => log.push({ t, e: 'hit' }));
    ev.on('bossCharge', () => log.push({ t, e: 'charge' }));
    const step = (n: number, between?: () => void) => {
      for (let i = 0; i < n; i++) {
        em.update(DT, p, w, nav);
        t += DT;
        between?.();
      }
    };
    return { em, p, boss, log, step };
  };
  it('slam is telegraphed and only hurts after the wind-up', () => {
    const { p, log, step } = setup(2);
    step(Math.ceil((BOSS.slamWindup + 0.2) / DT));
    expect(log[0]).toMatchObject({ e: 'telegraph', kind: 'slam' });
    const hit = log.find((l) => l.e === 'hit');
    expect(hit).toBeDefined();
    expect(hit!.t).toBeGreaterThanOrEqual(BOSS.slamWindup - DT);
    expect(p.hp).toBe(PLAYER.maxHp - BOSS.slamDamage);
  });
  it('slam can be dodged by leaving the marked radius', () => {
    const { p, log, step } = setup(2);
    step(1);
    expect(log[0]?.kind).toBe('slam');
    p.x = BOSS.slamRadius + 2; // dodge during the wind-up
    step(Math.ceil(BOSS.slamWindup / DT) + 5);
    expect(log.some((l) => l.e === 'hit')).toBe(false);
  });
  it('charge is telegraphed, hits in the lane and can be side-stepped', () => {
    const a = setup(10);
    a.step(Math.ceil((BOSS.chargeWindup + 1.2) / DT));
    expect(a.log[0]).toMatchObject({ e: 'telegraph', kind: 'charge' });
    const charge = a.log.find((l) => l.e === 'charge')!;
    expect(charge.t).toBeGreaterThanOrEqual(BOSS.chargeWindup - DT);
    expect(a.log.some((l) => l.e === 'hit')).toBe(true);
    expect(a.p.hp).toBe(PLAYER.maxHp - BOSS.chargeDamage);

    const b = setup(10);
    b.step(Math.ceil((BOSS.chargeWindup * 0.7) / DT)); // aim is locked now
    b.p.z = BOSS.chargeWidth + 2; // side-step out of the lane
    b.step(Math.ceil(1.6 / DT));
    expect(b.log.some((l) => l.e === 'hit')).toBe(false);
  });
});

/* ------------------------------------------------------------------ session flow */
describe('Session: level-up, loot, boss flow', () => {
  const run = (s: GameSession, sec: number, input = idle) => {
    for (let i = 0; i < Math.round(sec / DT); i++) s.update(DT, input);
  };
  it('level-up pauses the simulation, offers 3 cards, and inputs do nothing until chosen', () => {
    const s = new GameSession({ seed: 1 });
    s.startRound();
    s.xp.add(xpForLevel(1));
    run(s, DT);
    expect(s.fsm.state).toBe('levelup');
    expect(s.choices.length).toBe(3);
    const t = s.stats.time, px = s.player.x, shots = s.stats.shots;
    run(s, 2, { moveX: 1, moveZ: 0, aimX: 1, aimZ: 0, fire: true });
    expect(s.stats.time).toBe(t);
    expect(s.player.x).toBe(px);
    expect(s.stats.shots).toBe(shots);
    expect(s.switchWeapon()).toBe(false);
    expect(s.startRound()).toBe(false);
    expect(s.chooseUpgrade(7)).toBe(false);
    const id = s.choices[0].id;
    expect(s.chooseUpgrade(0)).toBe(true);
    expect(s.fsm.state).toBe('playing');
    expect(s.upgradeLevels[id] ?? 0).toBe(id === FALLBACK_UPGRADE.id ? 0 : 1);
  });
  it('multiple level-ups are resolved one card choice at a time', () => {
    const s = new GameSession({ seed: 2 });
    s.startRound();
    s.xp.add(xpForLevel(1) + xpForLevel(2) + xpForLevel(3));
    run(s, DT);
    let menus = 0;
    while (s.fsm.state === 'levelup') {
      menus++;
      expect(s.choices.length).toBe(3);
      s.chooseUpgrade(1);
    }
    expect(menus).toBe(3);
    expect(s.xp.pending).toBe(0);
    expect(s.stats.upgrades.length).toBe(3);
  });
  it('Thick Skin heals exactly its max-HP bonus; Field Medic heals 40%', () => {
    const s = new GameSession({ seed: 3 });
    s.startRound();
    s.player.hp = 50;
    s.xp.add(xpForLevel(1));
    run(s, DT);
    s.choices = [UPGRADE_BY_ID.thickskin, UPGRADE_BY_ID.medic, UPGRADE_BY_ID.hollow];
    s.xp.pending = 2;
    s.chooseUpgrade(0);
    expect(s.player.maxHp).toBe(120);
    expect(s.player.hp).toBe(70);
    s.choices = [UPGRADE_BY_ID.medic];
    s.chooseUpgrade(0);
    expect(s.player.hp).toBe(118);
  });
  it('restart resets XP, upgrades, weapons, pickups and boss state', () => {
    const s = new GameSession({ seed: 4 });
    s.startRound();
    s.player.giveWeapon('sentinel');
    s.upgradeLevels.hollow = 3;
    s.player.applyMods(computeMods(s.upgradeLevels));
    s.pickups.spawnXp(1, 1, 5);
    s.xp.add(1);
    s.debugKillPlayer();
    run(s, 2);
    expect(s.fsm.state).toBe('gameover');
    expect(s.lastResult?.outcome).toBe('died');
    expect(s.startRound()).toBe(true);
    expect(s.xp.total).toBe(0);
    expect(s.upgradeLevels).toEqual({});
    expect(s.player.special).toBeNull();
    expect(s.player.mods.damageMult).toBe(1);
    expect(s.pickups.list.length).toBe(0);
    expect(s.phase).toBe('survival');
    expect(s.boss).toBeNull();
  });
  it('kills drop XP that the player collects and records kills per type', () => {
    const s = new GameSession({ seed: 5 });
    s.startRound();
    s.debugSpawn(1, 3, 3, 'runner');
    const zb = s.enemies.list.find((z) => z.alive)!;
    expect(s.debugKill(zb)).toBe(true);
    run(s, 2);
    expect(s.stats.killsByType.runner).toBe(1);
    expect(s.xp.total).toBe(ENEMY_TYPES.runner.xp);
  });
  it('picking up a weapon equips it; an empty special falls back to the sidearm', () => {
    const s = new GameSession({ seed: 6 });
    s.startRound();
    const pk = s.pickups.spawnItem('w_breacher', s.player.x, s.player.z, s.nav)!;
    expect(pk).not.toBeNull();
    run(s, DT);
    expect(s.player.weapon.def.id).toBe('breacher');
    s.player.special!.ammo = 0;
    s.player.special!.reserve = 0;
    run(s, DT);
    expect(s.player.weapon.def.id).toBe('sidearm');
  });
  it('the boss arrives after the survival phase, never inside buildings, and has a time limit', () => {
    const s = new GameSession({ seed: 7 });
    s.startRound();
    s.player.invuln = 1e9;
    s.debugSkipToBoss();
    run(s, DT * 2);
    expect(s.phase).toBe('bossIntro');
    run(s, BOSS.introSec + 0.1);
    expect(s.phase).toBe('boss');
    const b = s.boss!;
    expect(s.nav.isWalkable(b.x, b.z)).toBe(true);
    expect(Math.hypot(b.x - s.player.x, b.z - s.player.z)).toBeGreaterThanOrEqual(13);
    s.stats.bossTime = BOSS.timeLimit - 0.05;
    run(s, 0.1);
    expect(s.fsm.state).toBe('gameover');
    expect(s.lastResult?.outcome).toBe('timeout');
    expect(s.lastResult?.survived).toBe(false);
  });
  it('the boss spawns even when the enemy pool is completely full', () => {
    const s = new GameSession({ seed: 12, maxZombies: 20 });
    s.startRound();
    s.player.invuln = 1e9;
    s.director.capOverride = 0;
    s.debugSpawn(500, 5, 18);
    expect(s.enemies.pool.acquire()).toBeNull(); // full
    s.debugSkipToBoss();
    run(s, BOSS.introSec + 0.2);
    expect(s.phase).toBe('boss');
    expect(s.boss?.alive).toBe(true);
  });
  it('killing the boss wins the round with the special reward', () => {
    const s = new GameSession({ seed: 8 });
    s.startRound();
    s.player.invuln = 1e9;
    s.debugSkipToBoss();
    run(s, BOSS.introSec + 0.2);
    expect(s.phase).toBe('boss');
    s.debugKill(s.boss!);
    run(s, 3);
    expect(s.fsm.state).toBe('victory');
    const r = s.lastResult!;
    expect(r.outcome).toBe('victory');
    expect(r.bossDefeated).toBe(true);
    expect(r.killsByType.butcher).toBe(1);
    expect(r.score).toBeGreaterThanOrEqual(BOSS_REWARD_SCORE);
    expect(r.time).toBeGreaterThanOrEqual(ROUND.durationSec);
  });
  it('many kills keep orb and item counts bounded (perf guard)', () => {
    const s = new GameSession({ seed: 10 });
    s.startRound();
    s.player.invuln = 1e9;
    const t0 = performance.now();
    for (let k = 0; k < 40; k++) {
      s.debugSpawn(20, 15, 25, k % 3 === 0 ? 'brute' : 'walker');
      for (const zb of s.enemies.list) if (zb.alive) s.debugKill(zb);
      run(s, 0.25);
      while (s.fsm.state === 'levelup') s.chooseUpgrade(0);
    }
    expect(s.pickups.xpCount).toBeLessThanOrEqual(LOOT.maxXpOrbs);
    expect(s.pickups.itemCount).toBeLessThanOrEqual(LOOT.maxItems);
    expect(performance.now() - t0).toBeLessThan(5000);
  });
});
