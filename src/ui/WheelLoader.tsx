import React from 'react';
import { GameMark } from './Showcase';

interface WheelLoaderProps {
  /** 0..1 progress as the black F1 wheel rolls from left to right. */
  progress: number;
  subtitle?: string;
  detail?: string;
}

/** Realistic top-side view of a black F1 slick wheel with carbon aero cover & sidewall markings. */
export function F1BlackWheelSVG({ size = 64, rotationDeg = 0 }: { size?: number; rotationDeg?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 100 100"
      style={{ transform: `rotate(${rotationDeg}deg)`, filter: 'drop-shadow(0 6px 14px rgba(0,0,0,0.85))' }}
      aria-hidden="true"
    >
      {/* Matte black F1 slick tyre */}
      <circle cx="50" cy="50" r="47" fill="#0b0c10" stroke="#1e222b" strokeWidth="2" />
      <circle cx="50" cy="50" r="43" fill="none" stroke="#151821" strokeWidth="4" />

      {/* Sidewall racing stripes (rotates visibly as wheel rolls) */}
      <path d="M 50 9 A 41 41 0 0 1 85.5 29.5" fill="none" stroke="#e5e7eb" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M 50 91 A 41 41 0 0 1 14.5 70.5" fill="none" stroke="#e5e7eb" strokeWidth="2.4" strokeLinecap="round" />
      <path d="M 29.5 14.5 A 41 41 0 0 1 65 11.8" fill="none" stroke="#f59e0b" strokeWidth="1.6" strokeLinecap="round" opacity="0.9" />
      <path d="M 70.5 85.5 A 41 41 0 0 1 35 88.2" fill="none" stroke="#f59e0b" strokeWidth="1.6" strokeLinecap="round" opacity="0.9" />

      {/* Outer rim lip */}
      <circle cx="50" cy="50" r="32" fill="#090b0f" stroke="#2c3240" strokeWidth="1.8" />

      {/* Carbon aero wheel cover with subtle vents */}
      <circle cx="50" cy="50" r="29.5" fill="#10131a" />
      {[0, 60, 120, 180, 240, 300].map(deg => (
        <g key={deg} transform={`rotate(${deg} 50 50)`}>
          <path d="M 47.5 23 L 52.5 23 L 51.2 35 L 48.8 35 Z" fill="#06070a" stroke="#1f2532" strokeWidth="0.7" />
        </g>
      ))}

      {/* Inner hub ring & center-lock nut */}
      <circle cx="50" cy="50" r="11.5" fill="#0b0d12" stroke="#2d3545" strokeWidth="1.5" />
      <polygon points="50,42 56.9,46 56.9,54 50,58 43.1,54 43.1,46" fill="#1c2230" stroke="#f59e0b" strokeWidth="1.4" />
      <circle cx="50" cy="50" r="3.4" fill="#07080c" />
    </svg>
  );
}

export const WheelLoader: React.FC<WheelLoaderProps> = ({ progress, subtitle = 'Preparing paddock & circuit', detail }) => {
  const clamped = Math.max(0, Math.min(1, progress));
  const pct = Math.round(clamped * 100);
  const rotation = clamped * 760;

  return (
    <div className="pointer-events-auto absolute inset-0 z-50 flex flex-col items-center justify-center bg-[#04060a] px-6 select-none">
      {/* Subtle asphalt horizon glow */}
      <div
        className="pointer-events-none absolute inset-0 opacity-40"
        style={{
          background: 'radial-gradient(ellipse 65% 40% at 50% 52%, rgba(30, 44, 70, 0.45), transparent 75%)',
        }}
      />

      <div className="relative flex w-full max-w-md flex-col items-center">
        <GameMark />
        <div className="mt-1.5 text-[11px] uppercase tracking-[0.35em] text-slate-400">
          Formula Championship
        </div>

        {/* Left-to-right rolling black F1 wheel track */}
        <div className="relative mt-14 w-full pt-8 pb-3">
          {/* Rolling black F1 wheel */}
          <div
            className="absolute top-0 -ml-7 transition-[left] duration-150 ease-out"
            style={{ left: `${clamped * 100}%` }}
          >
            <F1BlackWheelSVG size={56} rotationDeg={rotation} />
          </div>

          {/* Track surface bar */}
          <div className="mt-6 h-2.5 w-full overflow-hidden rounded-full border border-white/10 bg-[#0d1119]">
            <div
              className="h-full rounded-full bg-amber-400/90 transition-[width] duration-150 ease-out"
              style={{ width: `${pct}%` }}
            />
          </div>

          {/* Kerb ticks */}
          <div className="mt-2 flex items-center justify-between text-[11px] font-medium uppercase tracking-[0.22em] text-slate-400">
            <span>{subtitle}</span>
            <span className="font-mono text-amber-300">{pct}%</span>
          </div>
          {detail && (
            <div className="mt-1 text-center text-[11px] text-slate-500">{detail}</div>
          )}
        </div>
      </div>
    </div>
  );
};
