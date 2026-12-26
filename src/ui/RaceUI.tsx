import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera, ChevronLeft, ChevronRight, ChevronsUp, Compass, Flag, Home, Loader2, OctagonX,
  Pause, Play, RotateCcw, Settings as SettingsIcon, Square, Timer, Volume2, VolumeX, Zap,
} from 'lucide-react';
import { CAMERAS, type Game, type Popup, type Results } from '../game/Game';
import { isMobileDevice } from '../game/Input';
import { LEVELS } from '../game/levels';
import { formatTime } from '../game/math';
import type { AnyRoom } from '../game/Net';
import { Settings } from './Menu';
import { Scorecard } from './Scorecard';
import { trackMap } from './thumbs';

function useHud(game: Game) {
  const [, setTick] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setTick(x => x + 1), 90);
    return () => clearInterval(t);
  }, [game]);
  return game.hud;
}

/* ------------------------------------------------------------------ minimap */

function Minimap({ game }: { game: Game }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    const draw = () => {
      raf = requestAnimationFrame(draw);
      const c = ref.current;
      if (!c) return;
      const g = c.getContext('2d');
      if (!g) return;
      const m = trackMap(game.level);
      g.clearRect(0, 0, 200, 124);
      g.strokeStyle = 'rgba(140,180,230,0.35)';
      g.lineWidth = 5;
      g.lineJoin = 'round';
      g.beginPath();
      m.pts.forEach(([x, y], i) => (i ? g.lineTo(x * 2, y * 2) : g.moveTo(x * 2, y * 2)));
      g.closePath();
      g.stroke();
      for (const d of game.hud.dots) {
        const x = (m.frame.ox + (d.x - m.frame.x0) * m.frame.k) * 2;
        const y = (m.frame.oy + (d.z - m.frame.y0) * m.frame.k) * 2;
        g.fillStyle = d.local ? '#ffd166' : d.colour;
        g.beginPath();
        g.arc(x, y, d.local ? 4 : 2.6, 0, Math.PI * 2);
        g.fill();
      }
    };
    raf = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(raf);
  }, [game]);
  return <canvas ref={ref} width={200} height={124} className="h-auto w-full" />;
}

/* --------------------------------------------------- mobile touch / gyro UI */

