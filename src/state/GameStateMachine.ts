import type { EventBus } from '../core/EventBus';

/** 'levelup': simulation paused while the player picks an upgrade card (Phase 02). */
export type GameStateId = 'boot' | 'menu' | 'playing' | 'paused' | 'levelup' | 'gameover' | 'victory';

const TRANSITIONS: Record<GameStateId, GameStateId[]> = {
  boot: ['menu'],
  menu: ['playing'],
  playing: ['paused', 'levelup', 'gameover', 'victory', 'menu'],
  paused: ['playing', 'menu'],
  levelup: ['playing', 'menu'],
  gameover: ['playing', 'menu'],
  victory: ['playing', 'menu'],
};

/** Explicit finite state machine: invalid transitions are rejected (and testable). */
export class GameStateMachine {
  private cur: GameStateId = 'boot';
  constructor(private readonly events?: EventBus) {}

  get state(): GameStateId {
    return this.cur;
  }

  can(to: GameStateId): boolean {
    return TRANSITIONS[this.cur].includes(to);
  }

  transition(to: GameStateId): boolean {
    if (!this.can(to)) return false;
    const from = this.cur;
    this.cur = to;
    this.events?.emit('stateChanged', { from, to });
    return true;
  }

  is(...s: GameStateId[]): boolean {
    return s.includes(this.cur);
  }
}
