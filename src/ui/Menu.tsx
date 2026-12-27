import React, { useState } from 'react';
import {
  ArrowLeft, Building2, Camera, Check, ChevronRight, Compass, Dices, Flag, Gauge, Lock,
  Moon, MountainSnow, Play, Settings as SettingsIcon, Smartphone, Sun, Trees, Users, Volume2, VolumeX, Waves, X,
} from 'lucide-react';
import { resolveCarSpec, type CarCustom } from '../game/brands';
import type { Game } from '../game/Game';
import { isMobileDevice } from '../game/Input';
import { DIFFICULTY, LEVELS, type Difficulty, type TimeMode } from '../game/levels';
import botsModeArt from '../assets/race-bots.webp';
import friendsModeArt from '../assets/race-friends.webp';
import type { Quality } from '../game/render/shared';
import { AvatarBadge, ProfileModal } from './Avatar';
import { trackThumb } from './thumbs';
import { Showcase } from './Showcase';
import harbourArt from '../assets/track-harbour.jpg';
import winterArt from '../assets/track-winter.jpg';
import forestArt from '../assets/track-forest.jpg';
import lakeArt from '../assets/track-lake.jpg';

/** Scenic key art for the race-setup page, one per circuit. */
const CIRCUIT_ART = [harbourArt, winterArt, forestArt, lakeArt];

export function BiomeIcon({ biome, size = 14 }: { biome: string; size?: number }) {
  if (biome === 'winter') return <MountainSnow size={size} />;
  if (biome === 'forest') return <Trees size={size} />;
  if (biome === 'shore') return <Waves size={size} />;
  return <Building2 size={size} />;
}

const CIRCUIT_ACCENTS: { hex: string; tint: string; glow: string }[] = [
  { hex: '#22d3ee', tint: 'rgba(34, 211, 238, 0.18)', glow: 'rgba(34, 211, 238, 0.32)' },
  { hex: '#60a5fa', tint: 'rgba(96, 165, 250, 0.18)', glow: 'rgba(96, 165, 250, 0.32)' },
  { hex: '#34d399', tint: 'rgba(52, 211, 153, 0.18)', glow: 'rgba(52, 211, 153, 0.32)' },
  { hex: '#fb923c', tint: 'rgba(251, 146, 60, 0.18)', glow: 'rgba(251, 146, 60, 0.32)' },
];
const RANDOM_ACCENT = { hex: '#f59e0b', tint: 'rgba(245, 158, 11, 0.2)', glow: 'rgba(245, 158, 11, 0.34)' };

export const TimeModeSelector: React.FC<{
  value: TimeMode;
  editable?: boolean;
  onChange: (v: TimeMode) => void;
}> = ({ value, editable = true, onChange }) => (
  <div className={editable ? '' : 'opacity-95'}>
    <div className="mb-1.5 text-xs font-semibold uppercase tracking-[0.22em] text-slate-300">Map Lighting</div>
    <div className="grid grid-cols-2 gap-2 max-w-sm">
      {([
        { id: 'default' as TimeMode, label: 'Default', sub: 'Original lighting', Icon: Moon, hex: '#38bdf8' },
        { id: 'day' as TimeMode, label: 'Light (Day)', sub: 'Bright daylight', Icon: Sun, hex: '#fbbf24' },
      ]).map(opt => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            disabled={!editable}
            onClick={() => onChange(opt.id)}
            aria-pressed={active}
            style={active ? { borderColor: opt.hex, background: `${opt.hex}26`, boxShadow: `0 0 16px ${opt.hex}33` } : undefined}
            className={`flex items-center gap-2.5 rounded-xl border-2 px-3 py-2 text-left transition ${
              active ? '' : 'border-white/15 bg-[#0b0f19] hover:border-white/35'
            } disabled:cursor-default`}
          >
            <opt.Icon size={17} style={{ color: active ? opt.hex : '#cbd5e1' }} />
            <span>
              <span className="block text-xs font-bold text-white">{opt.label}</span>
              <span className="block text-[10px] text-slate-400">{opt.sub}</span>
            </span>
          </button>
        );
      })}
    </div>
  </div>
);