function MobileControls({ game }: { game: Game }) {
  const mobile = useMemo(() => isMobileDevice(), []);
  const [on, setOn] = useState({ l: false, r: false, b: false, g: false, x: false });
  const [show, setShow] = useState(mobile);
  const gyroMode = mobile && game.save.controlMode === 'gyro';

  useEffect(() => {
    if (game.input.touch.inUse || gyroMode) setShow(true);
  }, [game, gyroMode]);

  if (!show && !game.input.touch.inUse) return null;

  const t = game.input.touch;
  const sync = (o: typeof on) => {
    t.inUse = true;
    t.steer = (o.l ? 1 : 0) - (o.r ? 1 : 0);
    t.brake = o.b ? 1 : 0;
    t.gas = o.g ? 1 : 0;
    t.boost = o.x;
  };

  const bind = (k: keyof typeof on) => ({
    'aria-label': { l: 'Steer left', r: 'Steer right', g: 'Accelerate', b: 'Brake', x: 'Boost' }[k],
    onPointerDown: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setOn(o => {
        const n = { ...o, [k]: true };
        sync(n);
        return n;
      });
    },
    onPointerUp: (e: React.PointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      setOn(o => {
        const n = { ...o, [k]: false };
        sync(n);
        return n;
      });
    },
    onPointerCancel: () =>
      setOn(o => {
        const n = { ...o, [k]: false };
        sync(n);
        return n;
      }),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });

  const btn = 'nv-touch pointer-events-auto flex flex-col items-center justify-center rounded-2xl text-white font-semibold';

  if (gyroMode) {
    // Gyro mode on mobile: ONLY Brake, Boost and Accelerate — steering is 100% phone tilt!
    const steerPct = Math.round(-game.input.gyro.steer * 50); // -50 left .. +50 right
    return (
      <div className="touch-pedals tilt-pedals pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between p-3 pb-5">
        {/* Left thumb: Brake only */}
        <button className={`${btn} h-22 w-24 ${on.b ? 'on' : ''}`} {...bind('b')}>
          <OctagonX size={30} />
          <span className="mt-1 text-[10px] uppercase tracking-wider">Brake</span>
        </button>

        {/* Subtle gyro tilt indicator + 1-tap re-center */}
        <div className="flex flex-col items-center gap-1 pb-1">
          <button
            type="button"
            onClick={() => game.input.calibrateGyro()}
            className="nv-chip pointer-events-auto flex items-center gap-1 rounded-full px-2.5 py-1 text-[10px] uppercase tracking-wider text-slate-300"
          >
            <Compass size={11} className="text-amber-300" /> Gyro Tilt · Center
          </button>
          <div className="relative h-1.5 w-28 overflow-hidden rounded-full bg-white/15">
            <div
              className="absolute top-0 h-full w-4 -ml-2 rounded-full bg-amber-400"
              style={{ left: `${50 + steerPct}%` }}
            />
          </div>
        </div>

        {/* Right thumb: Boost + Accelerate only */}
        <div className="flex items-end gap-3">
          <button className={`${btn} h-18 w-18 ${on.x ? 'on' : ''}`} {...bind('x')}>
            <Zap size={26} className="text-amber-300" />
            <span className="mt-0.5 text-[9px] uppercase tracking-wider">Boost</span>
          </button>
          <button className={`${btn} h-24 w-24 ${on.g ? 'on' : ''}`} {...bind('g')}>
            <ChevronsUp size={34} />
            <span className="mt-0.5 text-[10px] uppercase tracking-wider">Accel</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="touch-pedals pointer-events-none absolute inset-x-0 bottom-0 flex items-end justify-between p-3 pb-5">
      <div className="flex gap-3">
        <button className={`${btn} h-20 w-20 ${on.l ? 'on' : ''}`} {...bind('l')}><ChevronLeft size={38} /></button>
        <button className={`${btn} h-20 w-20 ${on.r ? 'on' : ''}`} {...bind('r')}><ChevronRight size={38} /></button>
      </div>
      <div className="flex items-end gap-3">
        <button className={`${btn} h-16 w-16 ${on.x ? 'on' : ''}`} {...bind('x')}><Zap size={28} /></button>
        <button className={`${btn} h-20 w-20 ${on.b ? 'on' : ''}`} {...bind('b')}><OctagonX size={32} /></button>
        {!game.save.autoGas && (
          <button className={`${btn} h-20 w-20 ${on.g ? 'on' : ''}`} {...bind('g')}><ChevronsUp size={32} /></button>
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------- race UI */

interface RaceProps {
  game: Game;
  online: boolean;
  room: AnyRoom | null;
  onExit: () => void;
  onRetry: () => void;
  onLobby: () => void;
}

export function RaceUI({ game, online, room, onExit, onRetry, onLobby }: RaceProps) {
  const hud = useHud(game);
  const [stopped, setStopped] = useState(false);
  const [results, setResults] = useState<Results | null>(null);
  const [toasts, setToasts] = useState<Popup[]>([]);
  const [showSettings, setShowSettings] = useState(false);

  useEffect(() => {
    game.onPopup = p => {
      if (p.points !== undefined) p = { ...p, points: undefined };
      setToasts(t => [...t.slice(-2), p]);
      window.setTimeout(() => setToasts(t => t.filter(x => x.id !== p.id)), 2400);
    };
    game.onFinish = r => setResults(r);
    game.onPause = () => {
      if (results || game.hud.finished) return;
      game.setPaused(!stopped);
      setStopped(!stopped);
      setShowSettings(false);
    };
    return () => {
      game.onPopup = () => {};
      game.onFinish = () => {};
      game.onPause = () => {};
    };
  }, [game, stopped, results]);

  useEffect(() => {
    if (room) {
      room.onBack = () => onLobby();
      room.onClosed = () => onExit();
    }
  }, [room, onLobby, onExit]);

  const openStopMenu = () => {
    if (hud.finished) return;
    game.setPaused(true);
    setStopped(true);
  };
  const resumeRace = () => {
    setStopped(false);
    setShowSettings(false);
    game.setPaused(false);
  };

  const race = game.race;
  const skipIntro = !online && race && !race.started && race.clock < race.lightsAt[0] - 1;
  const waitingForPeers = online && game.paused && !stopped && !results;
  const level = LEVELS[game.level];

  // Start light bar: 5 red lights -> all 5 turn GREEN at once when started (for 1.45s)
  const showStartPod = !hud.started || (hud.started && hud.clock >= 0 && hud.clock < 1.45);
  const allGreen = hud.started && hud.clock >= 0 && hud.clock < 1.45;

  return (
    <div className="race-hud pointer-events-none absolute inset-0 z-10 select-none">
      {/* Top-left: Position, Lap & Timers */}
      <div className="race-place absolute left-3 top-3 flex flex-col gap-1.5">
        <div className="nv-panel rounded-xl px-3 py-2">
          <div className="nv-title text-2xl leading-none text-white">
            P{hud.rank}<span className="text-sm text-slate-400">/{hud.total}</span>
          </div>
          <div className="mt-1 text-[11px] uppercase tracking-widest text-slate-400">
            Lap {hud.lap}/{hud.laps} · {level.name}
          </div>
        </div>
        <div className="nv-panel rounded-xl px-3 py-1.5 text-[12px]">
          <div className="flex items-center gap-1.5 text-sky-200"><Timer size={12} />{formatTime(hud.lapTime)}</div>
          <div className="mt-0.5 flex justify-between gap-3 text-slate-400">
            <span>Last {formatTime(hud.lastLap)}</span>
            <span className="text-amber-200">Best {formatTime(hud.bestLap)}</span>
          </div>
        </div>
      </div>

      {/* Top-center: 5 Red Lights -> All 5 Green at Once! */}
      <div className="race-lights absolute left-1/2 top-3 -translate-x-1/2 text-center">
        {showStartPod && (
          <div className="nv-panel flex flex-col items-center gap-1.5 rounded-xl px-4 py-2.5">
            <div className="flex items-center gap-2.5">
              {[0, 1, 2, 3, 4].map(i => {
                const redOn = !allGreen && hud.lit > i;
                return (
                  <span
                    key={i}
                    className="h-4.5 w-4.5 rounded-full border border-white/15"
                    style={
                      allGreen
                        ? {
                            background: 'radial-gradient(circle at 38% 35%, #b9ffd6, #16f26a 55%, #059642)',
                            boxShadow: '0 0 16px rgba(22, 242, 106, 0.95)',
                          }
                        : redOn
                          ? {
                              background: 'radial-gradient(circle at 38% 35%, #ffc2c2, #ff2424 55%, #990b0b)',
                              boxShadow: '0 0 14px rgba(255, 36, 36, 0.9)',
                            }
                          : { background: '#11151e' }
                    }
                  />
                );
              })}
            </div>
            {allGreen && (
              <span className="nv-title text-xs font-bold tracking-[0.3em] text-emerald-300">GO!</span>
            )}
          </div>
        )}
        {hud.wrongWay && (
          <div className="nv-blink mt-2 rounded-xl bg-red-600/90 px-4 py-1.5 nv-title text-sm text-white">Wrong Way</div>
        )}
        {hud.finished && !results && (
          <div className="mt-2 rounded-xl bg-emerald-500/85 px-4 py-1.5 nv-title text-sm text-black">
            Finished P{hud.rank}
          </div>
        )}
      </div>

      {/* Top-right: Minimap, Live Standings, Camera & Stop Controls */}
      <div className="race-order absolute right-3 top-3 flex w-42 flex-col gap-1.5 md:w-48">
        <div className="nv-panel overflow-hidden rounded-xl">
          <Minimap game={game} />
        </div>
        <div className="nv-panel rounded-xl px-2 py-1.5">
          {hud.order.slice(0, 8).map((o, i) => (
            <div
              key={o.id}
              className={`flex items-center gap-1.5 rounded px-1 py-px text-[11px] ${
                o.local ? 'bg-amber-300/15 text-amber-100' : 'text-slate-300'
              }`}
            >
              <span className="w-4 text-slate-500">{o.gone ? '–' : i + 1}</span>
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: o.colour }} />
              <span className="truncate">{o.code}</span>
              {o.finished && <Flag size={10} className="ml-auto shrink-0 text-emerald-300" />}
              {!o.finished && !o.gone && o.gap > 0.05 && (
                <span className="ml-auto shrink-0 text-slate-500">+{o.gap.toFixed(1)}</span>
              )}
            </div>
          ))}
        </div>

        {/* Camera change, Reset, Mute & Stop Race buttons */}
        <div className="pointer-events-auto grid grid-cols-4 gap-1">
          <button title="Change Camera (C)" onClick={() => game.nextCamera()} className="nv-btn rounded-lg py-1.5 text-slate-200">
            <Camera size={14} />
          </button>
          <button title="Reset Car (R)" onClick={() => game.race?.reset()} className="nv-btn rounded-lg py-1.5 text-slate-200">
            <RotateCcw size={14} />
          </button>
          <button title="Mute (M)" aria-label={game.audio.isMuted ? 'Unmute race' : 'Mute race'} onClick={() => game.audio.toggleMute()} className="nv-btn rounded-lg py-1.5 text-slate-200">
            {game.audio.isMuted ? <VolumeX size={14} /> : <Volume2 size={14} />}
          </button>
          <button title="Stop / Pause Race (P)" disabled={hud.finished} onClick={openStopMenu} className="nv-btn rounded-lg py-1.5 text-amber-300">
            <Pause size={14} />
          </button>
        </div>
        <div className="text-center text-[10px] uppercase tracking-widest text-slate-400">
          Cam: {CAMERAS[game.save.camera]}
        </div>
      </div>

      {/* Speedometer & Boost Bar (positioned cleanly above touch pedals on mobile) */}
      <div className="race-dash absolute bottom-32 right-3 text-right sm:bottom-4">
        <div className="nv-panel rounded-xl px-3.5 py-2">
          <div className="flex items-end justify-end gap-2">
            <span className={`nv-title text-base ${hud.gear === -1 ? 'text-red-400' : 'text-sky-300'}`}>
              {hud.gear === -1 ? 'R' : hud.gear === 0 ? 'N' : hud.gear}
            </span>
            <span className="nv-title text-3xl leading-none text-white md:text-4xl">{hud.speed}</span>
            <span className="pb-0.5 text-[10px] text-slate-400">km/h</span>
          </div>
          <div className="mt-1 h-1.5 w-36 overflow-hidden rounded bg-white/10">
            <div
              className={`h-full ${hud.rpm > 0.85 ? 'bg-red-500' : 'bg-sky-400'}`}
              style={{ width: `${Math.round(hud.rpm * 100)}%` }}
            />
          </div>
          <div className="mt-1 flex items-center justify-end gap-1">
            <Zap size={11} className={hud.boosting ? 'text-amber-300' : hud.charging ? 'text-emerald-300' : 'text-slate-500'} />
            <div className="h-1.5 w-36 overflow-hidden rounded bg-white/10">
              <div
                className={`h-full ${hud.boosting ? 'bg-amber-300' : 'bg-emerald-400'}`}
                style={{ width: `${Math.round(hud.energy)}%` }}
              />
            </div>
          </div>
        </div>
      </div>

      {/* Toasts & Skip Intro */}
      <div className="absolute bottom-28 left-1/2 flex -translate-x-1/2 flex-col items-center gap-1">
        {toasts.map(t => (
          <div
            key={t.id}
            className={`nv-toast nv-panel rounded-lg px-3 py-1 text-xs ${
              t.tone === 'bad' ? 'text-red-300' : t.tone === 'info' ? 'text-sky-200' : 'text-amber-100'
            }`}
          >
            {t.label}
          </div>
        ))}
        {skipIntro && (
          <button
            onClick={() => game.race?.skipIntro()}
            className="nv-btn pointer-events-auto mt-1 rounded-lg px-4 py-2 text-xs text-white"
          >
            Skip Grid Intro <Play size={13} />
          </button>
        )}
      </div>

      {/* Mobile Touch / Gyro Pedals */}
      {!stopped && !results && !hud.finished && <MobileControls game={game} />}

      {/* Multiplayer grid sync wait */}
      {waitingForPeers && (
        <div className="pointer-events-auto absolute inset-0 flex items-center justify-center bg-black/55">
          <div className="nv-panel flex items-center gap-2 rounded-xl px-5 py-4 text-sm text-slate-200">
            <Loader2 size={17} className="nv-spin text-amber-300" /> Waiting for all drivers on the grid…
          </div>
        </div>
      )}

      {/* Stop / Pause Modal: Resume, Camera, Settings (locked car/name), or Go to Home Page */}
      {stopped && !results && (
        <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-black/70 p-4">
          <div className="nv-panel max-h-[90vh] w-full max-w-md overflow-y-auto nv-scroll rounded-2xl p-5">
            <div className="flex items-center gap-2">
              <Square size={16} className="text-amber-300" />
              <span className="nv-title text-lg text-white">RACE STOPPED</span>
            </div>
            <p className="mt-1 text-xs text-slate-400">
              {online
                ? 'Multiplayer race continues live while menu is open.'
                : 'Race is paused. Resume when ready or return to Home.'}
            </p>

            <div className="mt-4 space-y-2">
              <button onClick={resumeRace} className="nv-btn nv-btn-primary w-full rounded-xl py-3 text-xs font-bold">
                <Play size={16} fill="currentColor" /> Resume Race
              </button>

              <button
                onClick={() => game.nextCamera()}
                className="nv-btn w-full rounded-xl py-2.5 text-xs text-slate-100"
              >
                <Camera size={15} /> Camera: {CAMERAS[game.save.camera]}
              </button>

              {!online && (
                <button
                  onClick={() => {
                    setStopped(false);
                    onRetry();
                  }}
                  className="nv-btn w-full rounded-xl py-2.5 text-xs text-slate-100"
                >
                  <RotateCcw size={15} /> Restart Match
                </button>
              )}

              <button
                onClick={() => setShowSettings(v => !v)}
                className="nv-btn w-full rounded-xl py-2.5 text-xs text-slate-100"
              >
                <SettingsIcon size={15} /> {showSettings ? 'Hide Settings' : 'Race Settings'}
              </button>

              {showSettings && (
                <div className="rounded-xl border border-white/10 bg-black/40 p-3">
                  <Settings game={game} />
                </div>
              )}

              <button onClick={onExit} className="nv-btn w-full rounded-xl py-2.5 text-xs text-red-200">
                <Home size={15} /> Go to Home Page
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Animated Podium Scorecard with Download & Share */}
      {results && (
        <Scorecard
          results={results}
          online={online}
          isHost={room?.isHost}
          onRetry={() => {
            setResults(null);
            onRetry();
          }}
          onLobby={() => {
            if (room?.isHost) room.backToLobby();
            else onLobby();
          }}
          onHome={onExit}
        />
      )}
    </div>
  );
}
