/**
 * RayCast 3D — Gerçek Zamanlı DDA Raycasting Motoru ve Siber Labirent Oyunu
 * Developed & Engineered by Enes Öztürk
 */

import { useEffect, useRef, useState, useCallback, type PointerEvent as ReactPointerEvent } from 'react';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  KeyRound,
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  Volume2,
  VolumeX,
  Zap,
} from 'lucide-react';
import { RayCastEngine } from './game/engine';
import type { ControlInput, HudSnapshot } from './game/types';

function formatTime(ms: number): string {
  const safe = Math.max(0, ms);
  const totalSec = safe / 1000;
  const mins = Math.floor(totalSec / 60);
  const secs = Math.floor(totalSec % 60);
  const tenths = Math.floor((safe % 1000) / 100);
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}.${tenths}`;
}

const INITIAL_HUD: HudSnapshot = {
  mode: 'TITLE',
  sectorIndex: 0,
  totalSectors: 5,
  sectorName: 'Katman 1 — Erişim Koridoru',
  sectorSubtitle: '3 Kuantum Anahtarını topla ve çıkış kapısını aç.',
  hp: 100,
  maxHp: 100,
  energy: 100,
  maxEnergy: 100,
  keysCollected: 0,
  keysTotal: 3,
  portalUnlocked: false,
  elapsedMs: 0,
  sectorElapsedMs: 0,
  bestTimeMs: null,
  isNewRecord: false,
  muted: false,
  droneAlert: 0,
  damageFlash: 0,
  pickupFlash: 0,
  pointerLocked: false,
  statusMessage: null,
  statusTone: 'info',
  sprinting: false,
  fps: 60,
};

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const radarRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<RayCastEngine | null>(null);
  const dragActiveRef = useRef(false);
  const lastDragXRef = useRef(0);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [touchActive, setTouchActive] = useState<Partial<Record<keyof ControlInput, boolean>>>({});

  // Boot the DDA raycasting engine once
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const engine = new RayCastEngine(canvas, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;
    if (radarRef.current) {
      engine.setRadarCanvas(radarRef.current);
    }
    engine.start();

    const handleResize = () => engine.resize();
    const handlePointerLockChange = () => {
      engine.setPointerLocked(document.pointerLockElement === canvas);
    };
    const handleMouseMove = (e: MouseEvent) => {
      if (document.pointerLockElement === canvas) {
        engine.addLookDelta(e.movementX);
      }
    };

    const mapKey = (code: string): keyof ControlInput | null => {
      switch (code) {
        case 'KeyW':
        case 'ArrowUp':
          return 'forward';
        case 'KeyS':
        case 'ArrowDown':
          return 'backward';
        case 'KeyA':
        case 'ArrowLeft':
          return 'turnLeft';
        case 'KeyD':
        case 'ArrowRight':
          return 'turnRight';
        case 'KeyQ':
          return 'strafeLeft';
        case 'KeyE':
          return 'strafeRight';
        case 'ShiftLeft':
        case 'ShiftRight':
          return 'sprint';
        default:
          return null;
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) {
        e.preventDefault();
      }
      if (e.code === 'KeyP' || e.code === 'Escape') {
        if (!e.repeat) {
          engine.togglePause();
        }
        return;
      }
      if (e.code === 'KeyM' && !e.repeat) {
        engine.toggleMute();
        return;
      }
      const ctrl = mapKey(e.code);
      if (ctrl) {
        engine.setControl(ctrl, true);
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      const ctrl = mapKey(e.code);
      if (ctrl) {
        engine.setControl(ctrl, false);
      }
    };

    const handleBlur = () => {
      engine.resetInputs();
      setTouchActive({});
    };

    window.addEventListener('resize', handleResize);
    document.addEventListener('pointerlockchange', handlePointerLockChange);
    document.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('keydown', handleKeyDown, { passive: false });
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);

    return () => {
      window.removeEventListener('resize', handleResize);
      document.removeEventListener('pointerlockchange', handlePointerLockChange);
      document.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Re-attach radar canvas when HUD transitions into PLAYING/PAUSED
  useEffect(() => {
    if (engineRef.current) {
      engineRef.current.setRadarCanvas(radarRef.current);
    }
  }, [hud.mode]);

  const handleCanvasPointerDown = useCallback((e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (hud.mode !== 'PLAYING') return;
    engineRef.current?.audio.unlock();
    dragActiveRef.current = true;
    lastDragXRef.current = e.clientX;
    e.currentTarget.setPointerCapture(e.pointerId);
  }, [hud.mode]);

  const handleCanvasPointerMove = useCallback((e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (!dragActiveRef.current || hud.mode !== 'PLAYING') return;
    const dx = e.clientX - lastDragXRef.current;
    lastDragXRef.current = e.clientX;
    engineRef.current?.addLookDelta(dx * 1.45);
  }, [hud.mode]);

  const handleCanvasPointerUp = useCallback((e: ReactPointerEvent<HTMLCanvasElement>) => {
    dragActiveRef.current = false;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
  }, []);

  const bindTouchControl = (control: keyof ControlInput) => ({
    onPointerDown: (e: ReactPointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      engineRef.current?.audio.unlock();
      engineRef.current?.setControl(control, true);
      setTouchActive((prev) => ({ ...prev, [control]: true }));
      e.currentTarget.setPointerCapture(e.pointerId);
    },
    onPointerUp: (e: ReactPointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      engineRef.current?.setControl(control, false);
      setTouchActive((prev) => ({ ...prev, [control]: false }));
    },
    onPointerCancel: () => {
      engineRef.current?.setControl(control, false);
      setTouchActive((prev) => ({ ...prev, [control]: false }));
    },
  });

  const hpPct = Math.max(0, Math.min(100, (hud.hp / hud.maxHp) * 100));
  const energyPct = Math.max(0, Math.min(100, (hud.energy / hud.maxEnergy) * 100));
  const hpCritical = hpPct <= 30;
  const hpWarning = hpPct > 30 && hpPct <= 60;

  return (
    <main className="relative w-full h-full overflow-hidden bg-[#070b11] select-none">
      {/* Live 3D DDA Raycasting Viewport */}
      <canvas
        ref={canvasRef}
        className="raycast-canvas cursor-crosshair"
        onPointerDown={handleCanvasPointerDown}
        onPointerMove={handleCanvasPointerMove}
        onPointerUp={handleCanvasPointerUp}
        onPointerCancel={handleCanvasPointerUp}
        onDoubleClick={() => engineRef.current?.requestPointerLock()}
      />

      {/* Minimal Center Crosshair (Only in active play) */}
      {hud.mode === 'PLAYING' && (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 flex items-center justify-center"
        >
          <div className="relative w-5 h-5">
            <span
              className={`absolute left-1/2 top-0 h-1.5 w-[1.5px] -translate-x-1/2 transition-colors duration-150 ${
                hud.droneAlert > 0.35
                  ? 'bg-red-400'
                  : hud.portalUnlocked
                    ? 'bg-emerald-300'
                    : 'bg-cyan-300/75'
              }`}
            />
            <span
              className={`absolute left-1/2 bottom-0 h-1.5 w-[1.5px] -translate-x-1/2 transition-colors duration-150 ${
                hud.droneAlert > 0.35
                  ? 'bg-red-400'
                  : hud.portalUnlocked
                    ? 'bg-emerald-300'
                    : 'bg-cyan-300/75'
              }`}
            />
            <span
              className={`absolute top-1/2 left-0 w-1.5 h-[1.5px] -translate-y-1/2 transition-colors duration-150 ${
                hud.droneAlert > 0.35
                  ? 'bg-red-400'
                  : hud.portalUnlocked
                    ? 'bg-emerald-300'
                    : 'bg-cyan-300/75'
              }`}
            />
            <span
              className={`absolute top-1/2 right-0 w-1.5 h-[1.5px] -translate-y-1/2 transition-colors duration-150 ${
                hud.droneAlert > 0.35
                  ? 'bg-red-400'
                  : hud.portalUnlocked
                    ? 'bg-emerald-300'
                    : 'bg-cyan-300/75'
              }`}
            />
          </div>
        </div>
      )}

      {/* Top Tactical HUD Strip */}
      {(hud.mode === 'PLAYING' || hud.mode === 'PAUSED' || hud.mode === 'SECTOR_CLEAR') && (
        <header className="pointer-events-none fixed top-0 left-0 right-0 z-20 px-3 pt-2.5 sm:px-4 sm:pt-3">
          <div className="glass-hud pointer-events-auto mx-auto flex max-w-[1400px] items-center justify-between gap-2 sm:gap-4 rounded-xl px-3 py-2 sm:px-4">
            {/* Left: System Health & Sprint Energy */}
            <div className="flex items-center gap-3 sm:gap-5 min-w-0">
              <div className="flex items-center gap-2">
                <div className="w-16 sm:w-24">
                  <div className="flex items-center justify-between text-[11px] leading-none text-slate-300 mb-1">
                    <span className="font-medium">Sağlık</span>
                    <span
                      className={`font-mono-tabular font-semibold ${
                        hpCritical
                          ? 'text-red-400'
                          : hpWarning
                            ? 'text-amber-300'
                            : 'text-emerald-300'
                      }`}
                    >
                      %{hud.hp}
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90">
                    <div
                      className={`h-full transition-all duration-150 ${
                        hpCritical
                          ? 'bg-red-500'
                          : hpWarning
                            ? 'bg-amber-400'
                            : 'bg-emerald-400'
                      }`}
                      style={{ width: `${hpPct}%` }}
                    />
                  </div>
                </div>
              </div>

              <div className="hidden sm:block w-20">
                <div className="flex items-center justify-between text-[11px] leading-none text-slate-300 mb-1">
                  <span className="font-medium">Enerji</span>
                  <span className="font-mono-tabular text-cyan-300">{hud.energy}</span>
                </div>
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800/90">
                  <div
                    className={`h-full transition-all duration-100 ${
                      hud.sprinting ? 'bg-cyan-300' : 'bg-cyan-500/85'
                    }`}
                    style={{ width: `${energyPct}%` }}
                  />
                </div>
              </div>
            </div>

            {/* Center: Keys · Sector · Timer · Best Record (unboxed typographic hierarchy) */}
            <div className="flex items-center gap-2 sm:gap-5 text-xs sm:text-sm min-w-0">
              <div className="flex items-center gap-1.5 whitespace-nowrap">
                <KeyRound
                  className={`w-3.5 h-3.5 sm:w-4 sm:h-4 ${
                    hud.portalUnlocked ? 'text-emerald-400' : 'text-cyan-400'
                  }`}
                />
                <span className="font-mono-tabular font-semibold text-slate-100">
                  {hud.keysCollected}/{hud.keysTotal}
                </span>
              </div>

              <span className="text-slate-600 hidden md:inline" aria-hidden="true">
                ·
              </span>

              <div className="hidden md:flex items-center gap-1.5 whitespace-nowrap text-slate-300">
                <span>Katman</span>
                <span className="font-mono-tabular font-semibold text-slate-100">
                  {hud.sectorIndex + 1}/{hud.totalSectors}
                </span>
              </div>

              <span className="text-slate-600" aria-hidden="true">
                ·
              </span>

              <div className="whitespace-nowrap font-mono-tabular font-semibold text-slate-100">
                {formatTime(hud.elapsedMs)}
              </div>

              <div className="hidden lg:flex items-center gap-1.5 whitespace-nowrap text-xs text-slate-400">
                <span>Rekor</span>
                <span className="font-mono-tabular text-cyan-300">
                  {hud.bestTimeMs !== null ? formatTime(hud.bestTimeMs) : '--:--.-'}
                </span>
              </div>
            </div>

            {/* Right: Mute & Pause Controls */}
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => engineRef.current?.toggleMute()}
                aria-label={hud.muted ? 'Sesi Aç' : 'Sesi Kapat'}
                title={hud.muted ? 'Sesi Aç (M)' : 'Sesi Kapat (M)'}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700/70 bg-slate-900/70 text-slate-200 hover:border-cyan-400/60 hover:text-cyan-200 transition-colors cursor-pointer"
              >
                {hud.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.togglePause()}
                aria-label={hud.mode === 'PAUSED' ? 'Devam Et' : 'Duraklat'}
                title="Duraklat (P / ESC)"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-slate-700/70 bg-slate-900/70 text-slate-200 hover:border-cyan-400/60 hover:text-cyan-200 transition-colors cursor-pointer"
              >
                {hud.mode === 'PAUSED' ? (
                  <Play className="w-4 h-4" />
                ) : (
                  <Pause className="w-4 h-4" />
                )}
              </button>
            </div>
          </div>
        </header>
      )}

      {/* Top-Left Live Tactical Radar Mini-Map */}
      {(hud.mode === 'PLAYING' || hud.mode === 'PAUSED') && (
        <aside className="pointer-events-none fixed left-3 top-14 sm:left-4 sm:top-16 z-10">
          <div className="glass-hud overflow-hidden rounded-xl p-1.5">
            <canvas
              ref={radarRef}
              width={136}
              height={136}
              className="block h-[96px] w-[96px] sm:h-[136px] sm:w-[136px] rounded-lg"
            />
            <div className="mt-1 flex items-center justify-between px-1 text-[10px] text-slate-400">
              <span>Radar</span>
              <span className="font-mono-tabular text-slate-300">
                {hud.sectorIndex + 1}/{hud.totalSectors}
              </span>
            </div>
          </div>
        </aside>
      )}

      {/* Drone Laser Alert Badge (only appears when spotted) */}
      {hud.mode === 'PLAYING' && hud.droneAlert > 0.35 && (
        <div className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-20">
          <div className="flex items-center gap-2 rounded-lg border border-red-500/50 bg-red-950/75 px-3 py-1.5 text-xs font-semibold text-red-200 backdrop-blur-md">
            <ShieldAlert className="w-4 h-4 text-red-400" />
            <span>DRON GÖRÜŞ ALANINDA</span>
          </div>
        </div>
      )}

      {/* Transient Status Notification */}
      {hud.mode === 'PLAYING' && hud.statusMessage && hud.droneAlert <= 0.35 && (
        <div className="pointer-events-none fixed top-16 left-1/2 -translate-x-1/2 z-20 px-3">
          <div
            className={`rounded-lg border px-3.5 py-1.5 text-xs font-medium backdrop-blur-md whitespace-nowrap ${
              hud.statusTone === 'success'
                ? 'border-emerald-500/45 bg-emerald-950/75 text-emerald-200'
                : hud.statusTone === 'danger'
                  ? 'border-red-500/45 bg-red-950/75 text-red-200'
                  : hud.statusTone === 'warning'
                    ? 'border-amber-500/45 bg-amber-950/75 text-amber-200'
                    : 'border-cyan-500/35 bg-slate-950/75 text-cyan-100'
            }`}
          >
            {hud.statusMessage}
          </div>
        </div>
      )}

      {/* Mobile / Touch Virtual Controls (shown on smaller screens or touch devices) */}
      {hud.mode === 'PLAYING' && (
        <div className="lg:hidden pointer-events-none fixed inset-x-0 bottom-7 z-20 flex items-end justify-between px-4">
          {/* Left: Forward / Back */}
          <div className="pointer-events-auto flex flex-col items-center gap-2">
            <button
              type="button"
              aria-label="İleri"
              data-active={touchActive.forward ? 'true' : 'false'}
              className="touch-btn flex h-12 w-12 items-center justify-center rounded-xl"
              {...bindTouchControl('forward')}
            >
              <ChevronUp className="w-6 h-6" />
            </button>
            <button
              type="button"
              aria-label="Geri"
              data-active={touchActive.backward ? 'true' : 'false'}
              className="touch-btn flex h-12 w-12 items-center justify-center rounded-xl"
              {...bindTouchControl('backward')}
            >
              <ChevronDown className="w-6 h-6" />
            </button>
          </div>

          {/* Right: Sprint + Turn Left / Right */}
          <div className="pointer-events-auto flex flex-col items-end gap-2">
            <button
              type="button"
              aria-label="Hızlan"
              data-active={touchActive.sprint ? 'true' : 'false'}
              className="touch-btn flex h-11 items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold"
              {...bindTouchControl('sprint')}
            >
              <Zap className="w-4 h-4 text-cyan-300" />
              <span>Koş</span>
            </button>
            <div className="flex items-center gap-2">
              <button
                type="button"
                aria-label="Sola Dön"
                data-active={touchActive.turnLeft ? 'true' : 'false'}
                className="touch-btn flex h-12 w-12 items-center justify-center rounded-xl"
                {...bindTouchControl('turnLeft')}
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
              <button
                type="button"
                aria-label="Sağa Dön"
                data-active={touchActive.turnRight ? 'true' : 'false'}
                className="touch-btn flex h-12 w-12 items-center justify-center rounded-xl"
                {...bindTouchControl('turnRight')}
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Subtle In-Game Signature Footer */}
      {hud.mode === 'PLAYING' && (
        <footer className="pointer-events-none fixed bottom-1.5 inset-x-0 z-10 flex items-center justify-center px-4">
          <div className="flex items-center gap-3 text-[11px] text-slate-400/75">
            <span>Developed &amp; Engineered by Enes Öztürk</span>
            <span className="hidden sm:inline text-slate-600" aria-hidden="true">
              ·
            </span>
            <span className="hidden sm:inline text-slate-500">
              {hud.pointerLocked
                ? 'Fare bakışı aktif (ESC: çık)'
                : 'Bakış için fareyi sürükle veya A/D kullan'}
            </span>
          </div>
        </footer>
      )}

      {/* START / BRIEFING GLASS OVERLAY (Over Live Animated 3D Scene) */}
      {hud.mode === 'TITLE' && (
        <div className="fixed inset-0 z-30 flex flex-col items-center justify-center p-4 sm:p-6 bg-slate-950/30">
          <div className="glass-panel w-full max-w-xl rounded-2xl p-6 sm:p-8 text-slate-100">
            <div className="flex items-center justify-between text-xs text-slate-400 mb-3">
              <span>5 Katmanlı Siber Labirent</span>
              <span className="font-mono-tabular text-cyan-300">
                {hud.bestTimeMs !== null
                  ? `En İyi: ${formatTime(hud.bestTimeMs)}`
                  : 'Rekor: —'}
              </span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-white">
              RayCast 3D
            </h1>
            <p className="mt-2 text-sm sm:text-base text-slate-300 leading-relaxed">
              Gerçek zamanlı DDA raycasting motoru ile inşa edilen 5 katmanlı siber labirentte
              kuantum veri anahtarlarını topla, devriye dronlarından kaç ve çıkış portalına ulaş.
            </p>

            {/* Controls Quick Reference */}
            <div className="mt-6 grid grid-cols-2 gap-x-4 gap-y-2.5 border-y border-slate-700/50 py-4 text-xs sm:text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Hareket</span>
                <kbd className="font-mono-tabular text-slate-100">W / S · ↑ / ↓</kbd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Dönüş</span>
                <kbd className="font-mono-tabular text-slate-100">A / D · ← / →</kbd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Hızlanma</span>
                <kbd className="font-mono-tabular text-slate-100">Shift</kbd>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-400">Duraklat / Ses</span>
                <kbd className="font-mono-tabular text-slate-100">P / ESC · M</kbd>
              </div>
              <div className="flex items-center justify-between gap-2 col-span-2 pt-1 text-xs text-slate-400">
                <span>Yan adım (Strafe): Q / E</span>
                <span>Fare sürükle veya çift tıkla: Bakış</span>
              </div>
            </div>

            <div className="mt-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <button
                type="button"
                onClick={() => engineRef.current?.startNewGame()}
                className="flex w-full sm:w-auto items-center justify-center gap-2.5 rounded-xl bg-cyan-400 px-6 py-3.5 text-sm font-bold text-slate-950 hover:bg-cyan-300 active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap"
              >
                <Play className="w-4 h-4 fill-slate-950" />
                <span>SİSTEME GİRİŞ YAP (START)</span>
              </button>

              <button
                type="button"
                onClick={() => engineRef.current?.toggleMute()}
                className="flex items-center justify-center gap-2 rounded-xl border border-slate-700/70 bg-slate-900/60 px-4 py-3 text-xs font-medium text-slate-200 hover:border-cyan-400/50 hover:text-cyan-200 transition-colors cursor-pointer whitespace-nowrap"
              >
                {hud.muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                <span>{hud.muted ? 'Ses Kapalı' : 'Ses Açık'}</span>
              </button>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-800/80 text-center text-xs tracking-wide text-slate-400">
              Developed &amp; Engineered by <span className="text-slate-200 font-medium">Enes Öztürk</span>
            </div>
          </div>
        </div>
      )}

      {/* PAUSE OVERLAY */}
      {hud.mode === 'PAUSED' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/55 backdrop-blur-sm">
          <div className="glass-panel w-full max-w-sm rounded-2xl p-6 text-center">
            <h2 className="text-2xl font-bold text-white">Duraklatıldı</h2>
            <p className="mt-1 text-xs text-slate-400">{hud.sectorName}</p>

            <div className="mt-6 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => engineRef.current?.togglePause()}
                className="flex items-center justify-center gap-2 rounded-xl bg-cyan-400 px-5 py-3 text-sm font-bold text-slate-950 hover:bg-cyan-300 transition-colors cursor-pointer"
              >
                <Play className="w-4 h-4 fill-slate-950" />
                <span>Devam Et</span>
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.restartCurrentSector()}
                className="flex items-center justify-center gap-2 rounded-xl border border-slate-700/80 bg-slate-900/70 px-5 py-2.5 text-sm font-medium text-slate-200 hover:border-cyan-400/50 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Katmanı Yeniden Başlat</span>
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.returnToTitle()}
                className="rounded-xl px-5 py-2.5 text-xs font-medium text-slate-400 hover:text-slate-200 transition-colors cursor-pointer"
              >
                Ana Menüye Dön
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SECTOR TRANSITION OVERLAY */}
      {hud.mode === 'SECTOR_CLEAR' && (
        <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-emerald-950/35 backdrop-blur-sm">
          <div className="glass-panel rounded-2xl px-8 py-6 text-center">
            <div className="text-xs font-medium text-emerald-300">
              Katman {hud.sectorIndex + 1} / {hud.totalSectors} Tamamlandı
            </div>
            <h2 className="mt-1 text-2xl font-bold text-white">Portal Geçişi Aktif</h2>
            <div className="mt-2 font-mono-tabular text-sm text-slate-300">
              Katman Süresi: {formatTime(hud.sectorElapsedMs)}
            </div>
          </div>
        </div>
      )}

      {/* VICTORY / GAME OVER RESULT CARD */}
      {(hud.mode === 'VICTORY' || hud.mode === 'GAME_OVER') && (
        <div className="fixed inset-0 z-30 flex items-center justify-center p-4 bg-slate-950/65 backdrop-blur-sm">
          <div className="glass-panel w-full max-w-md rounded-2xl p-6 sm:p-8 text-center">
            <div
              className={`text-xs font-semibold tracking-wide ${
                hud.mode === 'VICTORY' ? 'text-emerald-300' : 'text-red-400'
              }`}
            >
              {hud.mode === 'VICTORY'
                ? hud.isNewRecord
                  ? 'YENİ REKOR · GÖREV TAMAMLANDI'
                  : 'GÖREV TAMAMLANDI'
                : 'SİSTEM BÜTÜNLÜĞÜ TÜKENDİ'}
            </div>

            <h2 className="mt-2 text-3xl font-bold text-white">
              {hud.mode === 'VICTORY' ? 'Kuantum Çıkışı Başarılı' : 'Sistem Çöktü'}
            </h2>
            <p className="mt-1.5 text-sm text-slate-300">
              {hud.mode === 'VICTORY'
                ? '5 katmanın tamamını aşarak siber labirentten başarıyla çıkış yaptın.'
                : `${hud.sectorName} katmanında güvenlik devriyesi bağlantını kesti.`}
            </p>

            <div className="mt-6 grid grid-cols-2 gap-4 border-y border-slate-700/50 py-4">
              <div>
                <div className="text-xs text-slate-400">Toplam Süre</div>
                <div className="mt-1 font-mono-tabular text-xl font-bold text-white">
                  {formatTime(hud.elapsedMs)}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">En İyi Rekor</div>
                <div className="mt-1 font-mono-tabular text-xl font-bold text-cyan-300">
                  {hud.bestTimeMs !== null ? formatTime(hud.bestTimeMs) : '--:--.-'}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Ulaşılan Katman</div>
                <div className="mt-1 font-mono-tabular text-base font-semibold text-slate-100">
                  {hud.sectorIndex + 1} / {hud.totalSectors}
                </div>
              </div>
              <div>
                <div className="text-xs text-slate-400">Kalan Sağlık</div>
                <div className="mt-1 font-mono-tabular text-base font-semibold text-slate-100">
                  %{hud.hp}
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-col sm:flex-row gap-2.5">
              <button
                type="button"
                onClick={() => engineRef.current?.startNewGame()}
                className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-cyan-400 px-5 py-3 text-sm font-bold text-slate-950 hover:bg-cyan-300 transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>TEKRAR OYNA</span>
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.returnToTitle()}
                className="rounded-xl border border-slate-700/80 bg-slate-900/70 px-4 py-3 text-sm font-medium text-slate-200 hover:border-cyan-400/50 transition-colors cursor-pointer"
              >
                Ana Menü
              </button>
            </div>

            <div className="mt-6 pt-4 border-t border-slate-800/80 text-xs tracking-wide text-slate-400">
              Developed &amp; Engineered by <span className="text-slate-200 font-medium">Enes Öztürk</span>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
