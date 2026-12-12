import { describe, it, expect } from 'vitest';
import { Player } from '../../src/entities/Player';
import { EnemyManager, DEATH_DURATION } from '../../src/entities/EnemyManager';
import { ENEMY_TYPES } from '../../src/entities/EnemyTypes';
import { EventBus } from '../../src/core/EventBus';
import { CollisionWorld } from '../../src/world/CollisionWorld';
import { NavField } from '../../src/world/NavField';
import { PLAYER } from '../../src/config';

const DT = 1 / 60;
const mkWorld = () => new CollisionWorld({ minX: -30, maxX: 30, minZ: -30, maxZ: 30 });
const noInput = { moveX: 0, moveZ: 0, aimX: 0, aimZ: 0, fire: false };

describe('Player', () => {
  it('moves at configured speed and normalises diagonal input', () => {
    const w = mkWorld();
    const p = new Player();
    p.reset(0, 0);
    for (let i = 0; i < 120; i++) p.update(DT, { ...noInput, moveX: 1, moveZ: 1 }, w);
    expect(p.speed).toBeCloseTo(PLAYER.moveSpeed, 1);
    const dist = Math.hypot(p.x, p.z);
    expect(dist).toBeGreaterThan(PLAYER.moveSpeed * 2 * 0.85);
    expect(dist).toBeLessThan(PLAYER.moveSpeed * 2 * 1.01);
    expect(Math.abs(p.x - p.z)).toBeLessThan(1e-6);
  });
  it('is blocked by obstacles', () => {
    const w = mkWorld();
    w.addBox(0, 3, 10, 1);
    const p = new Player();
    p.reset(0, 0);
    for (let i = 0; i < 180; i++) p.update(DT, { ...noInput, moveZ: 1 }, w);
    expect(p.z).toBeLessThanOrEqual(2.5 - p.radius + 1e-3);
  });
  it('faces the aim direction', () => {
    const p = new Player();
    p.reset(0, 0);
    for (let i = 0; i < 60; i++) p.update(DT, { ...noInput, aimX: 1, aimZ: 0 }, mkWorld());
    expect(p.yaw).toBeCloseTo(Math.PI / 2, 2);
  });
  it('takes damage with short invulnerability and dies at 0 HP', () => {
    const p = new Player();
    p.reset(0, 0);
    expect(p.takeDamage(30)).toBe(true);
    expect(p.takeDamage(30)).toBe(false); // i-frames
    expect(p.hp).toBe(70);
    p.invuln = 0;
    p.takeDamage(500);
    expect(p.hp).toBe(0);
    expect(p.alive).toBe(false);
    const x = p.x;
    p.update(DT, { ...noInput, moveX: 1 }, mkWorld());
    expect(p.x).toBe(x);
  });
});

describe('EnemyManager / zombie AI', () => {
  const setup = () => {
    const ev = new EventBus();
    const w = mkWorld();
    const em = new EnemyManager(200, ev, () => 0.5);
    const p = new Player();
    p.reset(0, 0);
    return { ev, w, em, p };
  };

  it('zombies chase the player', () => {
    const { w, em, p } = setup();
    const nav = new NavField(w);
    nav.update(0, 0);
    const z = em.spawn(ENEMY_TYPES.walker, 15, 0)!;
    for (let i = 0; i < 120; i++) em.update(DT, p, w, nav);
    expect(z.x).toBeLessThan(13.5);
  });

  it('walk around obstacles using the flow field', () => {
    const { w, em, p } = setup();
    w.addBox(0, 6, 16, 1); // wall between zombie and player
    const nav = new NavField(w);
    nav.update(0, 0);
    const z = em.spawn(ENEMY_TYPES.walker, 0, 12)!;
    for (let i = 0; i < 60 * 25; i++) {
      em.update(DT, p, w, nav);
      if (Math.hypot(z.x - p.x, z.z - p.z) < 2) break;
    }
    expect(Math.hypot(z.x - p.x, z.z - p.z)).toBeLessThan(2);
  });

  it('attacks after wind-up and damages the player, with cooldown', () => {
    const { ev, w, em, p } = setup();
    const nav = new NavField(w);
    nav.update(0, 0);
    let hits = 0;
    ev.on('playerHit', () => hits++);
    em.spawn(ENEMY_TYPES.walker, 1.2, 0);
    const step = () => {
      p.update(DT, noInput, w);
      em.update(DT, p, w, nav);
    };
    for (let i = 0; i < Math.round(ENEMY_TYPES.walker.windup / DT) - 3; i++) step();
    expect(p.hp).toBe(100); // still winding up
    for (let i = 0; i < 20; i++) step();
    expect(p.hp).toBe(100 - ENEMY_TYPES.walker.damage);
    for (let i = 0; i < 60 * 3; i++) step();
    expect(hits).toBeGreaterThanOrEqual(2);
    expect(hits).toBeLessThanOrEqual(3);
  });

  it('hit reaction: stagger + knockback; death: dying state then pool release', () => {
    const { w, em, p } = setup();
    const nav = new NavField(w);
    nav.update(0, 0);
    const z = em.spawn(ENEMY_TYPES.walker, 10, 0)!;
    expect(em.damage(z, 5, -1, 0, 3)).toBe(false);
    expect(z.state).toBe('stagger');
    expect(z.kx).toBeLessThan(0);
    expect(em.damage(z, 999, -1, 0, 3)).toBe(true);
    expect(z.state).toBe('dying');
    expect(z.alive).toBe(false);
    for (let i = 0; i < Math.ceil(DEATH_DURATION / DT) + 2; i++) em.update(DT, p, w, nav);
    expect(em.list.length).toBe(0);
    expect(em.pool.activeCount).toBe(0);
  });

  it('separation prevents zombies from stacking on top of each other', () => {
    const { w, em, p } = setup();
    p.reset(-25, -25);
    const nav = new NavField(w);
    nav.update(p.x, p.z);
    for (let i = 0; i < 40; i++) em.spawn(ENEMY_TYPES.walker, 10 + (i % 5) * 0.05, 10 + Math.floor(i / 5) * 0.05);
    for (let i = 0; i < 60 * 3; i++) em.update(DT, p, w, nav);
    let overlaps = 0;
    const L = em.list;
    for (let i = 0; i < L.length; i++)
      for (let j = i + 1; j < L.length; j++) if (Math.hypot(L[i].x - L[j].x, L[i].z - L[j].z) < (L[i].radius + L[j].radius) * 0.5) overlaps++;
    expect(overlaps).toBe(0);
  });
});
