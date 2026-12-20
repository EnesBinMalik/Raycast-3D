/**
 * Core type definitions for RayCast 3D
 * Developed & Engineered by Enes Öztürk
 */

export type GameMode =
  | 'TITLE'
  | 'PLAYING'
  | 'PAUSED'
  | 'SECTOR_CLEAR'
  | 'VICTORY'
  | 'GAME_OVER';

export const enum WallType {
  EMPTY = 0,
  CIRCUIT = 1,
  SERVER = 2,
  HAZARD = 3,
  CORE = 4,
  GATE = 5,
}

export interface Vec2 {
  x: number;
  y: number;
}

export interface DroneDef {
  waypoints: Vec2[];
  speed: number;
  sightRange: number;
  fovCos: number;
  damage: number;
}

export interface DroneState {
  id: number;
  x: number;
  y: number;
  dirX: number;
  dirY: number;
  angle: number;
  waypoints: Vec2[];
  waypointIndex: number;
  speed: number;
  sightRange: number;
  fovCos: number;
  damage: number;
  alertLevel: number; // 0 = patrol, 0..1 = warning, 1 = full lock
  seeingPlayer: boolean;
  distToPlayer: number;
  bobPhase: number;
}

export interface PickupState {
  id: number;
  kind: 'KEY' | 'REPAIR';
  x: number;
  y: number;
  collected: boolean;
  phase: number;
}

export interface LevelDef {
  id: number;
  name: string;
  subtitle: string;
  grid: number[][];
  spawn: { x: number; y: number; angle: number };
  exit: { x: number; y: number };
  keys: Vec2[];
  repairs: Vec2[];
  drones: DroneDef[];
  /** Accent tint for subtle architectural variety across sectors */
  accentHex: string;
}

export interface HudSnapshot {
  mode: GameMode;
  sectorIndex: number;
  totalSectors: number;
  sectorName: string;
  sectorSubtitle: string;
  hp: number;
  maxHp: number;
  energy: number;
  maxEnergy: number;
  keysCollected: number;
  keysTotal: number;
  portalUnlocked: boolean;
  elapsedMs: number;
  sectorElapsedMs: number;
  bestTimeMs: number | null;
  isNewRecord: boolean;
  muted: boolean;
  droneAlert: number; // 0..1 max alert across all drones
  damageFlash: number; // 0..1
  pickupFlash: number; // 0..1
  pointerLocked: boolean;
  statusMessage: string | null;
  statusTone: 'info' | 'success' | 'warning' | 'danger';
  sprinting: boolean;
  fps: number;
}

export interface ControlInput {
  forward: boolean;
  backward: boolean;
  turnLeft: boolean;
  turnRight: boolean;
  strafeLeft: boolean;
  strafeRight: boolean;
  sprint: boolean;
}
