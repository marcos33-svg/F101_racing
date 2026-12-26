import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Pencil, Settings, Volume2, VolumeX } from 'lucide-react';
import { resolveCarSpec, type CarCustom } from '../game/brands';
import type { Game } from '../game/Game';
import { AvatarBadge } from './Avatar';

export function GameMark() {
  return (
    <svg className="game-mark" viewBox="0 0 377 44" role="img" aria-label="F101 Racing" fill="currentColor">
      <g transform="translate(15 3) skewX(-19)" fillRule="evenodd">
        <path d="M0 0H45L40 9H0ZM0 13H39L34 22H14V38H0Z" />
        <path d="M49 0H71V38H57V10H44ZM88 0H111Q123 0 123 11V27Q123 38 111 38H88Q76 38 76 27V11Q76 0 88 0ZM93 10Q90 10 90 13V25Q90 28 93 28H106Q109 28 109 25V13Q109 10 106 10ZM130 0H152V38H138V10H125Z" />
        <g fill="#ffb526" transform="translate(166 8)">
          <path d="M0 0H24Q31 0 31 7V10Q31 16 24 17L32 25H21L13 17H9V25H0ZM9 6V11H20Q22 11 22 9V8Q22 6 20 6Z" />
          <path d="M32 25L45 0H58L71 25H61L59 20H44L42 25ZM47 14H56L52 5H51Z" />
          <path d="M80 0H104V7H84Q81 7 81 10V15Q81 18 84 18H104V25H80Q72 25 72 17V8Q72 0 80 0ZM108 0H117V25H108ZM122 0H133L148 15V0H157V25H146L131 10V25H122Z" />
          <path d="M169 0H194V7H173Q170 7 170 10V16Q170 19 173 19H186V15H178V10H195V25H169Q161 25 161 17V8Q161 0 169 0Z" />
        </g>
      </g>
    </svg>
  );
}

export function CarSpace({ game }: { game: Game }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    game.setShowcaseFrame(ref.current);
    return () => game.setShowcaseFrame(null);
  }, [game]);
  return <div className="car-space" ref={ref} aria-hidden="true" />;
}

export function RotateHint() {
  return (
    <div className="orbit-hint">
      <svg width="29" height="19" viewBox="0 0 30 19" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M10 14.5C4.7 13.7 1.5 11.8 1.5 9.5c0-3.1 6.1-5.7 13.5-5.7s13.5 2.6 13.5 5.7c0 2.6-4.8 4.9-11.8 5.4M20 11.6l-4 3.3 4 2.6" />
      </svg>
      Drag to rotate
    </div>
  );
}

interface ShowcaseProps {
  game: Game;
  name: string;
  avatar: string;
  custom: CarCustom;
  onProfile: () => void;
  onSettings: () => void;
  onCustomise: () => void;
  onPlay: () => void;
}

export function Showcase({ game, name, avatar, custom, onProfile, onSettings, onCustomise, onPlay }: ShowcaseProps) {
  const { team, number } = resolveCarSpec(custom, 1, name);
  const [, refresh] = useState(0);
  useEffect(() => {
    game.audio.onChange = () => refresh(n => n + 1);
    return () => { game.audio.onChange = () => {}; };
  }, [game]);
  return (
    <div className="garage">
      <header className="pit-header">
        <button className="pit-driver" onClick={onProfile} aria-label={`Edit driver profile: ${name}`}>
          <AvatarBadge avatar={avatar} name={name} size={54} />
          <span className="driver-label">
            <span><b>{name}</b><Pencil size={13} strokeWidth={2.2} /></span>
            <small><strong>#{String(number).padStart(2, '0')}</strong>{custom.carName && custom.carName !== 'F101 PRO' ? custom.carName : team.name}</small>
          </span>
        </button>
        <GameMark />
        <div className="pit-controls">
          <button aria-label={game.audio.isMuted ? 'Unmute' : 'Mute'} title="Sound (M)" onClick={() => game.audio.toggleMute()}>
            {game.audio.isMuted ? <VolumeX /> : <Volume2 />}
          </button>
          <button onClick={onSettings} title="Settings" aria-label="Settings"><Settings /></button>
        </div>
      </header>
      <CarSpace game={game} />
      <RotateHint />
      <footer className="pit-dock">
        <button className="pit-action customise-action" onClick={onCustomise}>
          <svg viewBox="0 0 30 30" width="27" height="27" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M18.4 14.6 25 21.3a3 3 0 1 1-4.2 4.2L14 18.6M11.2 14.4 3.8 7V3.7h3.4l7.3 7.4m9.2 12.7-.8-.9" />
            <path d="M16.3 10.5a6.4 6.4 0 0 1 8.2-7.2L20.3 8l2 2L27 5.9a6.4 6.4 0 0 1-7.4 8.3L8.3 25.7a2.8 2.8 0 0 1-4-4Z" fill="#181b20" />
          </svg>
          <span>Customise</span>
        </button>
        <button className="pit-action play-action" onClick={onPlay}>
          <span>Play</span>
          <svg width="40" height="28" viewBox="0 0 40 28" aria-hidden="true" fill="currentColor">
            <path d="M1 2h10l9 12-14 12H-3l14-12Z" opacity=".5" /><path d="M16 2h10l9 12-14 12H11l14-12Z" />
          </svg>
        </button>
      </footer>
    </div>
  );
}