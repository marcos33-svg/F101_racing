import React, { useEffect, useState } from 'react';
import {
  ArrowLeft, Check, Copy, Crown, Globe, Loader2, Lock, Play, Plus, Share2, Users, Wifi, Zap,
} from 'lucide-react';
import { DRIVERS, TEAMS, resolveCarSpec, teamOf, type CarCustom } from '../game/brands';
import { codeOf } from '../game/Game';
import { LEVELS } from '../game/levels';
import { makeRng } from '../game/math';
import {
  LanRoom, MAX_PLAYERS, MIN_PLAYERS, Room,
  type AnyRoom, type GridSlot, type LobbyPlayer, type StartInfo,
} from '../game/Net';
import { AvatarBadge } from './Avatar';
import { CircuitSelector, LapSelector, TimeModeSelector } from './Menu';
import type { TimeMode } from '../game/levels';

/** Builds the race grid from lobby players (carrying temporary customisation data) plus optional bots. */
export function buildGrid(players: LobbyPlayer[], bots: number, seed: number): GridSlot[] {
  const r = makeRng(seed);
  const humans: GridSlot[] = players.map((p, i) => ({
    id: p.id,
    name: p.name,
    code: codeOf(p.name),
    avatar: p.avatar,
    team: p.custom.team,
    custom: p.custom,
    number: p.custom.number || i + 1,
    bot: false,
    pace: 1,
  }));
  const used = new Set(humans.map(h => teamOf(h.team)));
  const teams = TEAMS.map((_, i) => i).filter(t => !used.has(t));
  const drivers = [...DRIVERS].sort(() => r() - 0.5);
  const list: GridSlot[] = [...humans];
  for (let i = 0; i < bots; i++) {
    list.push({
      id: `B${i}`,
      name: drivers[i % drivers.length].name,
      code: drivers[i % drivers.length].code,
      avatar: `preset:${(i + 1) % 8}`,
      team: teams.length ? teams[i % teams.length] : i % TEAMS.length,
      number: drivers[i % drivers.length].number,
      bot: true,
      pace: 1.02 - (i / Math.max(1, bots - 1)) * 0.05,
    });
  }
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

function CopyBox({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <div>
      <div className="mb-1 text-[10px] uppercase tracking-[0.2em] text-slate-400">{label}</div>
      <div className="flex gap-2">
        <textarea
          readOnly
          value={value}
          rows={2}
          spellCheck={false}
          className="nv-input nv-scroll min-w-0 flex-1 break-all rounded-lg p-2 font-mono text-[11px] text-amber-100"
        />
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(value).then(() => {
              setDone(true);
              window.setTimeout(() => setDone(false), 1500);
            });
          }}
          className="nv-btn shrink-0 rounded-lg px-3 text-slate-200"
          title="Copy code"
        >
          {done ? <Check size={15} className="text-emerald-300" /> : <Copy size={15} />}
        </button>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------------- lobby */

function Lobby({
  room,
  onRace,
  onExit,
}: {
  room: AnyRoom;
  onRace: (m: StartInfo, room: AnyRoom) => void;
  onExit: () => void;
}) {
  const [, setV] = useState(0);
  const [copiedCode, setCopiedCode] = useState(false);
  const [lanInvite, setLanInvite] = useState('');
  const [lanReply, setLanReply] = useState('');
  const [lanBusy, setLanBusy] = useState(false);
  const [lanErr, setLanErr] = useState('');

  const st = room.state;
  const host = room.isHost;
  const isLan = room instanceof LanRoom;

  useEffect(() => {
    room.onLobby = () => setV(v => v + 1);
    room.onStart = m => onRace(m, room);
    room.onBack = () => setV(v => v + 1);
    room.onClosed = () => onExit();
    return () => {
      room.onLobby = () => {};
      room.onStart = () => {};
    };
  }, [room, onRace, onExit]);

  const set = (p: Parameters<AnyRoom['setup']>[0]) => {
    room.setup(p);
    setV(v => v + 1);
  };

  const count = st.players.length;
  const canStart = count >= MIN_PLAYERS && count <= MAX_PLAYERS;

  const shareRoomCode = async () => {
    const text = `Join my F101 Racing room! Room Code: ${room.code}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'F101 Racing Invite', text });
        return;
      } catch {
        /* fallback to copy */
      }
    }
    await navigator.clipboard?.writeText(room.code);
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1600);
  };

  return (
    <div className="nv-fadein pointer-events-auto absolute inset-0 z-10 overflow-y-auto nv-scroll bg-black/62 select-none">
      <div className="mx-auto w-full max-w-4xl space-y-4 px-4 pb-10 pt-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              onClick={() => { room.close(); onExit(); }}
              className="nv-btn rounded-xl p-2.5 text-slate-200"
            >
              <ArrowLeft size={16} />
            </button>
            <div>
              <div className="nv-title text-lg text-white md:text-xl">
                RACE LOBBY {!isLan && <span className="text-amber-300">{room.code}</span>}
              </div>
              <div className="text-[11px] uppercase tracking-[0.24em] text-slate-400">
                {isLan ? 'Same Wi-Fi · Offline' : 'Online Room'} · {count}/{MAX_PLAYERS} Players (Min {MIN_PLAYERS})
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-400">
            <Lock size={12} /> Driver & car locked for match
          </div>
        </div>

        {/* Invite Section */}
        {!isLan ? (
          <div className="nv-panel flex flex-wrap items-center justify-between gap-3 rounded-xl p-3.5">
            <div>
              <div className="text-[10px] uppercase tracking-[0.22em] text-slate-400">Invite Friends with Room Code</div>
              <div className="nv-title mt-0.5 text-2xl tracking-[0.3em] text-amber-300">{room.code}</div>
            </div>
            <div className="flex gap-2">
              <button
                onClick={() => {
                  void navigator.clipboard?.writeText(room.code).then(() => {
                    setCopiedCode(true);
                    window.setTimeout(() => setCopiedCode(false), 1600);
                  });
                }}
                className="nv-btn rounded-xl px-3.5 py-2 text-xs text-slate-100"
              >
                {copiedCode ? <Check size={14} className="text-emerald-300" /> : <Copy size={14} />}
                {copiedCode ? 'Copied' : 'Copy'}
              </button>
              <button onClick={() => void shareRoomCode()} className="nv-btn nv-btn-primary rounded-xl px-4 py-2 text-xs">
                <Share2 size={14} /> Invite
              </button>
            </div>
          </div>
        ) : (
          host && count < MAX_PLAYERS && (
            <div className="nv-panel rounded-xl p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-white">Invite Friends on Same Wi-Fi / Hotspot</div>
                  <div className="text-[11px] text-slate-400">
                    Generate an invite code for each friend ({count}/{MAX_PLAYERS} connected), then paste their reply code.
                  </div>
                </div>
                <button
                  disabled={lanBusy}
                  onClick={() => {
                    setLanBusy(true);
                    setLanErr('');
                    void (room as LanRoom).invite().then(
                      c => { setLanInvite(c); setLanBusy(false); },
                      e => { setLanErr((e as Error).message); setLanBusy(false); },
                    );
                  }}
                  className="nv-btn rounded-xl px-3.5 py-2 text-xs text-amber-300"
                >
                  {lanBusy ? <Loader2 size={14} className="nv-spin" /> : <Plus size={14} />} Invite Next Player
                </button>
              </div>
              {lanErr && <div className="mt-2 text-xs text-red-400">{lanErr}</div>}
              {lanInvite && (
                <div className="mt-3 grid gap-2 sm:grid-cols-2">
                  <CopyBox value={lanInvite} label="1. Send Invite Code to Friend" />
                  <div>
                    <div className="mb-1 text-[10px] uppercase tracking-[0.2em] text-slate-400">
                      2. Paste Friend's Reply Code
                    </div>
                    <div className="flex gap-2">
                      <textarea
                        value={lanReply}
                        onChange={e => setLanReply(e.target.value)}
                        rows={2}
                        spellCheck={false}
                        placeholder="Paste reply code"
                        className="nv-input nv-scroll min-w-0 flex-1 break-all rounded-lg p-2 font-mono text-[11px] text-amber-100"
                      />
                      <button
                        disabled={lanBusy || lanReply.trim().length < 60}
                        onClick={() => {
                          setLanBusy(true);
                          setLanErr('');
                          void (room as LanRoom).accept(lanReply.trim()).then(
                            () => { setLanReply(''); setLanInvite(''); setLanBusy(false); },
                            e => { setLanErr((e as Error).message); setLanBusy(false); },
                          );
                        }}
                        className="nv-btn nv-btn-primary shrink-0 rounded-lg px-3.5 text-xs"
                      >
                        Connect
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          )
        )}

        {/* Connected Players Grid (2..8) */}
        <div className="nv-panel rounded-xl p-3.5">
          <div className="mb-2 flex items-center justify-between text-[11px] uppercase tracking-[0.22em] text-slate-400">
            <span>Drivers in Room ({count}/{MAX_PLAYERS})</span>
            {count < MIN_PLAYERS && (
              <span className="font-semibold text-amber-300">Need at least {MIN_PLAYERS} players to start</span>
            )}
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {st.players.map((p, i) => {
              const spec = resolveCarSpec(p.custom, p.custom.number || i + 1, p.name);
              return (
                <div
                  key={p.id}
                  className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 ${
                    p.id === room.me ? 'border-amber-400/50 bg-amber-400/12' : 'border-white/10 bg-black/30'
                  }`}
                >
                  <AvatarBadge avatar={p.avatar} name={p.name} size={34} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-bold text-white">{p.name}</span>
                      {i === 0 && <Crown size={12} className="shrink-0 text-amber-300" />}
                      {p.id === room.me && (
                        <span className="rounded bg-sky-400/20 px-1.5 py-0.5 text-[9px] font-bold uppercase text-sky-300">You</span>
                      )}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      #{String(spec.number).padStart(2, '0')} · {spec.carName || 'F101'}
                    </div>
                  </div>
                  <div className="flex gap-0.5">
                    <span className="h-3.5 w-2 rounded-xs border border-white/15" style={{ background: spec.team.base }} />
                    <span className="h-3.5 w-2 rounded-xs border border-white/15" style={{ background: spec.team.accent }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Colour-Changing Map & Laps Selectors (Host can change anytime while waiting) */}
        <CircuitSelector
          mapChoice={st.mapChoice}
          editable={host}
          subtitle={host ? '(Host can change anytime)' : '(Chosen by host)'}
          onSelect={m => set({ mapChoice: m })}
        />

        <LapSelector
          laps={st.laps}
          editable={host}
          onSelect={l => set({ laps: l })}
        />

        <TimeModeSelector
          value={st.timeMode ?? 'default'}
          editable={host}
          onChange={t => set({ timeMode: t })}
        />

        {/* Start or Waiting Footer */}
        {host ? (
          <button
            disabled={!canStart}
            onClick={() => {
              const seed = Math.floor(Math.random() * 1e9);
              const resolvedLevel = st.mapChoice < 0 ? Math.floor(Math.random() * LEVELS.length) : st.mapChoice;
              room.start({
                level: resolvedLevel,
                laps: st.laps,
                timeMode: st.timeMode ?? 'default',
                difficulty: st.difficulty,
                seed,
                grid: buildGrid(st.players, st.bots, seed),
              });
            }}
            className="nv-btn nv-btn-primary w-full rounded-2xl px-6 py-4 text-sm font-black"
          >
            <Play size={18} fill="currentColor" />
            {canStart
              ? `Start Match (${count} Players · ${st.laps} ${st.laps === 1 ? 'Lap' : 'Laps'})`
              : `Waiting for Players (${count}/${MIN_PLAYERS} minimum to start)`}
          </button>
        ) : (
          <div className="nv-panel flex items-center justify-center gap-2 rounded-2xl px-4 py-4 text-sm text-slate-300">
            <Loader2 size={16} className="nv-spin text-amber-300" />
            {canStart
              ? 'Ready — waiting for the host to start the match…'
              : `Waiting for more players (${count}/${MIN_PLAYERS} minimum)…`}
          </div>
        )}
      </div>
    </div>
  );
}

