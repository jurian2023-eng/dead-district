/**
 * Data-driven enemy archetypes. New zombie types / bosses = new entries
 * (plus optional behaviour hooks in Phase 02+), not new system code.
 */
export interface EnemyTypeDef {
  id: string;
  hp: number;
  speedMin: number;
  speedMax: number;
  radius: number;
  mass: number; // affects knockback & separation
  damage: number;
  attackRange: number; // extra reach beyond touching distance
  windup: number;
  cooldown: number;
  score: number;
  scaleMin: number;
  scaleMax: number;
  staggerTime: number;
  boss?: boolean;
}

export const ENEMY_TYPES: Record<string, EnemyTypeDef> = {
  walker: {
    id: 'walker',
    hp: 42,
    speedMin: 1.55,
    speedMax: 2.45,
    radius: 0.4,
    mass: 1,
    damage: 11,
    attackRange: 0.55,
    windup: 0.42,
    cooldown: 1.05,
    score: 10,
    scaleMin: 0.92,
    scaleMax: 1.1,
    staggerTime: 0.16,
  },
};
