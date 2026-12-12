/** Central gameplay tuning. Values are data, so balancing never touches system code. */
export const VERSION = '0.2.0-alpha';

export const ROUND = {
  /** survival part; afterwards THE BUTCHER appears (boss fight, see BOSS.timeLimit) */
  durationSec: 300,
  deathToGameOverSec: 1.6,
};

export const PLAYER = {
  radius: 0.42,
  maxHp: 100,
  moveSpeed: 5.2,
  accel: 30,
  turnSpeed: 16, // rad/s
  hurtInvulnSec: 0.35,
};

export const CAMERA = {
  fov: 38,
  // 0.1.1: slightly flatter (~49° instead of ~54°) – better character silhouettes, same overview
  height: 15.5,
  distance: 13.5,
  followLambda: 6,
  lookAhead: 2.6,
};

export const SPAWN = {
  minDist: 19,
  maxDist: 36,
  baseMaxAlive: 6,
  maxAlivePerSec: 0.22,
  baseInterval: 2.0,
  intervalDecayPerSec: 0.0058,
  minInterval: 0.28,
  surgeEverySec: 60,
  hardCap: 160,
  // Phase 02 composition
  runnersFrom: 45,
  brutesFrom: 120,
  bossPhaseMaxAlive: 10,
  bossPhaseInterval: 2.4,
};

export const AUTO_AIM = { range: 17 };
