/**
 * Real-Time DDA Raycasting Engine & Physics Controller
 * - Exact Digital Differential Analysis (no fisheye distortion)
 * - Textured Floor, Ceiling, and Walls with X/Y directional shading
 * - Emissive texture pass + exponential atmospheric distance fog
 * - 1D Z-Buffer depth-sorted 2.5D sprites (Data Keys, Repair Cells, Drones, Exit Vortex)
 * - Wall-sliding circle-vs-grid collision physics + Drone LOS ray checks
 * - Live Fog-of-War Tactical Radar mini-map renderer
 * - Zero external 3D dependencies
 *
 * Developed & Engineered by Enes Öztürk
 */

import { CyberAudioSynth } from './audio';
import { LEVELS } from './levels';
import { ProceduralTextureAtlas, TEX_SIZE, type ProceduralTexture } from './textures';
import {
  WallType,
  type ControlInput,
  type DroneState,
  type GameMode,
  type HudSnapshot,
  type LevelDef,
  type PickupState,
} from './types';

const STORAGE_BEST_TIME_KEY = 'raycast3d_enes_best_time_ms_v1';
const PLAYER_RADIUS = 0.24;
const MAX_HP = 100;
const MAX_ENERGY = 100;
const BASE_FOV_DEG = 66;
const SPRINT_FOV_DEG = 72;
const FOG_COLOR_R = 7;
const FOG_COLOR_G = 11;
const FOG_COLOR_B = 17;

interface SpriteDrawItem {
  x: number;
  y: number;
  kind: 'KEY' | 'REPAIR' | 'DRONE' | 'PORTAL';
  distSq: number;
  tex: ProceduralTexture | null;
  bobOffset: number;
  scale: number;
  spinPhase: number;
  alert: boolean;
  droneRef?: DroneState;
}

export class RayCastEngine {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private radarCanvas: HTMLCanvasElement | null = null;
  private radarCtx: CanvasRenderingContext2D | null = null;

  private readonly textures: ProceduralTextureAtlas;
  public readonly audio: CyberAudioSynth;

  private readonly onHudUpdate: (snapshot: HudSnapshot) => void;

  // Offscreen pixel buffer for crisp locked-60FPS software rasterization
  private renderW = 640;
  private renderH = 360;
  private imageData: ImageData;
  private pixels: Uint8ClampedArray;
  private buf32: Uint32Array;
  private zBuffer: Float32Array;

  // Reusable sprite list
  private spriteList: SpriteDrawItem[] = [];

  // Animation loop state
  private rafId: number | null = null;
  private lastTimestamp = 0;
  private worldTime = 0;
  private fpsAccum = 0;
  private fpsFrames = 0;
  private currentFps = 60;
  private lastHudPush = 0;

  // Game state
  private mode: GameMode = 'TITLE';
  private sectorIndex = 0;
  private level: LevelDef = LEVELS[0];
  private grid: number[][] = LEVELS[0].grid;
  private mapW = LEVELS[0].grid[0].length;
  private mapH = LEVELS[0].grid.length;
  private discovered: Uint8Array = new Uint8Array(1);

  // Player physics & camera
  private playerX = 1.5;
  private playerY = 1.5;
  private playerAngle = 0;
  private dirX = 1;
  private dirY = 0;
  private planeX = 0;
  private planeY = 0.65;
  private currentFovDeg = BASE_FOV_DEG;
  private bobTimer = 0;
  private bobOffset = 0;
  private prevStepSign = 1;

  // Player stats
  private hp = MAX_HP;
  private energy = MAX_ENERGY;
  private invulnTimer = 0;
  private damageFlash = 0;
  private pickupFlash = 0;
  private droneAlert = 0;
  private laserDrainAccum = 0;
  private elapsedMs = 0;
  private sectorElapsedMs = 0;
  private bestTimeMs: number | null = null;
  private isNewRecord = false;
  private sectorClearTimer = 0;

  // Entities
  private pickups: PickupState[] = [];
  private drones: DroneState[] = [];
  private keysCollected = 0;
  private keysTotal = 0;
  private portalUnlocked = false;

  // Status banner message
  private statusMessage: string | null = null;
  private statusTone: 'info' | 'success' | 'warning' | 'danger' = 'info';
  private statusTimer = 0;

  // Input state
  private input: ControlInput = {
    forward: false,
    backward: false,
    turnLeft: false,
    turnRight: false,
    strafeLeft: false,
    strafeRight: false,
    sprint: false,
  };
  private pointerLocked = false;
  private pendingMouseDeltaX = 0;
  private sprinting = false;

  // Title-screen flythrough orbit
  private titleOrbitAngle = 0;

  // Fast 256-entry fog table isn't needed with direct exp, precompute little-endian check
  private readonly isLittleEndian: boolean;

  constructor(
    canvas: HTMLCanvasElement,
    onHudUpdate: (snapshot: HudSnapshot) => void,
  ) {
    this.canvas = canvas;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) {
      throw new Error('2D Canvas context oluşturulamadı.');
    }
    this.ctx = ctx;
    this.onHudUpdate = onHudUpdate;

    this.textures = new ProceduralTextureAtlas();
    this.audio = new CyberAudioSynth();

    // Detect host endianness for packed Uint32 writes
    const testBuf = new ArrayBuffer(4);
    new Uint8Array(testBuf).set([1, 2, 3, 4]);
    this.isLittleEndian = new Uint32Array(testBuf)[0] === 0x04030201;

    this.imageData = this.ctx.createImageData(this.renderW, this.renderH);
    this.pixels = this.imageData.data;
    this.buf32 = new Uint32Array(this.pixels.buffer);
    this.zBuffer = new Float32Array(this.renderW);

