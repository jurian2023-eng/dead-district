/**
 * Data-driven enemy archetypes. New zombie types = new entries; behaviour differences are
 * parameters (speed, reach, windup, telegraph …) except for the boss, which has its own
 * attack pattern state machine in EnemyManager (still pooled / flow-field driven).
 * Balancing values: docs/BALANCING.md.
 */
export type EnemyKind = 'walker' | 'runner' | 'brute' | 'butcher';

export interface EnemyTypeDef {
  id: EnemyKind;
  name: string;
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
  /** XP dropped on death */
  xp: number;
  scaleMin: number;
  scaleMax: number;
  staggerTime: number;
  /** the windup is shown as a ground warning ring (brute, boss) */
  telegraph?: boolean;
  /** hits never interrupt this enemy */
  noStagger?: boolean;
  boss?: boolean;
}

export const ENEMY_TYPES: Record<EnemyKind, EnemyTypeDef> = {
  walker: {
    id: 'walker',
    name: 'Walker',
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
    xp: 1,
    scaleMin: 0.92,
    scaleMax: 1.1,
    staggerTime: 0.16,
  },
  // fast, fragile, hunts in packs – slightly slower than the player so kiting stays possible
  runner: {
    id: 'runner',
    name: 'Runner',
    hp: 24,
    speedMin: 3.8,
    speedMax: 4.4,
    radius: 0.36,
    mass: 0.8,
    damage: 7,
    attackRange: 0.5,
    windup: 0.3,
    cooldown: 0.85,
    score: 15,
    xp: 2,
    scaleMin: 0.88,
    scaleMax: 0.98,
    staggerTime: 0.22,
  },
  // slow tank with a heavy, clearly telegraphed overhead smash
  brute: {
    id: 'brute',
    name: 'Brute',
    hp: 260,
    speedMin: 1.25,
    speedMax: 1.5,
    radius: 0.5, // × scale 1.5 → 0.75 m
    mass: 4,
    damage: 26,
    attackRange: 0.95,
    windup: 0.95,
    cooldown: 1.8,
    score: 60,
    xp: 8,
    scaleMin: 1.45,
    scaleMax: 1.55,
    staggerTime: 0.08,
    telegraph: true,
  },
  // THE BUTCHER – first boss (special attacks: see EnemyManager.thinkBoss)
  butcher: {
    id: 'butcher',
    name: 'The Butcher',
    hp: 2800,
    speedMin: 2.3,
    speedMax: 2.3,
    radius: 0.5, // × scale 2.1 → 1.05 m (fits through 4 m alleys)
    mass: 25,
    damage: 22,
    attackRange: 1.0,
    windup: 0.55,
    cooldown: 1.1,
    score: 1500,
    xp: 0,
    scaleMin: 2.1,
    scaleMax: 2.1,
    staggerTime: 0,
    telegraph: true,
    noStagger: true,
    boss: true,
  },
};

/** Boss attack pattern tuning (THE BUTCHER). */
export const BOSS = {
  /** time between special attacks (s), randomised in [min,max] */
  specialMin: 4.2,
  specialMax: 6.0,
  slamWindup: 1.1,
  slamRadius: 4.0,
  slamDamage: 32,
  slamRecover: 0.7,
  chargeWindup: 0.9,
  chargeSpeed: 12,
  chargeMaxTime: 1.2,
  chargeLength: 14.4, // speed × max time (telegraph length)
  chargeWidth: 3.4, // drawn lane = real contact width: 2 × (boss 1.05 + player 0.4 + 0.25)
  chargeDamage: 28,
  chargeRecover: 1.0, // stands still afterwards – punish window
  roarWindup: 0.9,
  roarAdds: 4,
  /** below this HP fraction: roar joins the rotation */
  phase2: 0.5,
  /** below this HP fraction: faster and more aggressive */
  enrage: 0.3,
  enrageSpeed: 1.25,
  enrageCooldown: 0.75,
  /** max duration of the boss fight before the round ends without victory (s) */
  timeLimit: 150,
  /** announcement before the boss appears (s) */
  introSec: 3.5,
};
