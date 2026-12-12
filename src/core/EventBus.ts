/** Minimal typed event bus for decoupling simulation from UI / audio / effects. */
export interface GameEvents {
  playerHit: { damage: number; hp: number };
  playerDied: Record<string, never>;
  zombieHit: { x: number; z: number; damage: number; dirX: number; dirZ: number; killed: boolean; crit?: boolean; kind?: string };
  zombieKilled: { x: number; z: number; total: number; type?: string; xp?: number };
  zombieAttack: { x: number; z: number; kind?: string };
  weaponFired: { x: number; z: number; dirX: number; dirZ: number; weapon?: string };
  weaponReload: { duration: number };
  // --- Phase 02: progression, loot, weapons, boss ---
  xpCollected: { amount: number; total: number };
  levelUp: { level: number; pending: number };
  upgradeChosen: { id: string; level: number };
  pickupSpawned: { kind: string; x: number; z: number };
  pickupCollected: { kind: string; x: number; z: number; amount: number };
  weaponSwitched: { id: string };
  weaponPickedUp: { id: string; isNew: boolean };
  weaponEmpty: { id: string };
  supplyDrop: { x: number; z: number };
  bossIncoming: Record<string, never>;
  bossSpawned: { x: number; z: number };
  bossTelegraph: { kind: 'slam' | 'charge' | 'roar'; x: number; z: number; dirX: number; dirZ: number };
  bossSlam: { x: number; z: number; radius: number; hit: boolean };
  bossCharge: { x: number; z: number; dirX: number; dirZ: number };
  bossRoar: { x: number; z: number; count: number };
  bossDefeated: { x: number; z: number };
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