/* ------------------------------------------- shared map & lap pro selectors */

export const CircuitSelector: React.FC<{
  mapChoice: number;
  editable?: boolean;
  showDetails?: boolean;
  subtitle?: string;
  onSelect: (m: number) => void;
}> = ({ mapChoice, editable = true, showDetails = false, subtitle, onSelect }) => {
  const activeAccent = mapChoice < 0 ? RANDOM_ACCENT : (CIRCUIT_ACCENTS[mapChoice] ?? RANDOM_ACCENT);
  const selectedName = mapChoice < 0 ? 'Random Circuit' : (LEVELS[mapChoice]?.name ?? 'Circuit');

  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.22em] text-slate-300">
          <Flag size={13} style={{ color: activeAccent.hex }} />
          <span>Select Circuit</span>
          {subtitle && <span className="text-[10px] font-normal text-slate-500">{subtitle}</span>}
        </div>
        <span
          className="rounded-md px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-[#070a10]"
          style={{ background: activeAccent.hex }}
        >
          {selectedName}
        </span>
      </div>

      <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-5">
        {LEVELS.map((l, i) => {
          const active = mapChoice === i;
          const acc = CIRCUIT_ACCENTS[i] ?? RANDOM_ACCENT;
          return (
            <button
              key={l.id}
              type="button"
              disabled={!editable}
              onClick={() => onSelect(i)}
              style={
                active
                  ? {
                      borderColor: acc.hex,
                      background: acc.tint,
                      boxShadow: `0 8px 24px ${acc.glow}`,
                    }
                  : undefined
              }
              className={`group relative overflow-hidden rounded-xl border-2 text-left transition-transform duration-100 ${
                active
                  ? '-translate-y-0.5'
                  : 'border-white/10 bg-[#0b0f19]/90 opacity-80 hover:border-white/25 hover:opacity-100'
              } disabled:cursor-default`}
            >
              <div className="relative">
                <img
                  src={trackThumb(i)}
                  alt={l.name}
                  className="aspect-[200/124] w-full object-cover"
                  draggable={false}
                />
                {active && (
                  <span
                    className="absolute right-1.5 top-1.5 flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-[#070a10] shadow"
                    style={{ background: acc.hex }}
                  >
                    <Check size={10} strokeWidth={3} /> Selected
                  </span>
                )}
              </div>
              <div className="p-2.5">
                <div
                  className="flex items-center gap-1.5 text-xs font-bold"
                  style={{ color: active ? acc.hex : '#f1f5f9' }}
                >
                  <BiomeIcon biome={l.biome} size={13} />
                  <span className="truncate">{l.name}</span>
                </div>
                {showDetails && (
                  <div className="mt-1 flex items-center gap-2.5 text-[10px] text-slate-300/80">
                    <span className="flex items-center gap-0.5"><Gauge size={11} />{l.laps} default</span>
                    <span className="flex items-center gap-0.5"><Users size={11} />{l.rivals + 1} cars</span>
                  </div>
                )}
              </div>
            </button>
          );
        })}

        {/* Random Circuit Card */}
        {(() => {
          const active = mapChoice === -1;
          return (
            <button
              type="button"
              disabled={!editable}
              onClick={() => onSelect(-1)}
              style={
                active
                  ? {
                      borderColor: RANDOM_ACCENT.hex,
                      background: RANDOM_ACCENT.tint,
                      boxShadow: `0 8px 24px ${RANDOM_ACCENT.glow}`,
                    }
                  : undefined
              }
              className={`group relative flex flex-col justify-between overflow-hidden rounded-xl border-2 text-left transition-transform duration-100 ${
                active
                  ? '-translate-y-0.5'
                  : 'border-white/10 bg-[#0b0f19]/90 opacity-80 hover:border-white/25 hover:opacity-100'
              } disabled:cursor-default`}
            >
              <div className="relative flex aspect-[200/124] w-full items-center justify-center bg-[#070b12]">
                <Dices size={34} style={{ color: active ? RANDOM_ACCENT.hex : '#94a3b8' }} />
                {active && (
                  <span
                    className="absolute right-1.5 top-1.5 flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-[#070a10] shadow"
                    style={{ background: RANDOM_ACCENT.hex }}
                  >
                    <Check size={10} strokeWidth={3} /> Selected
                  </span>
                )}
              </div>
              <div className="p-2.5">
                <div
                  className="flex items-center gap-1 text-xs font-bold"
                  style={{ color: active ? RANDOM_ACCENT.hex : '#f1f5f9' }}
                >
                  <span>Random Map</span>
                </div>
                {showDetails && (
                  <div className="mt-1 text-[10px] text-slate-300/80">Surprise circuit</div>
                )}
              </div>
            </button>
          );
        })()}
      </div>
    </div>
  );
};