    this.bestTimeMs = this.loadBestTime();
    this.loadSector(0, true);
    this.resize();
    this.pushHud(true);
  }

  public setRadarCanvas(canvas: HTMLCanvasElement | null): void {
    this.radarCanvas = canvas;
    this.radarCtx = canvas ? canvas.getContext('2d') : null;
  }

  private loadBestTime(): number | null {
    try {
      const raw = window.localStorage.getItem(STORAGE_BEST_TIME_KEY);
      if (!raw) return null;
      const num = Number(raw);
      return Number.isFinite(num) && num > 0 ? num : null;
    } catch {
      return null;
    }
  }

  private saveBestTime(ms: number): void {
    try {
      window.localStorage.setItem(STORAGE_BEST_TIME_KEY, String(Math.round(ms)));
    } catch {
      // Ignore storage quota/privacy failures
    }
  }

  private packRGBA(r: number, g: number, b: number, a = 255): number {
    if (this.isLittleEndian) {
      return (a << 24) | (b << 16) | (g << 8) | r;
    }
    return (r << 24) | (g << 16) | (b << 8) | a;
  }

  public resize(): void {
    const parent = this.canvas.parentElement;
    const vw = parent ? parent.clientWidth : window.innerWidth;
    const vh = parent ? parent.clientHeight : window.innerHeight;
    if (vw <= 0 || vh <= 0) return;

    const aspect = vw / vh;
    // Balanced internal resolution for sharp pixels and locked 60 FPS
    const targetW = Math.max(360, Math.min(720, Math.round(vw * 0.58)));
    const targetH = Math.max(240, Math.min(480, Math.round(targetW / aspect)));

    if (targetW !== this.renderW || targetH !== this.renderH) {
      this.renderW = targetW;
      this.renderH = targetH;
      this.canvas.width = this.renderW;
      this.canvas.height = this.renderH;
      this.imageData = this.ctx.createImageData(this.renderW, this.renderH);
      this.pixels = this.imageData.data;
      this.buf32 = new Uint32Array(this.pixels.buffer);
      this.zBuffer = new Float32Array(this.renderW);
    }
  }

  public start(): void {
    if (this.rafId !== null) return;
    this.lastTimestamp = performance.now();
    const loop = (now: number) => {
      const rawDt = (now - this.lastTimestamp) / 1000;
      this.lastTimestamp = now;
      const dt = Math.min(0.05, Math.max(0.001, rawDt));

      this.fpsAccum += rawDt;
      this.fpsFrames++;
      if (this.fpsAccum >= 0.5) {
        this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
        this.fpsAccum = 0;
        this.fpsFrames = 0;
      }

      this.update(dt);
      this.render();
      if (this.mode === 'PLAYING' || this.mode === 'PAUSED') {
        this.renderRadar();
      }

      if (now - this.lastHudPush >= 65) {
        this.pushHud(false);
        this.lastHudPush = now;
      }

      this.rafId = window.requestAnimationFrame(loop);
    };
    this.rafId = window.requestAnimationFrame(loop);
  }

  public stop(): void {
    if (this.rafId !== null) {
      window.cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }
    this.audio.setAmbientActive(false);
    this.exitPointerLock();
  }

  public dispose(): void {
    this.stop();
    this.audio.dispose();
  }

  public startNewGame(): void {
    this.audio.unlock();
    this.hp = MAX_HP;
    this.energy = MAX_ENERGY;
    this.elapsedMs = 0;
    this.isNewRecord = false;
    this.loadSector(0, true);
    this.mode = 'PLAYING';
    this.audio.setAmbientActive(true);
    this.showBanner('KATMAN 1 — Tüm kuantum anahtarlarını topla', 'info', 2.8);
    this.pushHud(true);
  }

  public restartCurrentSector(): void {
    this.audio.unlock();
    this.hp = Math.max(this.hp, 65);
    this.energy = MAX_ENERGY;
    this.loadSector(this.sectorIndex, true);
    this.mode = 'PLAYING';
    this.audio.setAmbientActive(true);
    this.showBanner(`${this.level.name} yeniden başlatıldı`, 'info', 2.0);
    this.pushHud(true);
  }

  public togglePause(): void {
    if (this.mode === 'PLAYING') {
      this.mode = 'PAUSED';
      this.audio.setAmbientActive(false);
      this.exitPointerLock();
      this.resetInputs();
      this.pushHud(true);
    } else if (this.mode === 'PAUSED') {
      this.mode = 'PLAYING';
      this.audio.unlock();
      this.audio.setAmbientActive(true);
      this.lastTimestamp = performance.now();
      this.pushHud(true);
    }
  }

  public returnToTitle(): void {
    this.mode = 'TITLE';
    this.audio.setAmbientActive(false);
    this.exitPointerLock();
    this.resetInputs();
    this.loadSector(0, true);
    this.pushHud(true);
  }

  public toggleMute(): void {
    this.audio.unlock();
    const next = !this.audio.isMuted();
    this.audio.setMuted(next);
    if (!next && this.mode === 'PLAYING') {
      this.audio.setAmbientActive(true);
    }
    this.pushHud(true);
  }

  public setControl(key: keyof ControlInput, pressed: boolean): void {
    this.input[key] = pressed;
  }

  public resetInputs(): void {
    this.input.forward = false;
    this.input.backward = false;
    this.input.turnLeft = false;
    this.input.turnRight = false;
    this.input.strafeLeft = false;
    this.input.strafeRight = false;
    this.input.sprint = false;
  }

  public addLookDelta(dx: number): void {
    if (this.mode !== 'PLAYING') return;
    this.pendingMouseDeltaX += dx;
  }

  public setPointerLocked(locked: boolean): void {
    this.pointerLocked = locked;
    this.pushHud(true);
  }

  public requestPointerLock(): void {
    if (this.mode !== 'PLAYING') return;
    try {
      if (this.canvas.requestPointerLock) {
        const res = this.canvas.requestPointerLock() as unknown as Promise<void> | undefined;
        if (res && typeof res.catch === 'function') {
          res.catch(() => {});
        }
      }
    } catch {
      // Fallback gracefully when iframe forbids pointer lock
    }
  }

  private exitPointerLock(): void {
    try {
      if (document.pointerLockElement && document.exitPointerLock) {
        document.exitPointerLock();
      }
    } catch {
      // Ignore
    }
  }

  private loadSector(index: number, resetTimer: boolean): void {
    this.sectorIndex = Math.max(0, Math.min(LEVELS.length - 1, index));
    this.level = LEVELS[this.sectorIndex];
    this.grid = this.level.grid;
    this.mapH = this.grid.length;
    this.mapW = this.grid[0].length;
    this.discovered = new Uint8Array(this.mapW * this.mapH);

    this.playerX = this.level.spawn.x;
    this.playerY = this.level.spawn.y;
    this.playerAngle = this.level.spawn.angle;
    this.updateCameraVectors(BASE_FOV_DEG);

    this.bobTimer = 0;
    this.bobOffset = 0;
    this.invulnTimer = 0.6;
    this.damageFlash = 0;
    this.pickupFlash = 0;
    this.droneAlert = 0;
    this.laserDrainAccum = 0;
    if (resetTimer) {
      this.sectorElapsedMs = 0;
    }

    this.pickups = [];
    let pid = 0;
    for (const k of this.level.keys) {
      this.pickups.push({
        id: pid++,
        kind: 'KEY',
        x: k.x,
        y: k.y,
        collected: false,
        phase: Math.random() * Math.PI * 2,
      });
    }
    for (const r of this.level.repairs) {
      this.pickups.push({
        id: pid++,
        kind: 'REPAIR',
        x: r.x,
        y: r.y,
        collected: false,
        phase: Math.random() * Math.PI * 2,
      });
    }

    this.keysTotal = this.level.keys.length;
    this.keysCollected = 0;
    this.portalUnlocked = false;

    this.drones = this.level.drones.map((def, idx) => {
      const start = def.waypoints[0];
      const next = def.waypoints[1 % def.waypoints.length];
      const angle = Math.atan2(next.y - start.y, next.x - start.x);
      return {
        id: idx,
        x: start.x,
        y: start.y,
        dirX: Math.cos(angle),
        dirY: Math.sin(angle),
        angle,
        waypoints: def.waypoints,
        waypointIndex: 1 % def.waypoints.length,
        speed: def.speed,
        sightRange: def.sightRange,
        fovCos: def.fovCos,
        damage: def.damage,
        alertLevel: 0,
        seeingPlayer: false,
        distToPlayer: 99,
        bobPhase: idx * 1.4,
      };
    });

    this.markDiscoveredAround(this.playerX, this.playerY, 4.2);
  }

  private showBanner(
    msg: string,
    tone: 'info' | 'success' | 'warning' | 'danger',
    duration = 2.4,
  ): void {
    this.statusMessage = msg;
    this.statusTone = tone;
    this.statusTimer = duration;
  }

  private updateCameraVectors(fovDeg: number): void {
    this.dirX = Math.cos(this.playerAngle);
    this.dirY = Math.sin(this.playerAngle);
    // Perspective camera plane length = tan(FOV / 2)
    const planeLen = Math.tan((fovDeg * Math.PI) / 360);
    // Perpendicular vector (screen right)
    this.planeX = -this.dirY * planeLen;
    this.planeY = this.dirX * planeLen;
  }

  private isSolid(cx: number, cy: number): boolean {
    if (cx < 0 || cy < 0 || cx >= this.mapW || cy >= this.mapH) return true;
    return this.grid[cy][cx] !== WallType.EMPTY;
  }

  private tryMovePlayer(dx: number, dy: number): void {
    // Wall-sliding collision resolution (independent X and Y axes with radius)
    const targetX = this.playerX + dx;
    if (!this.collidesCircle(targetX, this.playerY, PLAYER_RADIUS)) {
      this.playerX = targetX;
    }

    const targetY = this.playerY + dy;
    if (!this.collidesCircle(this.playerX, targetY, PLAYER_RADIUS)) {
      this.playerY = targetY;
    }
  }

  private collidesCircle(x: number, y: number, r: number): boolean {
    const minX = Math.floor(x - r);
    const maxX = Math.floor(x + r);
    const minY = Math.floor(y - r);
    const maxY = Math.floor(y + r);

    for (let cy = minY; cy <= maxY; cy++) {
      for (let cx = minX; cx <= maxX; cx++) {
        if (!this.isSolid(cx, cy)) continue;
        // Closest point on cell AABB to player circle center
        const closestX = Math.max(cx, Math.min(x, cx + 1));
        const closestY = Math.max(cy, Math.min(y, cy + 1));
        const ddx = x - closestX;
        const ddy = y - closestY;
        if (ddx * ddx + ddy * ddy < r * r) {
          return true;
        }
      }
    }
    return false;
  }

  private markDiscoveredAround(px: number, py: number, radius: number): void {
    const minX = Math.max(0, Math.floor(px - radius));
    const maxX = Math.min(this.mapW - 1, Math.floor(px + radius));
    const minY = Math.max(0, Math.floor(py - radius));
    const maxY = Math.min(this.mapH - 1, Math.floor(py + radius));
    const r2 = radius * radius;
    for (let y = minY; y <= maxY; y++) {
      for (let x = minX; x <= maxX; x++) {
        const dx = x + 0.5 - px;
        const dy = y + 0.5 - py;
        if (dx * dx + dy * dy <= r2) {
          this.discovered[y * this.mapW + x] = 1;
        }
      }
    }
  }

  /** Cast a lightweight DDA visibility ray between two world points */
  private hasLineOfSight(ax: number, ay: number, bx: number, by: number): boolean {
    const dx = bx - ax;
    const dy = by - ay;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.05) return true;
    const rdx = dx / dist;
    const rdy = dy / dist;

    let mapX = Math.floor(ax);
    let mapY = Math.floor(ay);
    const deltaDistX = rdx === 0 ? 1e30 : Math.abs(1 / rdx);
    const deltaDistY = rdy === 0 ? 1e30 : Math.abs(1 / rdy);

    let stepX: number;
    let stepY: number;
    let sideDistX: number;
    let sideDistY: number;

    if (rdx < 0) {
      stepX = -1;
      sideDistX = (ax - mapX) * deltaDistX;
    } else {
      stepX = 1;
      sideDistX = (mapX + 1.0 - ax) * deltaDistX;
    }
    if (rdy < 0) {
      stepY = -1;
      sideDistY = (ay - mapY) * deltaDistY;
    } else {
      stepY = 1;
      sideDistY = (mapY + 1.0 - ay) * deltaDistY;
    }

    let traveled = 0;
    for (let i = 0; i < 48; i++) {
      if (sideDistX < sideDistY) {
        traveled = sideDistX;
        sideDistX += deltaDistX;
        mapX += stepX;
      } else {
        traveled = sideDistY;
        sideDistY += deltaDistY;
        mapY += stepY;
      }
      if (traveled >= dist) return true;
      if (this.isSolid(mapX, mapY)) return false;
    }
    return true;
  }

  private applyDamage(amount: number, sourceX?: number, sourceY?: number): void {
    if (this.invulnTimer > 0 || this.mode !== 'PLAYING') return;
    this.hp = Math.max(0, this.hp - amount);
    this.invulnTimer = 0.85;
    this.damageFlash = 1.0;
    this.audio.playDamage();

    if (sourceX !== undefined && sourceY !== undefined) {
      const kx = this.playerX - sourceX;
      const ky = this.playerY - sourceY;
      const kd = Math.hypot(kx, ky) || 1;
      this.tryMovePlayer((kx / kd) * 0.42, (ky / kd) * 0.42);
    }

    if (this.hp <= 0) {
      this.mode = 'GAME_OVER';
      this.audio.setAmbientActive(false);
      this.audio.playGameOver();
      this.exitPointerLock();
      this.resetInputs();
      this.pushHud(true);
    } else {
      this.showBanner(`GÜVENLİK İHLALİ — Sistem Bütünlüğü %${Math.round(this.hp)}`, 'danger', 1.6);
    }
  }

  private update(dt: number): void {
    this.worldTime += dt;

    // Animated ambient camera showcase behind the start menu (smooth loop around core)
    if (this.mode === 'TITLE') {
      this.titleOrbitAngle += dt * 0.24;
      const cx = 5.5;
      const cy = 5.5;
      const orbitR = 1.38;
      this.playerX = cx + Math.cos(this.titleOrbitAngle) * orbitR;
      this.playerY = cy + Math.sin(this.titleOrbitAngle) * orbitR;
      // Tangent look angle tilted slightly inward toward the core & distant corridors
      this.playerAngle =
        this.titleOrbitAngle + Math.PI * 0.68 + Math.sin(this.worldTime * 0.45) * 0.14;
      this.updateCameraVectors(BASE_FOV_DEG);
      for (const d of this.drones) {
        d.bobPhase += dt * 2.4;
      }
      for (const p of this.pickups) {
        p.phase += dt * 2.6;
      }
      return;
    }

    if (this.mode === 'SECTOR_CLEAR') {
      this.sectorClearTimer -= dt;
      this.pickupFlash = Math.max(0, this.pickupFlash - dt * 1.6);
      if (this.sectorClearTimer <= 0) {
        this.loadSector(this.sectorIndex + 1, true);
        this.mode = 'PLAYING';
        this.showBanner(`${this.level.name} — ${this.level.subtitle}`, 'info', 2.8);
        this.pushHud(true);
      }
      return;
    }

    if (this.mode !== 'PLAYING') {
      this.damageFlash = Math.max(0, this.damageFlash - dt * 2.5);
      return;
    }

    // Active gameplay timers
    this.elapsedMs += dt * 1000;
    this.sectorElapsedMs += dt * 1000;
    if (this.invulnTimer > 0) this.invulnTimer -= dt;
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.8);
    this.pickupFlash = Math.max(0, this.pickupFlash - dt * 2.4);

    if (this.statusTimer > 0) {
      this.statusTimer -= dt;
      if (this.statusTimer <= 0) {
        this.statusMessage = null;
      }
    }

    // Turning (keyboard + mouse drag / pointer lock)
    const turnSpeed = 2.45;
    if (this.input.turnLeft) this.playerAngle -= turnSpeed * dt;
    if (this.input.turnRight) this.playerAngle += turnSpeed * dt;
    if (this.pendingMouseDeltaX !== 0) {
      this.playerAngle += this.pendingMouseDeltaX * 0.0029;
      this.pendingMouseDeltaX = 0;
    }

    // Movement vector
    let moveForward = 0;
    let moveStrafe = 0;
    if (this.input.forward) moveForward += 1;
    if (this.input.backward) moveForward -= 1;
    if (this.input.strafeRight) moveStrafe += 1;
    if (this.input.strafeLeft) moveStrafe -= 1;

    const moving = moveForward !== 0 || moveStrafe !== 0;
    const wantsSprint = this.input.sprint && moving && this.energy > 4;
    this.sprinting = wantsSprint;

    if (this.sprinting) {
      this.energy = Math.max(0, this.energy - 34 * dt);
    } else {
      this.energy = Math.min(MAX_ENERGY, this.energy + 21 * dt);
    }

    // Smooth FOV sprint kick
    const targetFov = this.sprinting ? SPRINT_FOV_DEG : BASE_FOV_DEG;
    this.currentFovDeg += (targetFov - this.currentFovDeg) * Math.min(1, dt * 8);
    this.updateCameraVectors(this.currentFovDeg);

    const speed = this.sprinting ? 5.15 : 3.25;
    if (moving) {
      const len = Math.hypot(moveForward, moveStrafe);
      moveForward /= len;
      moveStrafe /= len;
      const vx = (this.dirX * moveForward - this.dirY * moveStrafe) * speed * dt;
      const vy = (this.dirY * moveForward + this.dirX * moveStrafe) * speed * dt;
      this.tryMovePlayer(vx, vy);

      // Head-bob & footstep audio cadence
      const bobRate = this.sprinting ? 14.5 : 9.8;
      this.bobTimer += dt * bobRate;
      const wave = Math.sin(this.bobTimer);
      this.bobOffset = wave * (this.sprinting ? 0.032 : 0.02);
      const stepSign = Math.cos(this.bobTimer);
      if (this.prevStepSign >= 0 && stepSign < 0) {
        this.audio.playFootstep(this.sprinting);
      }
      this.prevStepSign = stepSign;
    } else {
      this.bobOffset *= Math.pow(0.001, dt);
    }

    // Update fog-of-war radar memory
    this.markDiscoveredAround(this.playerX, this.playerY, 4.4);

    // Pickups (Data Keys & Repair Nodes)
    for (const p of this.pickups) {
      if (p.collected) continue;
      p.phase += dt * 3.1;
      const d = Math.hypot(p.x - this.playerX, p.y - this.playerY);
      if (d < 0.62) {
        p.collected = true;
        this.pickupFlash = 0.85;
        if (p.kind === 'KEY') {
          this.keysCollected++;
          this.audio.playKeyPickup();
          if (this.keysCollected >= this.keysTotal && !this.portalUnlocked) {
            this.portalUnlocked = true;
            this.audio.playPortalUnlocked();
            this.showBanner(
              'TÜM ANAHTARLAR TOPLANDI — Çıkış Portalı aktif!',
              'success',
              4.0,
            );
          } else {
            this.showBanner(
              `Kuantum Anahtarı alındı (${this.keysCollected}/${this.keysTotal})`,
              'info',
              2.0,
            );
          }
        } else {
          const heal = Math.min(30, MAX_HP - this.hp);
          this.hp = Math.min(MAX_HP, this.hp + 30);
          this.audio.playRepairPickup();
          this.showBanner(
            heal > 0 ? `Onarım Hücresi: +${Math.round(heal)} HP` : 'Sistem Bütünlüğü zaten %100',
            'success',
            2.0,
          );
        }
        this.pushHud(true);
      }
    }

    // Exit Gateway check
    if (this.portalUnlocked) {
      const distExit = Math.hypot(
        this.level.exit.x - this.playerX,
        this.level.exit.y - this.playerY,
      );
      if (distExit < 0.82) {
        if (this.sectorIndex >= LEVELS.length - 1) {
          // Campaign victory!
          this.mode = 'VICTORY';
          this.audio.setAmbientActive(false);
          this.audio.playVictory();
          this.exitPointerLock();
          this.resetInputs();
          if (this.bestTimeMs === null || this.elapsedMs < this.bestTimeMs) {
            this.bestTimeMs = this.elapsedMs;
            this.isNewRecord = true;
            this.saveBestTime(this.elapsedMs);
          }
          this.pushHud(true);
          return;
        } else {
          // Advance to next sector
          this.mode = 'SECTOR_CLEAR';
          this.sectorClearTimer = 1.65;
          this.pickupFlash = 1.0;
          this.audio.playSectorClear();
          this.hp = Math.min(MAX_HP, this.hp + 15);
          this.pushHud(true);
          return;
        }
      }
    }

    // Update patrolling Security Drones & LOS laser checks
    let maxAlert = 0;
    let lockedByAny = false;

    for (const d of this.drones) {
      d.bobPhase += dt * 3.0;
      const dxToP = this.playerX - d.x;
      const dyToP = this.playerY - d.y;
      const distToP = Math.hypot(dxToP, dyToP);
      d.distToPlayer = distToP;

      // Check drone sight cone & LOS ray
      let seesPlayer = false;
      if (distToP < d.sightRange) {
        const inv = 1 / Math.max(0.001, distToP);
        const dot = (dxToP * inv) * d.dirX + (dyToP * inv) * d.dirY;
        const closeProximity = distToP < 2.1;
        if ((dot >= d.fovCos || closeProximity) && this.hasLineOfSight(d.x, d.y, this.playerX, this.playerY)) {
          seesPlayer = true;
        }
      }
      d.seeingPlayer = seesPlayer;

      if (seesPlayer) {
        d.alertLevel = Math.min(1, d.alertLevel + dt * 2.2);
        // Smoothly turn eye toward player when locked
        const targetAngle = Math.atan2(dyToP, dxToP);
        let diff = targetAngle - d.angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        d.angle += diff * Math.min(1, dt * 4.5);
        d.dirX = Math.cos(d.angle);
        d.dirY = Math.sin(d.angle);

        // Move cautiously toward player while chasing
        const chaseStep = d.speed * 0.72 * dt;
        const nx = d.x + (dxToP / Math.max(0.001, distToP)) * chaseStep;
        const ny = d.y + (dyToP / Math.max(0.001, distToP)) * chaseStep;
        if (!this.collidesCircle(nx, d.y, 0.28)) d.x = nx;
        if (!this.collidesCircle(d.x, ny, 0.28)) d.y = ny;

        if (d.alertLevel > 0.78 && distToP < 4.2) {
          lockedByAny = true;
        }
      } else {
        d.alertLevel = Math.max(0, d.alertLevel - dt * 1.15);
        // Normal waypoint patrol
        const wp = d.waypoints[d.waypointIndex];
        const wx = wp.x - d.x;
        const wy = wp.y - d.y;
        const wDist = Math.hypot(wx, wy);
        if (wDist < 0.14) {
          d.waypointIndex = (d.waypointIndex + 1) % d.waypoints.length;
        } else {
          const step = Math.min(wDist, d.speed * dt);
          const targetAngle = Math.atan2(wy, wx);
          let diff = targetAngle - d.angle;
          while (diff > Math.PI) diff -= Math.PI * 2;
          while (diff < -Math.PI) diff += Math.PI * 2;
          d.angle += diff * Math.min(1, dt * 6.0);
          d.dirX = Math.cos(d.angle);
          d.dirY = Math.sin(d.angle);
          d.x += (wx / wDist) * step;
          d.y += (wy / wDist) * step;
        }
      }

      if (d.alertLevel > maxAlert) maxAlert = d.alertLevel;

      // Direct physical contact damage
      if (distToP < 0.6) {
        this.applyDamage(d.damage, d.x, d.y);
      }
    }

    this.droneAlert = maxAlert;
    if (maxAlert > 0.25) {
      this.audio.playLaserAlert(maxAlert);
    }

    // Sustained close laser lock damage (fair telegraph)
    if (lockedByAny) {
      this.laserDrainAccum += dt;
      if (this.laserDrainAccum >= 0.72) {
        this.laserDrainAccum = 0;
        this.applyDamage(8);
      }
    } else {
      this.laserDrainAccum = Math.max(0, this.laserDrainAccum - dt);
    }
  }

  private render(): void {
    const w = this.renderW;
    const h = this.renderH;
    const buf = this.buf32;
    const zBuf = this.zBuffer;
    const halfH = h >> 1;
    const horizonOffset = Math.round(this.bobOffset * h * 0.6);
    const horizon = halfH + horizonOffset;

    const rayDirX0 = this.dirX - this.planeX;
    const rayDirY0 = this.dirY - this.planeY;
    const rayDirX1 = this.dirX + this.planeX;
    const rayDirY1 = this.dirY + this.planeY;

    const floorTex = this.textures.floor;
    const ceilTex = this.textures.ceiling;
    const fogColorPacked = this.packRGBA(FOG_COLOR_R, FOG_COLOR_G, FOG_COLOR_B, 255);
    const posZ = 0.5 * h;
    const fogDensity = 0.145;

    // 1. Textured Floor & Ceiling Casting with exponential distance fog
    for (let y = 0; y < h; y++) {
      const p = y - horizon;
      const rowStart = y * w;
      if (p === 0) {
        buf.fill(fogColorPacked, rowStart, rowStart + w);
        continue;
      }

      const isFloor = p > 0;
      const rowDist = posZ / (isFloor ? p : -p);

      if (rowDist > 16.5) {
        buf.fill(fogColorPacked, rowStart, rowStart + w);
        continue;
      }

      const fogFactor = Math.exp(-rowDist * fogDensity);
      const tex = isFloor ? floorTex : ceilTex;

      const stepX = (rowDist * (rayDirX1 - rayDirX0)) / w;
      const stepY = (rowDist * (rayDirY1 - rayDirY0)) / w;
      let fx = this.playerX + rowDist * rayDirX0;
      let fy = this.playerY + rowDist * rayDirY0;

      for (let x = 0; x < w; x++) {
        const tx = ((fx * TEX_SIZE) | 0) & 63;
        const ty = ((fy * TEX_SIZE) | 0) & 63;
        const ti = (ty << 6) + tx;

        const em = tex.emissive[ti];
        // Emissive floor/ceiling strips cut cleanly through fog
        const light = em > 0 ? Math.max(fogFactor, (em / 255) * 0.72 * Math.exp(-rowDist * 0.06)) : fogFactor;
        const iLight = 1 - light;

        const r = (tex.r[ti] * light + FOG_COLOR_R * iLight) | 0;
        const g = (tex.g[ti] * light + FOG_COLOR_G * iLight) | 0;
        const b = (tex.b[ti] * light + FOG_COLOR_B * iLight) | 0;

        buf[rowStart + x] = this.isLittleEndian
          ? (0xff000000 | (b << 16) | (g << 8) | r)
          : ((r << 24) | (g << 16) | (b << 8) | 0xff);

        fx += stepX;
        fy += stepY;
      }
    }

    // 2. DDA Wall Raycasting (Zero fisheye distortion)
    const grid = this.grid;
    const mapW = this.mapW;
    const mapH = this.mapH;
    const pulse = 0.86 + 0.14 * Math.sin(this.worldTime * 4.2);

    for (let x = 0; x < w; x++) {
      const cameraX = (2 * x) / w - 1;
      const rayDirX = this.dirX + this.planeX * cameraX;
      const rayDirY = this.dirY + this.planeY * cameraX;

      let mapX = this.playerX | 0;
      let mapY = this.playerY | 0;

      const deltaDistX = rayDirX === 0 ? 1e30 : Math.abs(1 / rayDirX);
      const deltaDistY = rayDirY === 0 ? 1e30 : Math.abs(1 / rayDirY);

      let stepX: number;
      let stepY: number;
      let sideDistX: number;
      let sideDistY: number;

      if (rayDirX < 0) {
        stepX = -1;
        sideDistX = (this.playerX - mapX) * deltaDistX;
      } else {
        stepX = 1;
        sideDistX = (mapX + 1.0 - this.playerX) * deltaDistX;
      }
      if (rayDirY < 0) {
        stepY = -1;
        sideDistY = (this.playerY - mapY) * deltaDistY;
      } else {
        stepY = 1;
        sideDistY = (mapY + 1.0 - this.playerY) * deltaDistY;
      }

      let hit = 0;
      let side = 0;
      let wallId = 1;

      for (let i = 0; i < 64; i++) {
        if (sideDistX < sideDistY) {
          sideDistX += deltaDistX;
          mapX += stepX;
          side = 0;
        } else {
          sideDistY += deltaDistY;
          mapY += stepY;
          side = 1;
        }
        if (mapX < 0 || mapY < 0 || mapX >= mapW || mapY >= mapH) {
          hit = 1;
          wallId = 1;
          break;
        }
        const cell = grid[mapY][mapX];
        if (cell > 0) {
          hit = 1;
          wallId = cell;
          break;
        }
      }

      if (!hit) {
        zBuf[x] = 1e30;
        continue;
      }

      // Exact perpendicular wall distance prevents fisheye distortion
      const perpWallDist = Math.max(
        0.04,
        side === 0 ? sideDistX - deltaDistX : sideDistY - deltaDistY,
      );
      zBuf[x] = perpWallDist;

      const lineHeight = (h / perpWallDist) | 0;
      let drawStart = ((-lineHeight) >> 1) + horizon;
      let drawEnd = (lineHeight >> 1) + horizon;
      if (drawStart < 0) drawStart = 0;
      if (drawEnd >= h) drawEnd = h - 1;

      // Exact wall hit UV coordinate
      let wallX =
        side === 0
          ? this.playerY + perpWallDist * rayDirY
          : this.playerX + perpWallDist * rayDirX;
      wallX -= Math.floor(wallX);

      let texX = (wallX * TEX_SIZE) | 0;
      if (side === 0 && rayDirX > 0) texX = TEX_SIZE - texX - 1;
      if (side === 1 && rayDirY < 0) texX = TEX_SIZE - texX - 1;

      const tex =
        wallId === WallType.GATE && this.portalUnlocked
          ? this.textures.gateUnlocked
          : this.textures.walls[wallId] || this.textures.walls[1];

      const step = TEX_SIZE / Math.max(1, lineHeight);
      let texPos = (drawStart - horizon + (lineHeight >> 1)) * step;

      // X/Y directional lighting contrast + distance fog
      const sideShade = side === 1 ? 0.72 : 1.0;
      const fogFactor = Math.exp(-perpWallDist * 0.13);
      const baseLight = fogFactor * sideShade;
      const emFog = Math.exp(-perpWallDist * 0.045);

      for (let y = drawStart; y <= drawEnd; y++) {
        const texY = (texPos | 0) & 63;
        texPos += step;
        const ti = (texY << 6) + texX;

        const em = tex.emissive[ti];
        let light: number;
        if (em > 0) {
          const emStrength = (em / 255) * (wallId === WallType.GATE ? pulse : 1);
          light = Math.max(baseLight, emStrength * emFog * 1.15);
          if (light > 1.25) light = 1.25;
        } else {
          light = baseLight;
        }

        const fogMix = Math.min(1, light);
        const iMix = 1 - fogMix;
        const r = Math.min(255, (tex.r[ti] * light + FOG_COLOR_R * iMix) | 0);
        const g = Math.min(255, (tex.g[ti] * light + FOG_COLOR_G * iMix) | 0);
        const b = Math.min(255, (tex.b[ti] * light + FOG_COLOR_B * iMix) | 0);

        buf[y * w + x] = this.isLittleEndian
          ? (0xff000000 | (b << 16) | (g << 8) | r)
          : ((r << 24) | (g << 16) | (b << 8) | 0xff);
      }
    }

    // 3. Build 2.5D Sprite List & Depth Sort (Back-to-Front)
    const sprites = this.spriteList;
    sprites.length = 0;

    for (const p of this.pickups) {
      if (p.collected) continue;
      const dx = p.x - this.playerX;
      const dy = p.y - this.playerY;
      sprites.push({
        x: p.x,
        y: p.y,
        kind: p.kind,
        distSq: dx * dx + dy * dy,
        tex: p.kind === 'KEY' ? this.textures.keySprite : this.textures.repairSprite,
        bobOffset: Math.sin(p.phase) * 0.14,
        scale: p.kind === 'KEY' ? 0.56 : 0.48,
        spinPhase: p.phase,
        alert: false,
      });
    }

    for (const d of this.drones) {
      const dx = d.x - this.playerX;
      const dy = d.y - this.playerY;
      sprites.push({
        x: d.x,
        y: d.y,
        kind: 'DRONE',
        distSq: dx * dx + dy * dy,
        tex: d.alertLevel > 0.35 ? this.textures.droneAlert : this.textures.dronePatrol,
        bobOffset: Math.sin(d.bobPhase) * 0.08 + 0.06,
        scale: 0.72,
        spinPhase: 0,
        alert: d.alertLevel > 0.35,
        droneRef: d,
      });
    }

    // Exit Portal energy beacon sprite right in front of the gate
    {
      const dx = this.level.exit.x - this.playerX;
      const dy = this.level.exit.y - this.playerY;
      sprites.push({
        x: this.level.exit.x,
        y: this.level.exit.y,
        kind: 'PORTAL',
        distSq: dx * dx + dy * dy,
        tex: null,
        bobOffset: 0,
        scale: 1.0,
        spinPhase: this.worldTime,
        alert: this.portalUnlocked,
      });
    }

    sprites.sort((a, b) => b.distSq - a.distSq);

    const invDet = 1.0 / (this.planeX * this.dirY - this.dirX * this.planeY);

    for (let i = 0; i < sprites.length; i++) {
      const sp = sprites[i];
      const spX = sp.x - this.playerX;
      const spY = sp.y - this.playerY;

      const transformX = invDet * (this.dirY * spX - this.dirX * spY);
      const transformY = invDet * (-this.planeY * spX + this.planeX * spY);
      if (transformY <= 0.12) continue;

      const spriteScreenX = ((w >> 1) * (1 + transformX / transformY)) | 0;

      // Render dynamic glowing vortex portal rings directly into the pixel buffer with Z-Buffer!
      if (sp.kind === 'PORTAL') {
        const size = Math.abs((h / transformY) * 0.88) | 0;
        const drawStartY = Math.max(0, ((-size) >> 1) + horizon);
        const drawEndY = Math.min(h - 1, (size >> 1) + horizon);
        const drawStartX = Math.max(0, ((-size) >> 1) + spriteScreenX);
        const drawEndX = Math.min(w - 1, (size >> 1) + spriteScreenX);
        const fog = Math.exp(-transformY * 0.08);
        const unlocked = sp.alert;
        const cr = unlocked ? 16 : 245;
        const cg = unlocked ? 228 : 158;
        const cb = unlocked ? 168 : 24;

        for (let sx = drawStartX; sx <= drawEndX; sx++) {
          if (transformY >= zBuf[sx]) continue;
          const u = ((sx - spriteScreenX) / Math.max(1, size)) * 2;
          for (let sy = drawStartY; sy <= drawEndY; sy++) {
            const v = ((sy - horizon) / Math.max(1, size)) * 2;
            const r2 = u * u + v * v;
            if (r2 > 0.92 || r2 < 0.02) continue;
            const dist = Math.sqrt(r2);
            const ring = Math.sin(dist * 16 - this.worldTime * (unlocked ? 7.5 : 2.2));
            if (ring < (unlocked ? 0.15 : 0.65)) continue;
            const alpha = (1 - dist) * (unlocked ? 0.72 : 0.34) * fog;
            if (alpha <= 0.04) continue;
            const idx = (sy * w + sx) << 2;
            this.pixels[idx] = (this.pixels[idx] * (1 - alpha) + cr * alpha) | 0;
            this.pixels[idx + 1] = (this.pixels[idx + 1] * (1 - alpha) + cg * alpha) | 0;
            this.pixels[idx + 2] = (this.pixels[idx + 2] * (1 - alpha) + cb * alpha) | 0;
          }
        }
        continue;
      }

      const tex = sp.tex;
      if (!tex) continue;

      const baseSize = Math.abs((h / transformY) * sp.scale) | 0;
      // Subtle horizontal squash spin for Quantum Data Keys (real 3D rotating crystal illusion!)
      const spinFactor =
        sp.kind === 'KEY' ? Math.max(0.32, Math.abs(Math.cos(sp.spinPhase * 0.9))) : 1.0;
      const spriteW = Math.max(2, (baseSize * spinFactor) | 0);
      const spriteH = Math.max(2, baseSize);
      const vShift = ((sp.bobOffset * h) / transformY) | 0;

      const rawStartY = ((-spriteH) >> 1) + horizon - vShift;
      const rawEndY = (spriteH >> 1) + horizon - vShift;
      const rawStartX = ((-spriteW) >> 1) + spriteScreenX;
      const rawEndX = (spriteW >> 1) + spriteScreenX;

      const drawStartY = Math.max(0, rawStartY);
      const drawEndY = Math.min(h - 1, rawEndY);
      const drawStartX = Math.max(0, rawStartX);
      const drawEndX = Math.min(w - 1, rawEndX);

      const fog = Math.exp(-transformY * 0.095);
      const emFog = Math.exp(-transformY * 0.04);

      for (let stripe = drawStartX; stripe <= drawEndX; stripe++) {
        if (transformY >= zBuf[stripe]) continue;
        const texX = (((stripe - rawStartX) * TEX_SIZE) / spriteW) | 0;
        if (texX < 0 || texX >= TEX_SIZE) continue;

        for (let sy = drawStartY; sy <= drawEndY; sy++) {
          const texY = (((sy - rawStartY) * TEX_SIZE) / spriteH) | 0;
          if (texY < 0 || texY >= TEX_SIZE) continue;
          const ti = (texY << 6) + texX;
          const alphaByte = tex.a[ti];
          if (alphaByte < 16) continue;

          const em = tex.emissive[ti];
          const light = em > 0 ? Math.max(fog, (em / 255) * emFog * 1.15) : fog;
          const sr = Math.min(255, tex.r[ti] * light);
          const sg = Math.min(255, tex.g[ti] * light);
          const sb = Math.min(255, tex.b[ti] * light);

          const idx = (sy * w + stripe) << 2;
          if (alphaByte > 240) {
            this.pixels[idx] = sr | 0;
            this.pixels[idx + 1] = sg | 0;
            this.pixels[idx + 2] = sb | 0;
          } else {
            const a = alphaByte / 255;
            const ia = 1 - a;
            this.pixels[idx] = (this.pixels[idx] * ia + sr * a) | 0;
            this.pixels[idx + 1] = (this.pixels[idx + 1] * ia + sg * a) | 0;
            this.pixels[idx + 2] = (this.pixels[idx + 2] * ia + sb * a) | 0;
          }
        }
      }
    }

    // Flush 3D framebuffer to canvas
    this.ctx.putImageData(this.imageData, 0, 0);

    // 3b. Projected drone laser lock-on beams (only for visible alerted drones)
    if (this.mode === 'PLAYING') {
      for (const d of this.drones) {
        if (!d.seeingPlayer || d.alertLevel < 0.35) continue;
        const dx = d.x - this.playerX;
        const dy = d.y - this.playerY;
        const tx = invDet * (this.dirY * dx - this.dirX * dy);
        const ty = invDet * (-this.planeY * dx + this.planeX * dy);
        if (ty <= 0.15) continue;
        const sx = ((w >> 1) * (1 + tx / ty)) | 0;
        if (sx < 0 || sx >= w || ty >= zBuf[sx]) continue;
        const eyeY = horizon - (((Math.sin(d.bobPhase) * 0.08 + 0.06) * h) / ty);

        this.ctx.save();
        this.ctx.strokeStyle = `rgba(239, 68, 68, ${(0.28 + d.alertLevel * 0.5).toFixed(3)})`;
        this.ctx.lineWidth = Math.max(1.5, d.alertLevel * 3.2);
        this.ctx.beginPath();
        this.ctx.moveTo(sx, eyeY);
        this.ctx.lineTo(w * 0.5, h * 0.92);
        this.ctx.stroke();

        this.ctx.strokeStyle = `rgba(255, 220, 220, ${(d.alertLevel * 0.72).toFixed(3)})`;
        this.ctx.lineWidth = 1;
        this.ctx.beginPath();
        this.ctx.moveTo(sx, eyeY);
        this.ctx.lineTo(w * 0.5, h * 0.92);
        this.ctx.stroke();
        this.ctx.restore();
      }
    }

    // 4. Crisp screen-space atmospheric overlays (damage/pickup/drone lock vignette)
    if (this.damageFlash > 0.01) {
      const grad = this.ctx.createRadialGradient(
        w * 0.5,
        h * 0.5,
        h * 0.18,
        w * 0.5,
        h * 0.5,
        w * 0.62,
      );
      grad.addColorStop(0, 'rgba(239, 68, 68, 0)');
      grad.addColorStop(1, `rgba(220, 38, 38, ${(this.damageFlash * 0.55).toFixed(3)})`);
      this.ctx.fillStyle = grad;
      this.ctx.fillRect(0, 0, w, h);
    }

    if (this.pickupFlash > 0.01) {
      const grad = this.ctx.createRadialGradient(
        w * 0.5,
        h * 0.5,
        h * 0.25,
        w * 0.5,
        h * 0.5,
        w * 0.65,
      );
      grad.addColorStop(0, 'rgba(34, 211, 238, 0)');
      grad.addColorStop(
        1,
        this.portalUnlocked
          ? `rgba(16, 185, 129, ${(this.pickupFlash * 0.34).toFixed(3)})`
          : `rgba(34, 211, 238, ${(this.pickupFlash * 0.32).toFixed(3)})`,
      );
      this.ctx.fillStyle = grad;
      this.ctx.fillRect(0, 0, w, h);
    }

    if (this.droneAlert > 0.25 && this.mode === 'PLAYING') {
      const pulseA = (0.06 + 0.08 * Math.sin(this.worldTime * 14)) * this.droneAlert;
      this.ctx.strokeStyle = `rgba(239, 68, 68, ${pulseA.toFixed(3)})`;
      this.ctx.lineWidth = Math.max(4, Math.round(w * 0.012));
      this.ctx.strokeRect(0, 0, w, h);
    }
  }

  private renderRadar(): void {
    const canvas = this.radarCanvas;
    const ctx = this.radarCtx;
    if (!canvas || !ctx) return;

    const size = canvas.width;
    ctx.clearRect(0, 0, size, size);

    // Subtle dark tactical backdrop
    ctx.fillStyle = 'rgba(6, 11, 18, 0.86)';
    ctx.fillRect(0, 0, size, size);

    const pad = 8;
    const avail = size - pad * 2;
    const cellSize = avail / Math.max(this.mapW, this.mapH);
    const offsetX = pad + (avail - this.mapW * cellSize) * 0.5;
    const offsetY = pad + (avail - this.mapH * cellSize) * 0.5;

    // Discovered walls & floor grid
    for (let y = 0; y < this.mapH; y++) {
      for (let x = 0; x < this.mapW; x++) {
        const seen = this.discovered[y * this.mapW + x] === 1;
        if (!seen) continue;
        const cell = this.grid[y][x];
        const px = offsetX + x * cellSize;
        const py = offsetY + y * cellSize;

        if (cell === WallType.EMPTY) {
          ctx.fillStyle = 'rgba(30, 41, 59, 0.42)';
          ctx.fillRect(px, py, cellSize, cellSize);
        } else if (cell === WallType.GATE) {
          ctx.fillStyle = this.portalUnlocked ? '#10b981' : '#f59e0b';
          ctx.fillRect(px, py, cellSize, cellSize);
        } else if (cell === WallType.HAZARD) {
          ctx.fillStyle = 'rgba(217, 119, 6, 0.65)';
          ctx.fillRect(px, py, cellSize - 0.5, cellSize - 0.5);
        } else if (cell === WallType.CORE) {
          ctx.fillStyle = 'rgba(34, 211, 238, 0.72)';
          ctx.fillRect(px, py, cellSize - 0.5, cellSize - 0.5);
        } else {
          ctx.fillStyle = 'rgba(100, 116, 139, 0.78)';
          ctx.fillRect(px, py, cellSize - 0.5, cellSize - 0.5);
        }
      }
    }

    // Exit beacon
    const ex = offsetX + this.level.exit.x * cellSize;
    const ey = offsetY + this.level.exit.y * cellSize;
    ctx.strokeStyle = this.portalUnlocked ? '#10b981' : '#f59e0b';
    ctx.lineWidth = 1.6;
    const ePulse = this.portalUnlocked ? 3.5 + Math.sin(this.worldTime * 6) * 1.4 : 3.2;
    ctx.beginPath();
    ctx.arc(ex, ey, ePulse, 0, Math.PI * 2);
    ctx.stroke();

    // Pickups (keys & repair cells visible on radar so player can plan routes)
    for (const p of this.pickups) {
      if (p.collected) continue;
      const kx = offsetX + p.x * cellSize;
      const ky = offsetY + p.y * cellSize;
      if (p.kind === 'KEY') {
        ctx.fillStyle = '#22d3ee';
        ctx.beginPath();
        ctx.moveTo(kx, ky - 3.2);
        ctx.lineTo(kx + 3.2, ky);
        ctx.lineTo(kx, ky + 3.2);
        ctx.lineTo(kx - 3.2, ky);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillStyle = '#34d399';
        ctx.fillRect(kx - 2.2, ky - 2.2, 4.4, 4.4);
      }
    }

    // Drones (show when discovered or nearby)
    for (const d of this.drones) {
      const seenCell =
        this.discovered[(d.y | 0) * this.mapW + (d.x | 0)] === 1 || d.distToPlayer < 6.5;
      if (!seenCell) continue;
      const dx = offsetX + d.x * cellSize;
      const dy = offsetY + d.y * cellSize;
      const isAlert = d.alertLevel > 0.35;
      ctx.fillStyle = isAlert ? '#ef4444' : '#f59e0b';
      ctx.beginPath();
      ctx.arc(dx, dy, 2.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = isAlert ? 'rgba(239,68,68,0.85)' : 'rgba(245,158,11,0.7)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(dx, dy);
      ctx.lineTo(dx + d.dirX * 6, dy + d.dirY * 6);
      ctx.stroke();
    }

    // Player FOV cone
    const px = offsetX + this.playerX * cellSize;
    const py = offsetY + this.playerY * cellSize;
    const fovRad = (this.currentFovDeg * Math.PI) / 180;
    const coneLen = cellSize * 3.1;

    ctx.fillStyle = 'rgba(34, 211, 238, 0.22)';
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.arc(px, py, coneLen, this.playerAngle - fovRad * 0.5, this.playerAngle + fovRad * 0.5);
    ctx.closePath();
    ctx.fill();

    // Player marker
    ctx.fillStyle = '#f8fafc';
    ctx.beginPath();
    ctx.arc(px, py, 2.8, 0, Math.PI * 2);
    ctx.fill();
  }

  private pushHud(force: boolean): void {
    void force;
    this.onHudUpdate({
      mode: this.mode,
      sectorIndex: this.sectorIndex,
      totalSectors: LEVELS.length,
      sectorName: this.level.name,
      sectorSubtitle: this.level.subtitle,
      hp: Math.round(this.hp),
      maxHp: MAX_HP,
      energy: Math.round(this.energy),
      maxEnergy: MAX_ENERGY,
      keysCollected: this.keysCollected,
      keysTotal: this.keysTotal,
      portalUnlocked: this.portalUnlocked,
      elapsedMs: this.elapsedMs,
      sectorElapsedMs: this.sectorElapsedMs,
      bestTimeMs: this.bestTimeMs,
      isNewRecord: this.isNewRecord,
      muted: this.audio.isMuted(),
      droneAlert: this.droneAlert,
      damageFlash: this.damageFlash,
      pickupFlash: this.pickupFlash,
      pointerLocked: this.pointerLocked,
      statusMessage: this.statusMessage,
      statusTone: this.statusTone,
      sprinting: this.sprinting,
      fps: this.currentFps,
    });
  }
}
