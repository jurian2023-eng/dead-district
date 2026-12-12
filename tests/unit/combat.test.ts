import { describe, it, expect } from 'vitest';
import { computeDamage, applyDamage } from '../../src/combat/Damage';
import { Weapon, WEAPONS } from '../../src/combat/Weapons';
import { ProjectileSystem } from '../../src/combat/ProjectileSystem';
import { EnemyManager } from '../../src/entities/EnemyManager';
import { ENEMY_TYPES } from '../../src/entities/EnemyTypes';
import { EventBus } from '../../src/core/EventBus';
import { CollisionWorld } from '../../src/world/CollisionWorld';

const base = { base: 20, distance: 5, falloffStart: 10, falloffEnd: 20, minFalloff: 0.5, critChance: 0.1, critMultiplier: 2, roll: 0.5 };

describe('Damage', () => {
  it('full damage inside falloff start', () => {
    expect(computeDamage(base)).toEqual({ amount: 20, crit: false });
  });
  it('linear falloff and clamp at the end distance', () => {
    expect(computeDamage({ ...base, distance: 15 }).amount).toBeCloseTo(15);
    expect(computeDamage({ ...base, distance: 50 }).amount).toBeCloseTo(10);
  });
  it('critical hits and multipliers', () => {
    expect(computeDamage({ ...base, roll: 0.05 })).toEqual({ amount: 40, crit: true });
    expect(computeDamage({ ...base, multiplier: 1.5 }).amount).toBe(30);
  });
  it('HP never drops below zero and negative damage is ignored', () => {
    expect(applyDamage(10, 25)).toBe(0);
    expect(applyDamage(10, -5)).toBe(10);
  });
});

describe('Weapon', () => {
  it('respects fire rate, magazine and auto reload', () => {
    const w = new Weapon(WEAPONS.sidearm);
    expect(w.tryFire()).toBe(true);
    expect(w.tryFire()).toBe(false); // cooldown
    let shots = 1;
    for (let t = 0; t < 10 && !w.reloading; t += 1 / 60) {
      w.update(1 / 60);
      if (w.tryFire()) shots++;
    }
    expect(shots).toBe(WEAPONS.sidearm.magSize);
    expect(w.reloading).toBe(true);
    for (let t = 0; t < WEAPONS.sidearm.reloadTime + 0.05; t += 1 / 60) w.update(1 / 60);
    expect(w.reloading).toBe(false);
    expect(w.ammo).toBe(WEAPONS.sidearm.magSize);
  });
  it('fires at the configured rate over time', () => {
    const w = new Weapon({ ...WEAPONS.sidearm, magSize: 1000 });
    let shots = 0;
    for (let i = 0; i < 120; i++) {
      w.update(1 / 60);
      if (w.tryFire()) shots++;
    }
    expect(shots).toBeGreaterThanOrEqual(8);
    expect(shots).toBeLessThanOrEqual(10);
  });
});

describe('ProjectileSystem', () => {
  const setup = () => {
    const ev = new EventBus();
    const world = new CollisionWorld({ minX: -50, maxX: 50, minZ: -50, maxZ: 50 });
    const enemies = new EnemyManager(10, ev, () => 0.5);
    const proj = new ProjectileSystem(16, ev, () => 0.5);
    return { ev, world, enemies, proj };
  };
  it('hits a zombie in the line of fire and applies damage + knockback', () => {
    const { world, enemies, proj } = setup();
    const z = enemies.spawn(ENEMY_TYPES.walker, 0, 10)!;
    const hp = z.hp;
    proj.fire({ ...WEAPONS.sidearm, spread: 0 }, 0, 0, 0, 1);
    enemies.rebuildHash();
    for (let i = 0; i < 30; i++) proj.update(1 / 60, world, enemies);
    expect(z.hp).toBeLessThan(hp);
    expect(z.kz).toBeGreaterThan(0);
    expect(proj.hits).toBe(1);
    expect(proj.pool.activeCount).toBe(0);
  });
  it('does not tunnel through thin zombies at high speed', () => {
    const { world, enemies, proj } = setup();
    enemies.spawn(ENEMY_TYPES.walker, 0, 20);
    proj.fire({ ...WEAPONS.sidearm, spread: 0, bulletSpeed: 600, range: 40 }, 0, 0, 0, 1);
    enemies.rebuildHash();
    proj.update(1 / 30, world, enemies);
    expect(proj.hits).toBe(1);
  });
  it('is stopped by walls and expires at max range', () => {
    const { world, enemies, proj, ev } = setup();
    world.addBox(0, 5, 4, 1);
    let impacts = 0;
    ev.on('bulletImpact', () => impacts++);
    const z = enemies.spawn(ENEMY_TYPES.walker, 0, 10)!;
    proj.fire({ ...WEAPONS.sidearm, spread: 0 }, 0, 0, 0, 1);
    proj.fire({ ...WEAPONS.sidearm, spread: 0 }, 0, 0, 1, 0);
    enemies.rebuildHash();
    for (let i = 0; i < 60; i++) proj.update(1 / 60, world, enemies);
    expect(z.hp).toBe(z.maxHp);
    expect(impacts).toBe(1);
    expect(proj.pool.activeCount).toBe(0);
  });
});