const LAP_ACCENT = (n: number) =>
  n <= 2
    ? { hex: '#22d3ee', border: '#a5f3fc', glow: 'rgba(34, 211, 238, 0.42)', tag: 'Sprint' }
    : n <= 4
      ? { hex: '#f59e0b', border: '#fde68a', glow: 'rgba(245, 158, 11, 0.45)', tag: 'Standard' }
      : { hex: '#fb7185', border: '#fecdd3', glow: 'rgba(251, 113, 133, 0.42)', tag: 'Endurance' };

export const LapSelector: React.FC<{
  laps: number;
  editable?: boolean;
  onSelect: (n: number) => void;
}> = ({ laps, editable = true, onSelect }) => {
  const cur = LAP_ACCENT(laps);
  return (
    <div className="nv-panel flex flex-wrap items-center justify-between gap-3 rounded-xl p-3.5">
      <div>
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-300">Race Distance</span>
          <span
            className="rounded-md px-2 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-[#070a10]"
            style={{ background: cur.hex }}
          >
            {laps} {laps === 1 ? 'Lap' : 'Laps'} · {cur.tag}
          </span>
        </div>
        <div className="mt-0.5 text-[11px] text-slate-400">
          {editable ? 'Choose 1 to 6 laps for this match' : 'Race distance set by host'}
        </div>
      </div>

      <div className="flex items-center gap-1.5">
        {[1, 2, 3, 4, 5, 6].map(n => {
          const active = laps === n;
          const acc = LAP_ACCENT(n);
          return (
            <button
              key={n}
              type="button"
              disabled={!editable}
              onClick={() => onSelect(n)}
              style={
                active
                  ? {
                      background: acc.hex,
                      borderColor: acc.border,
                      color: '#070a10',
                      boxShadow: `0 4px 16px ${acc.glow}`,
                    }
                  : undefined
              }
              className={`nv-title relative flex h-10 w-10 flex-col items-center justify-center rounded-xl border-2 text-xs font-extrabold ${
                active
                  ? '-translate-y-0.5'
                  : 'border-white/12 bg-[#0b101b] text-slate-300 hover:border-white/35 hover:text-white'
              } disabled:cursor-default`}
            >
              <span>{n}</span>
              <span
                className="mt-0.5 h-0.5 w-3.5 rounded-full"
                style={{ background: active ? '#070a10' : 'transparent' }}
              />
            </button>
          );
        })}
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ settings */

export function Settings({ game }: { game: Game }) {
  const [, tick] = useState(0);
  const [gyroNote, setGyroNote] = useState('');
  const s = game.save;
  const mobile = isMobileDevice();
  const refresh = () => {
    game.syncControls();
    game.persist();
    tick(x => x + 1);
  };
  const row = 'flex items-center justify-between gap-3 py-2.5 border-b border-white/[0.07] last:border-b-0';

  const enableGyro = async (mode: 'buttons' | 'gyro') => {
    if (mode === 'gyro') {
      const ok = await game.input.requestGyroPermission();
      if (!ok) {
        setGyroNote('Motion sensor permission was declined by the browser.');
        return;
      }
      game.input.calibrateGyro();
      setGyroNote('Gyro active — tilt phone left/right to steer.');
    } else {
      setGyroNote('');
    }
    s.controlMode = mode;
    refresh();
  };

  return (
    <div className="text-sm">
      <div className={row}>
        <span className="text-slate-300">Graphics</span>
        <div className="flex flex-wrap justify-end gap-1">
          {(['auto', 'low', 'medium', 'high', 'ultra'] as const).map(q => {
            const active = s.quality === q;
            return (
              <button
                key={q}
                onClick={() => { game.setQuality(q); refresh(); }}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider transition ${
                  active
                    ? 'border-amber-300 bg-amber-400 text-[#070a10]'
                    : 'border-white/12 bg-[#0d1320] text-slate-300 hover:border-white/30'
                }`}
              >
                {q === 'auto' ? `Auto (${game.quality})` : q}
              </button>
            );
          })}
        </div>
      </div>

      <div className={row}>
        <span className="text-slate-300">Volume</span>
        <div className="flex items-center gap-2">
          <button onClick={() => { game.audio.toggleMute(); s.volume = game.audio.currentVolume; refresh(); }} aria-label="Toggle sound" className="text-slate-300 hover:text-white">
            {game.audio.isMuted ? <VolumeX size={16} /> : <Volume2 size={16} />}
          </button>
          <input
            type="range" min={0} max={1} step={0.01} value={s.volume} className="nv-range w-28"
            onChange={e => { s.volume = Number(e.target.value); if (s.volume && game.audio.isMuted) game.audio.toggleMute(); game.audio.setVolume(s.volume); refresh(); }}
          />
        </div>
      </div>

      {/* Mobile Control Mode: Touch Buttons vs Gyro Movement */}
      <div className={row}>
        <span className="text-slate-300">
          <span className="flex items-center gap-1.5">
            <Smartphone size={14} className="text-amber-300" /> Mobile Controls
          </span>
          <span className="block text-[11px] text-slate-500">
            {mobile ? 'Gyro uses tilt steering + Accel / Brake / Boost only' : 'Available on mobile phones & tablets'}
          </span>
        </span>
        <div className="flex gap-1">
          {(['buttons', 'gyro'] as const).map(m => {
            const active = s.controlMode === m;
            return (
              <button
                key={m}
                disabled={!mobile && m === 'gyro'}
                onClick={() => void enableGyro(m)}
                className={`rounded-lg border px-2.5 py-1 text-[11px] font-semibold uppercase tracking-wider transition disabled:opacity-35 ${
                  active
                    ? 'border-amber-300 bg-amber-400 text-[#070a10]'
                    : 'border-white/12 bg-[#0d1320] text-slate-300 hover:border-white/30'
                }`}
              >
                {m === 'gyro' ? 'Gyro Tilt' : 'Buttons'}
              </button>
            );
          })}
        </div>
      </div>

      {mobile && s.controlMode === 'gyro' && (
        <div className={row}>
          <span className="text-slate-300">
            Gyro Sensitivity
            <span className="block text-[11px] text-slate-500">Hold phone comfortably, tap Center</span>
          </span>
          <div className="flex items-center gap-2">
            <input
              type="range" min={0.5} max={2.0} step={0.1} value={s.gyroSens} className="nv-range w-24"
              onChange={e => { s.gyroSens = Number(e.target.value); refresh(); }}
            />
            <button
              onClick={() => { game.input.calibrateGyro(); setGyroNote('Neutral tilt centered'); }}
              className="nv-btn rounded-lg px-2 py-1 text-[10px] text-amber-200"
            >
              <Compass size={12} /> Center
            </button>
          </div>
        </div>
      )}
      {gyroNote && <div className="py-1 text-[11px] text-amber-300">{gyroNote}</div>}

      {(
        [
          ['music', 'Music', 'Driving synth soundtrack'],
          ['guide', 'Racing line', 'Braking & turn chevrons on road'],
          ['autoGas', 'Auto throttle', 'For touch button steering mode'],
          ['calm', 'Calm effects', 'Softer camera shake'],
        ] as ['music' | 'guide' | 'autoGas' | 'calm', string, string][]
      ).map(([k, label, sub]) => (
        <div key={k} className={row}>
          <span className="text-slate-300">
            {label}
            <span className="block text-[11px] text-slate-500">{sub}</span>
          </span>
          <button
            onClick={() => {
              s[k] = !s[k] as never;
              if (k === 'music') game.audio.setMusic(s.music);
              refresh();
            }}
            className={`flex w-11 items-center rounded-full border p-0.5 transition ${
              s[k] ? 'justify-end border-amber-300 bg-amber-400/25' : 'justify-start border-white/15 bg-[#0d1320]'
            }`}
          >
            <span className={`h-4 w-4 rounded-full ${s[k] ? 'bg-amber-400' : 'bg-slate-500'}`} />
          </button>
        </div>
      ))}

      <div className={row}>
        <span className="text-slate-300">
          Camera View
          <span className="block text-[11px] text-slate-500">C key or HUD icon switches in race</span>
        </span>
        <button
          onClick={() => { game.nextCamera(); refresh(); }}
          className="nv-btn rounded-lg px-3 py-1.5 text-[11px] text-slate-100"
        >
          <Camera size={13} className="text-amber-300" />
          {['Chase', 'Far', 'T-Cam', 'Cockpit', 'Nose'][s.camera]}
        </button>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- home screen */

interface HomeProps {
  game: Game;
  name: string;
  avatar: string;
  custom: CarCustom;
  onUpdateProfile: (name: string, avatar: string) => void;
  onOpenCustomise: () => void;
  onSelectBots: () => void;
  onSelectFriends: () => void;
}

export const Home: React.FC<HomeProps> = ({
  game,
  name,
  avatar,
  custom,
  onUpdateProfile,
  onOpenCustomise,
  onSelectBots,
  onSelectFriends,
}) => {
  const [showProfile, setShowProfile] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [showPlayModal, setShowPlayModal] = useState(false);

  return (
    <div className="pointer-events-none absolute inset-0 z-10 select-none">
      <Showcase game={game} name={name} avatar={avatar} custom={custom}
        onProfile={() => setShowProfile(true)} onSettings={() => setShowSettings(true)}
        onPlay={() => setShowPlayModal(true)} onCustomise={onOpenCustomise} />

      {/* Profile Modal */}
      {showProfile && (
        <ProfileModal
          name={name}
          avatar={avatar}
          onSave={onUpdateProfile}
          onClose={() => setShowProfile(false)}
        />
      )}

      {/* Settings Modal */}
      {showSettings && (
        <div className="nv-fadein pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black/70 p-4">
          <div className="nv-panel max-h-[88vh] w-full max-w-md overflow-y-auto nv-scroll rounded-2xl p-5">
            <div className="mb-3 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <SettingsIcon size={17} className="text-amber-300" />
                <span className="nv-title text-base text-white">Settings</span>
              </div>
              <button onClick={() => setShowSettings(false)} className="nv-btn rounded-lg p-1.5 text-slate-300">
                <X size={16} />
              </button>
            </div>
            <Settings game={game} />
          </div>
        </div>
      )}

      {/* Play Mode Chooser Modal (Play vs Bots or Play vs Friends) */}
      {showPlayModal && (
        <div className="nv-fadein pointer-events-auto fixed inset-0 z-40 flex items-center justify-center bg-black p-4">
          <div className="nv-panel w-full max-w-md rounded-2xl p-5">
            <div className="flex items-center justify-between">
              <div>
                <span className="nv-title text-base text-white">Select Race Mode</span>
                <p className="mt-0.5 text-xs text-slate-400">
                  Choose who to race.
                </p>
              </div>
              <button onClick={() => setShowPlayModal(false)} className="nv-btn rounded-lg p-1.5 text-slate-300">
                <X size={16} />
              </button>
            </div>

            <div className="mt-4 grid gap-3">
              <button
                onClick={() => { setShowPlayModal(false); onSelectBots(); }}
                className="nv-panel group flex items-center gap-4 rounded-xl border-2 border-white/10 p-4 text-left transition-all hover:-translate-y-0.5 hover:border-amber-400 hover:bg-amber-400/10"
              >
                <div className="h-14 w-[92px] shrink-0 overflow-hidden rounded-lg border border-white/15">
                  <img src={botsModeArt} alt="" className="h-full w-full object-cover" draggable={false} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="nv-title text-sm text-white">Play vs Bots</div>
                  <div className="mt-0.5 text-xs text-slate-400">
                    Easy, Medium or Hard AI · Any of 4 circuits or Random
                  </div>
                </div>
                <ChevronRight size={18} className="text-slate-500 group-hover:text-amber-300" />
              </button>

              <button
                onClick={() => { setShowPlayModal(false); onSelectFriends(); }}
                className="nv-panel group flex items-center gap-4 rounded-xl border-2 border-white/10 p-4 text-left transition-all hover:-translate-y-0.5 hover:border-sky-400 hover:bg-sky-400/10"
              >
                <div className="h-14 w-[92px] shrink-0 overflow-hidden rounded-lg border border-white/15">
                  <img src={friendsModeArt} alt="" className="h-full w-full object-cover" draggable={false} />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="nv-title text-sm text-white">Play vs Friends</div>
                  <div className="mt-0.5 text-xs text-slate-400">
                    2–8 players · Same Wi-Fi (Offline) or Online · 1–6 Laps
                  </div>
                </div>
                <ChevronRight size={18} className="text-slate-500 group-hover:text-sky-300" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/* ----------------------------------------------------------- play vs bots setup */

const DIFF_ACCENTS: Record<Difficulty, { hex: string; tint: string; glow: string }> = {
  easy: { hex: '#34d399', tint: 'rgba(52, 211, 153, 0.16)', glow: 'rgba(52, 211, 153, 0.28)' },
  medium: { hex: '#38bdf8', tint: 'rgba(56, 189, 248, 0.16)', glow: 'rgba(56, 189, 248, 0.28)' },
  hard: { hex: '#fb7185', tint: 'rgba(251, 113, 133, 0.16)', glow: 'rgba(251, 113, 133, 0.28)' },
};

interface BotsSetupProps {
  name: string;
  avatar: string;
  custom: CarCustom;
  difficulty: Difficulty;
  setDifficulty: (d: Difficulty) => void;
  onBack: () => void;
  onStart: (resolvedLevel: number, difficulty: Difficulty, laps: number, timeMode: TimeMode) => void;
}

export const BotsSetup: React.FC<BotsSetupProps> = ({
  name,
  avatar,
  custom,
  difficulty,
  setDifficulty,
  onBack,
  onStart,
}) => {
  const [mapChoice, setMapChoice] = useState<number>(0);
  const [laps, setLaps] = useState<number>(LEVELS[0].laps);
  const [timeMode, setTimeMode] = useState<TimeMode>('default');
  const spec = resolveCarSpec(custom, custom.number || 1, name);
  const scene = mapChoice < 0
    ? { name: 'Random Circuit', blurb: 'A surprise circuit, picked when the race starts.', art: CIRCUIT_ART[Math.floor(Math.random() * CIRCUIT_ART.length)], hex: RANDOM_ACCENT.hex }
    : { ...LEVELS[mapChoice], art: CIRCUIT_ART[mapChoice], hex: CIRCUIT_ACCENTS[mapChoice].hex };

  const handleStart = () => {
    const lvl = mapChoice < 0 ? Math.floor(Math.random() * LEVELS.length) : mapChoice;
    onStart(lvl, difficulty, laps, timeMode);
  };

  return (
    <div className="nv-fadein pointer-events-auto absolute inset-0 z-10 overflow-y-auto nv-scroll bg-black select-none">
      {/* Full-bleed key art of the selected circuit */}
      <div className={`setup-hero${timeMode === 'day' ? ' day' : ''}`} style={{ backgroundImage: `url(${scene.art})` }} aria-hidden="true" />
      <div className="setup-shade" aria-hidden="true" />

      <div className="relative mx-auto flex min-h-full w-full max-w-6xl flex-col px-5 py-5 md:px-8 md:py-6">
        {/* Header */}
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button onClick={onBack} aria-label="Back" className="nv-btn rounded-xl p-2.5 text-slate-200"><ArrowLeft size={16} /></button>
            <div>
              <h1 className="nv-title text-lg text-white md:text-xl">PLAY VS BOTS</h1>
              <p className="text-[11px] uppercase tracking-[0.22em] text-slate-400">Single Player Grand Prix</p>
            </div>
          </div>
          <div className="nv-panel flex items-center gap-2.5 rounded-xl px-3 py-1.5">
            <AvatarBadge avatar={avatar} name={name} size={30} />
            <div className="text-xs">
              <div className="font-bold text-white">{name}</div>
              <div className="text-[10px] text-slate-400">#{String(spec.number).padStart(2, '0')} · {spec.carName || 'F101'}</div>
            </div>
            <Lock size={13} className="ml-1 text-slate-500" />
          </div>
        </header>

        {/* Selected circuit title */}
        <div className="mt-8 md:mt-12">
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-[0.26em]" style={{ color: scene.hex }}>
            {mapChoice < 0 ? <Dices size={13} /> : <BiomeIcon biome={LEVELS[mapChoice].biome} size={13} />}
            {mapChoice < 0 ? 'Random' : 'Circuit'}
          </div>
          <h2 className="nv-title mt-1 text-3xl text-white md:text-5xl">{scene.name}</h2>
          <p className="mt-2 max-w-xl text-sm text-slate-300 md:text-base">{scene.blurb}</p>
          <div className="mt-3 flex items-center gap-4 text-[11px] uppercase tracking-[0.18em] text-slate-300">
            <span className="flex items-center gap-1"><Users size={12} />{LEVELS[Math.max(0, mapChoice)].rivals + 1} cars</span>
            <span>{timeMode === 'day' ? 'Light (Day)' : 'Default'}</span>
            <span className="flex items-center gap-1"><Gauge size={12} />{LEVELS[Math.max(0, mapChoice)].hw * 2} m wide</span>
          </div>
        </div>

        {/* Settings */}
        <div className="mt-6 grid gap-5 md:mt-8 lg:grid-cols-[1fr_auto] lg:items-end">
          <div className="space-y-5">
            <div>
              <div className="mb-2 text-xs font-semibold uppercase tracking-[0.22em] text-slate-300">AI Difficulty</div>
              <div className="grid grid-cols-3 gap-2">
                {(['easy', 'medium', 'hard'] as Difficulty[]).map(d => {
                  const active = difficulty === d;
                  const acc = DIFF_ACCENTS[d];
                  return (
                    <button
                      key={d}
                      onClick={() => setDifficulty(d)}
                      aria-pressed={active}
                      style={active ? { borderColor: acc.hex, background: acc.tint, boxShadow: `0 6px 18px ${acc.glow}` } : undefined}
                      className={`rounded-xl border-2 px-3 py-2.5 text-left transition ${active ? '' : 'border-white/10 bg-[#0b0f19]/90 hover:border-white/25'}`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="nv-title text-sm font-bold" style={{ color: active ? acc.hex : '#fff' }}>{DIFFICULTY[d].name}</span>
                        {active && <Check size={13} style={{ color: acc.hex }} />}
                      </div>
                      <div className="mt-0.5 text-[11px] leading-snug text-slate-300/85">{DIFFICULTY[d].detail}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div>
              <div className="mb-2 flex items-center justify-between">
                <span className="text-xs font-semibold uppercase tracking-[0.22em] text-slate-300">Laps</span>
                <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: scene.hex }}>{laps} {laps === 1 ? 'Lap' : 'Laps'}</span>
              </div>
              <div className="flex gap-1.5">
                {[1, 2, 3, 4, 5, 6].map(n => (
                  <button
                    key={n}
                    onClick={() => setLaps(n)}
                    aria-pressed={laps === n}
                    className={`nv-title h-10 w-10 rounded-lg border text-sm transition ${laps === n ? 'text-[#070a10]' : 'border-white/15 bg-black/50 text-slate-300 hover:border-white/40'}`}
                    style={laps === n ? { background: scene.hex, borderColor: scene.hex } : undefined}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Start */}
          <button onClick={handleStart} className="nv-btn nv-btn-primary w-full rounded-2xl px-10 py-4 text-base font-black lg:w-auto">
            <Play size={18} fill="currentColor" /> Start Match
          </button>
        </div>

        <div className="mt-5">
          <TimeModeSelector value={timeMode} onChange={setTimeMode} />
        </div>

        {/* Circuit column */}
        <div className="mt-auto pt-8 md:pt-10">
          <div className="mb-2 text-xs font-semibold uppercase tracking-[0.22em] text-slate-300">Circuit</div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-5">
            {LEVELS.map((l, i) => {
              const active = mapChoice === i;
              const acc = CIRCUIT_ACCENTS[i];
              return (
                <button
                  key={l.id}
                  onClick={() => setMapChoice(i)}
                  aria-label={l.name}
                  aria-pressed={active}
                  className={`group relative overflow-hidden rounded-xl border-2 text-left transition ${active ? '' : 'border-white/10 opacity-80 hover:opacity-100'}`}
                  style={active ? { borderColor: acc.hex, boxShadow: `0 0 0 2px ${acc.hex}55, 0 10px 26px ${acc.glow}` } : undefined}
                >
                  <img src={CIRCUIT_ART[i]} alt={l.name} className="aspect-[16/10] w-full object-cover transition-transform duration-300 group-hover:scale-105" draggable={false} />
                  <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent px-3 pb-2 pt-8">
                    <div className="truncate text-xs font-bold text-white">{l.name}</div>
                  </div>
                  {active && (
                    <span className="absolute right-1.5 top-1.5 flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-[#070a10]" style={{ background: acc.hex }}>
                      <Check size={10} strokeWidth={3} /> Selected
                    </span>
                  )}
                </button>
              );
            })}
            <button
              onClick={() => setMapChoice(-1)}
              aria-label="Random"
              aria-pressed={mapChoice === -1}
              className={`group relative flex flex-col justify-between overflow-hidden rounded-xl border-2 text-left transition ${mapChoice === -1 ? '' : 'border-white/10 opacity-80 hover:opacity-100'}`}
              style={mapChoice === -1 ? { borderColor: RANDOM_ACCENT.hex, boxShadow: `0 0 0 2px ${RANDOM_ACCENT.hex}55, 0 10px 26px ${RANDOM_ACCENT.glow}` } : undefined}
            >
              <div className="relative flex aspect-[16/10] w-full items-center justify-center bg-[#070b12]">
                <img src={harbourArt} alt="" className="absolute inset-0 h-full w-full object-cover opacity-40 transition-transform duration-300 group-hover:scale-105" draggable={false} />
                <Dices size={34} className="relative" style={{ color: mapChoice === -1 ? RANDOM_ACCENT.hex : '#cbd5e1' }} />
              </div>
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/90 to-transparent px-3 pb-2 pt-8">
                <div className="truncate text-xs font-bold text-white">Random</div>
              </div>
              {mapChoice === -1 && (
                <span className="absolute right-1.5 top-1.5 flex items-center gap-0.5 rounded-md px-1.5 py-0.5 text-[9px] font-extrabold uppercase tracking-wider text-[#070a10]" style={{ background: RANDOM_ACCENT.hex }}>
                  <Check size={10} strokeWidth={3} /> Selected
                </span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export type { Quality };
