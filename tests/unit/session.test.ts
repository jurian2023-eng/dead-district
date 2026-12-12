import { describe, it, expect } from 'vitest';
import { GameSession } from '../../src/game/GameSession';
import type { PlayerInput } from '../../src/entities/Player';

const idle: PlayerInput = { moveX: 0, moveZ: 0, aimX: 0, aimZ: 0, fire: false };
const STEP = 1 / 60;

function run(s: GameSession, seconds: number, input: PlayerInput | ((s: GameSession) => PlayerInput) = idle) {
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n && s.fsm.state === 'playing'; i++) s.update(STEP, typeof input === 'function' ? input(s) : input);
}

describe('GameSession – full gameplay loop (headless)', () => {
  it('starts in menu and enters playing on startRound', () => {
    const s = new GameSession({ seed: 1 });
    expect(s.fsm.state).toBe('menu');
    expect(s.startRound()).toBe(true);
    expect(s.fsm.state).toBe('playing');
    expect(s.player.hp).toBe(100);
  });

  it('spawns zombies over time that chase and damage an idle player until game over', () => {
    const s = new GameSession({ seed: 2 });
    s.startRound();
    run(s, 10);
    expect(s.enemies.aliveCount).toBeGreaterThan(0);
    run(s, 170);
    expect(s.fsm.state).toBe('gameover');
    expect(s.lastResult?.survived).toBe(false);
    expect(s.stats.damageTaken).toBeGreaterThanOrEqual(100);
  });

  it('auto-fire kills zombies and counts kills/accuracy', () => {
    const s = new GameSession({ seed: 3 });
    s.autoFire = true;
    s.startRound();
    run(s, 60);
    expect(s.stats.shots).toBeGreaterThan(0);
    expect(s.stats.kills).toBeGreaterThan(0);
    expect(s.stats.accuracy).toBeGreaterThan(0.3);
  });

  it('restart fully resets the round state', () => {
    const s = new GameSession({ seed: 4 });
    s.startRound();
    run(s, 20);
    s.debugKillPlayer();
    run(s, 3);
    expect(s.fsm.state).toBe('gameover');
    expect(s.startRound()).toBe(true);
    expect(s.player.alive).toBe(true);
    expect(s.player.hp).toBe(s.player.maxHp);
    expect(s.stats.time).toBe(0);
    expect(s.stats.kills).toBe(0);
    expect(s.enemies.list.length).toBe(0);
    expect(s.projectiles.pool.activeCount).toBe(0);
    expect(s.director.elapsed).toBe(0);
  });
});