/* --------------------------------------------------------- create / join flow */

interface FriendsProps {
  name: string;
  avatar: string;
  custom: CarCustom;
  initialRoom?: AnyRoom | null;
  onExit: () => void;
  onRace: (m: StartInfo, room: AnyRoom) => void;
}

export const Friends: React.FC<FriendsProps> = ({ name, avatar, custom, initialRoom, onExit, onRace }) => {
  const [netMode, setNetMode] = useState<'wifi' | 'online'>(initialRoom instanceof LanRoom ? 'wifi' : 'online');
  const [role, setRole] = useState<'create' | 'join'>('create');
  const [mapChoice, setMapChoice] = useState<number>(0);
  const [laps, setLaps] = useState<number>(3);
  const [timeMode, setTimeMode] = useState<TimeMode>('default');
  const [room, setRoom] = useState<AnyRoom | null>(initialRoom ?? null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [code, setCode] = useState('');
  const [invite, setInvite] = useState('');
  const [answer, setAnswer] = useState('');

  useEffect(() => () => {
    if (room && !room.state.racing) room.close();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (room) return <Lobby room={room} onRace={onRace} onExit={onExit} />;

  const who = name || 'Racer 01';
  const spec = resolveCarSpec(custom, custom.number || 1, who);

  const handleCreate = async () => {
    setError('');
    if (netMode === 'wifi') {
      try {
        const r = LanRoom.host(who, avatar, custom, mapChoice, laps, timeMode);
        setRoom(r);
      } catch (e) {
        setError((e as Error).message);
      }
    } else {
      setBusy('Opening online room…');
      try {
        const r = await Room.host(who, avatar, custom, mapChoice, laps, timeMode);
        setRoom(r);
      } catch (e) {
        setError((e as Error).message);
      } finally {
        setBusy('');
      }
    }
  };

  const handleOnlineJoin = async () => {
    if (code.trim().length < 4) {
      setError('Enter the 4-letter room code.');
      return;
    }
    setBusy('Joining room…');
    setError('');
    try {
      const r = await Room.join(code.trim(), who, avatar, custom);
      setRoom(r);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  const handleWifiJoin = async () => {
    if (invite.trim().length < 60) {
      setError('Paste the full invite code from the host.');
      return;
    }
    setBusy('Generating reply code…');
    setError('');
    try {
      const { room: r, answer: a } = await LanRoom.join(who, avatar, custom, invite.trim());
      r.onLobby = () => setRoom(r);
      r.onClosed = why => { setError(why); setAnswer(''); };
      setAnswer(a);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  };

  return (
    <div className="nv-fadein pointer-events-auto absolute inset-0 z-10 overflow-y-auto nv-scroll bg-black/62 p-4 md:p-7 select-none">
      <div className="mx-auto w-full max-w-3xl space-y-4">
        {/* Top bar + Locked profile/car badge */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button onClick={onExit} className="nv-btn rounded-xl p-2.5 text-slate-200">
              <ArrowLeft size={16} />
            </button>
            <div>
              <div className="nv-title text-lg text-white md:text-xl">PLAY VS FRIENDS</div>
              <div className="text-[11px] uppercase tracking-[0.22em] text-slate-400">
                2 – 8 Players · Custom Cars Synced per Match
              </div>
            </div>
          </div>

          <div className="nv-panel flex items-center gap-2.5 rounded-xl px-3 py-1.5">
            <AvatarBadge avatar={avatar} name={who} size={30} />
            <div className="text-xs">
              <div className="font-bold text-white">{who}</div>
              <div className="text-[10px] text-slate-400">
                #{String(spec.number).padStart(2, '0')} · {spec.carName || 'F101'}
              </div>
            </div>
            <Lock size={13} className="ml-1 text-slate-500" />
          </div>
        </div>

        {/* 1. Connection Mode: Colour-changing Wi-Fi Offline vs Online Cards */}
        <div className="grid grid-cols-2 gap-2.5">
          <button
            onClick={() => { setNetMode('wifi'); setError(''); setAnswer(''); }}
            style={
              netMode === 'wifi'
                ? {
                    borderColor: '#f59e0b',
                    background: 'rgba(245, 158, 11, 0.16)',
                    boxShadow: '0 8px 22px rgba(245, 158, 11, 0.25)',
                  }
                : undefined
            }
            className={`rounded-xl border-2 p-3.5 text-left transition-transform duration-100 ${
              netMode === 'wifi'
                ? '-translate-y-0.5'
                : 'border-white/10 bg-[#0b0f19]/90 opacity-80 hover:border-white/25 hover:opacity-100'
            }`}
          >
            <div className="flex items-center justify-between">
              <span
                className="flex items-center gap-2 text-sm font-bold"
                style={{ color: netMode === 'wifi' ? '#fbbf24' : '#ffffff' }}
              >
                <Wifi size={17} /> Same Wi-Fi (Offline)
              </span>
              {netMode === 'wifi' && (
                <span className="rounded bg-amber-400 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-[#070a10]">
                  Active
                </span>
              )}
            </div>
            <div className="mt-1 text-xs text-slate-300/85">
              Connect directly over one hotspot or Wi-Fi router with zero internet.
            </div>
          </button>

          <button
            onClick={() => { setNetMode('online'); setError(''); setAnswer(''); }}
            style={
              netMode === 'online'
                ? {
                    borderColor: '#38bdf8',
                    background: 'rgba(56, 189, 248, 0.16)',
                    boxShadow: '0 8px 22px rgba(56, 189, 248, 0.25)',
                  }
                : undefined
            }
            className={`rounded-xl border-2 p-3.5 text-left transition-transform duration-100 ${
              netMode === 'online'
                ? '-translate-y-0.5'
                : 'border-white/10 bg-[#0b0f19]/90 opacity-80 hover:border-white/25 hover:opacity-100'
            }`}
          >
            <div className="flex items-center justify-between">
              <span
                className="flex items-center gap-2 text-sm font-bold"
                style={{ color: netMode === 'online' ? '#38bdf8' : '#ffffff' }}
              >
                <Globe size={17} /> Online Mode
              </span>
              {netMode === 'online' && (
                <span className="rounded bg-sky-400 px-1.5 py-0.5 text-[9px] font-extrabold uppercase text-[#070a10]">
                  Active
                </span>
              )}
            </div>
            <div className="mt-1 text-xs text-slate-300/85">
              Play separately over the internet using a 4-letter room code.
            </div>
          </button>
        </div>

        {/* 2. Create or Join Segmented Switcher */}
        <div className="grid grid-cols-2 gap-2 rounded-xl border border-white/10 bg-[#080c14] p-1">
          {(['create', 'join'] as const).map(r => {
            const active = role === r;
            return (
              <button
                key={r}
                onClick={() => { setRole(r); setError(''); setAnswer(''); }}
                className={`nv-title rounded-lg py-2.5 text-xs font-extrabold uppercase transition-all ${
                  active
                    ? 'bg-amber-400 text-[#070a10] shadow'
                    : 'text-slate-400 hover:text-white'
                }`}
              >
                {r === 'create' ? 'Create Room' : 'Join Room'}
              </button>
            );
          })}
        </div>

        {error && (
          <div className="nv-panel rounded-xl border-red-400/40 p-3 text-xs text-red-300">{error}</div>
        )}
        {busy && (
          <div className="nv-panel flex items-center gap-2 rounded-xl p-3 text-xs text-slate-200">
            <Loader2 size={15} className="nv-spin text-amber-300" /> {busy}
          </div>
        )}

        {/* 3A. Create Room Setup: Colour-Changing Map (4 or Random) + Laps (1..6) */}
        {!busy && role === 'create' && (
          <div className="space-y-4">
            <CircuitSelector
              mapChoice={mapChoice}
              editable
              onSelect={setMapChoice}
            />
            <LapSelector
              laps={laps}
              editable
              onSelect={setLaps}
            />
            <TimeModeSelector value={timeMode} onChange={setTimeMode} />
            <button
              onClick={() => void handleCreate()}
              className="nv-btn nv-btn-primary w-full rounded-2xl py-4 text-sm font-black"
            >
              <Plus size={17} strokeWidth={2.5} /> Create Room & Invite Friends (2–8 Players)
            </button>
          </div>
        )}

        {/* 3B. Join Room */}
        {!busy && role === 'join' && netMode === 'online' && (
          <div className="nv-panel rounded-2xl p-4">
            <div className="mb-1.5 text-xs uppercase tracking-[0.22em] text-slate-400">Enter 4-Letter Room Code</div>
            <input
              value={code}
              onChange={e => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4))}
              placeholder="ABCD"
              maxLength={4}
              className="nv-input nv-title w-full rounded-xl px-3 py-3 text-center text-2xl tracking-[0.4em] text-white"
            />
            <button
              onClick={() => void handleOnlineJoin()}
              className="nv-btn nv-btn-primary mt-3 w-full rounded-xl py-3.5 text-xs font-black"
            >
              <Users size={16} /> Join Online Room
            </button>
          </div>
        )}

        {!busy && role === 'join' && netMode === 'wifi' && (
          <div className="nv-panel rounded-2xl p-4">
            {!answer ? (
              <div>
                <div className="mb-1.5 text-xs uppercase tracking-[0.22em] text-slate-400">
                  Paste Host's Wi-Fi Invite Code
                </div>
                <textarea
                  value={invite}
                  onChange={e => setInvite(e.target.value)}
                  rows={3}
                  spellCheck={false}
                  placeholder="Paste the host's invite code here"
                  className="nv-input nv-scroll w-full break-all rounded-xl p-2.5 font-mono text-[11px] text-amber-100"
                />
                <button
                  onClick={() => void handleWifiJoin()}
                  className="nv-btn nv-btn-primary mt-3 w-full rounded-xl py-3.5 text-xs font-black"
                >
                  <Zap size={16} /> Generate Reply Code
                </button>
              </div>
            ) : (
              <div>
                <CopyBox value={answer} label="Show or Copy This Reply Code to the Host" />
                <div className="mt-3 flex items-center gap-2 rounded-xl bg-black/40 p-3 text-xs text-slate-300">
                  <Loader2 size={15} className="nv-spin text-amber-300" />
                  Waiting for the host to connect you into the lobby…
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
