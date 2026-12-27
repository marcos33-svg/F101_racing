import { useEffect, useRef, useState } from 'react';
import type { CarCustom } from './game/brands';
import { Game } from './game/Game';
import type { Difficulty, TimeMode } from './game/levels';
import type { AnyRoom, StartInfo } from './game/Net';
import { Customise } from './ui/Customise';
import { Friends } from './ui/Friends';
import { BotsSetup, Home } from './ui/Menu';
import { RaceUI } from './ui/RaceUI';
import { WheelLoader } from './ui/WheelLoader';

type Screen = 'boot' | 'home' | 'customise' | 'bots' | 'friends' | 'syncing' | 'race';

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const gameRef = useRef<Game | null>(null);
  const [boot, setBoot] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [syncProgress, setSyncProgress] = useState(0);
  const [screen, setScreen] = useState<Screen>('boot');
  const [name, setName] = useState('Racer 01');
  const [avatar, setAvatar] = useState('preset:0');
  const [custom, setCustom] = useState<CarCustom | null>(null);
  const [difficulty, setDifficultyState] = useState<Difficulty>('medium');
  const [lastBotLevel, setLastBotLevel] = useState(0);
  const [lastBotLaps, setLastBotLaps] = useState<number | undefined>(undefined);
  const [lastBotTime, setLastBotTime] = useState<TimeMode>('default');
  const [online, setOnline] = useState(false);
  const [room, setRoom] = useState<AnyRoom | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current!;
    let g: Game;
    try {
      g = new Game(canvas);
    } catch {
      setLoadError(true);
      return;
    }
    const lost = () => {
      g.audio.hush();
      setLoadError(true);
    };
    canvas.addEventListener('webglcontextlost', lost);
    gameRef.current = g;
    (window as unknown as { game: Game }).game = g;
    setName(g.save.name);
    setAvatar(g.save.avatar);
    setCustom({ ...g.save.custom });
    setDifficultyState(g.save.difficulty);
    let alive = true;
    void g.boot(f => alive && setBoot(f)).then(() => {
      if (!alive) return;
      setScreen('home');
      (window as unknown as { ready: boolean }).ready = true;
    }).catch(() => { if (alive) setLoadError(true); });
    return () => {
      alive = false;
      canvas.removeEventListener('webglcontextlost', lost);
      g.dispose();
      gameRef.current = null;
    };
  }, []);

  const game = gameRef.current;

  const handleUpdateProfile = (nextName: string, nextAvatar: string) => {
    setName(nextName);
    setAvatar(nextAvatar);
    const g = gameRef.current;
    if (!g) return;
    g.save.name = nextName;
    g.save.avatar = nextAvatar;
    g.setLivery();
    g.persist();
  };

  const handleSaveCustom = (nextCustom: CarCustom) => {
    setCustom(nextCustom);
    const g = gameRef.current;
    if (!g) return;
    g.save.custom = nextCustom;
    g.save.team = nextCustom.team;
    g.save.paint = Math.max(0, nextCustom.paint);
    g.previewCustom(nextCustom);
    g.persist();
    setScreen('home');
  };

  const setDifficulty = (d: Difficulty) => {
    setDifficultyState(d);
    const g = gameRef.current;
    if (!g) return;
    g.save.difficulty = d;
    g.persist();
  };

  const startBotsMatch = (resolvedLevel: number, diff: Difficulty, laps: number, timeMode: TimeMode = 'default') => {
    const g = gameRef.current;
    if (!g) return;
    setLastBotLevel(resolvedLevel);
    setLastBotLaps(laps);
    setLastBotTime(timeMode);
    g.audio.unlock();
    g.raceBots(resolvedLevel, diff, laps, timeMode);
    setOnline(false);
    setRoom(null);
    setScreen('race');
  };

  const startFriendsMatch = (m: StartInfo, r: AnyRoom) => {
    const g = gameRef.current;
    if (!g) return;
    g.audio.unlock();
    setOnline(true);
    setRoom(r);
    setSyncProgress(0.05);
    setScreen('syncing');
    void g.prepareFriendsMatch(m, r, f => setSyncProgress(f)).then(() => {
      setScreen('race');
    });
  };

  const exitToHome = () => {
    room?.close();
    setRoom(null);
    setOnline(false);
    const g = gameRef.current;
    if (g) g.quit();
    setScreen('home');
  };

  const retryBots = () => {
    const g = gameRef.current;
    if (!g) return;
    g.audio.unlock();
    g.raceBots(lastBotLevel, difficulty, lastBotLaps, lastBotTime);
  };

  return (
    <div className="relative h-dvh w-full overflow-hidden bg-[#04060a]">
      <canvas ref={canvasRef} className="game absolute inset-0 h-full w-full" />

      {loadError && (
        <div className="absolute inset-0 z-[60] grid place-items-center bg-[#0b0e13] p-6 text-center" role="alert">
          <div>
            <h1 className="nv-title mb-3 text-xl">F101 Racing</h1>
            <p className="max-w-sm text-slate-300">The 3D view couldn't load. Check that your browser has WebGL 2 and hardware acceleration enabled.</p>
            <button className="nv-btn nv-btn-primary mt-6 rounded-lg px-6 py-3" onClick={() => location.reload()}>Reload</button>
          </div>
        </div>
      )}

      {/* Initial Loading Page: F101 Racing + Black F1 Wheel rolling left to right */}
      {screen === 'boot' && (
        <WheelLoader progress={boot} subtitle="Loading F101 paddock & showroom" />
      )}

      {/* Multiplayer Match Start Loading: Syncing temporary customisations */}
      {screen === 'syncing' && (
        <WheelLoader
          progress={syncProgress}
          subtitle="Syncing players' custom cars"
          detail="Downloading liveries & nameplates temporarily for this match only"
        />
      )}

      {game && custom && screen === 'home' && (
        <Home
          game={game}
          name={name}
          avatar={avatar}
          custom={custom}
          onUpdateProfile={handleUpdateProfile}
          onOpenCustomise={() => setScreen('customise')}
          onSelectBots={() => setScreen('bots')}
          onSelectFriends={() => {
            // A guest receives the actual start message outside a user gesture.
            game.audio.unlock();
            setScreen('friends');
          }}
        />
      )}

      {/* Car Customise Studio */}
      {game && custom && screen === 'customise' && (
        <Customise
          game={game}
          initial={custom}
          fallbackName={name}
          onSave={handleSaveCustom}
          onCancel={() => setScreen('home')}
        />
      )}

      {/* Play vs Bots Setup */}
      {game && custom && screen === 'bots' && (
        <BotsSetup
          name={name}
          avatar={avatar}
          custom={custom}
          difficulty={difficulty}
          setDifficulty={setDifficulty}
          onBack={() => setScreen('home')}
          onStart={startBotsMatch}
        />
      )}

      {/* Play vs Friends (Wi-Fi Offline or Online, 2–8 players, 1–6 laps, 4 maps or Random) */}
      {custom && screen === 'friends' && (
        <Friends
          name={name}
          avatar={avatar}
          custom={custom}
          initialRoom={room}
          onExit={exitToHome}
          onRace={startFriendsMatch}
        />
      )}

      {/* Live Match UI + Stop Menu + Animated Scorecard */}
      {game && screen === 'race' && (
        <RaceUI
          game={game}
          online={online}
          room={room}
          onExit={exitToHome}
          onRetry={retryBots}
          onLobby={() => { game.quit(); setScreen('friends'); }}
        />
      )}
    </div>
  );
}
