/** Minimal typed event bus for decoupling simulation from UI / audio / effects. */
export interface GameEvents {
  playerHit: { damage: number; hp: number };
  playerDied: Record<string, never>;
  zombieHit: { x: number; z: number; damage: number; dirX: number; dirZ: number; killed: boolean };
  zombieKilled: { x: number; z: number; total: number };
  zombieAttack: { x: number; z: number };
  weaponFired: { x: number; z: number; dirX: number; dirZ: number };
  weaponReload: { duration: number };
  bulletImpact: { x: number; z: number };
  stateChanged: { from: string; to: string };
  waveSurge: { level: number };
}

type Handler<T> = (payload: T) => void;

export class EventBus {
  private handlers: { [K in keyof GameEvents]?: Handler<GameEvents[K]>[] } = {};

  on<K extends keyof GameEvents>(type: K, fn: Handler<GameEvents[K]>): () => void {
    const list = (this.handlers[type] ??= []) as Handler<GameEvents[K]>[];
    list.push(fn);
    return () => {
      const i = list.indexOf(fn);
      if (i >= 0) list.splice(i, 1);
    };
  }

  emit<K extends keyof GameEvents>(type: K, payload: GameEvents[K]): void {
    const list = this.handlers[type] as Handler<GameEvents[K]>[] | undefined;
    if (!list) return;
    for (let i = 0; i < list.length; i++) list[i](payload);
  }
}
