import { TEAMS, type CarCustom } from './brands';
import type { Difficulty } from './levels';
import type { Quality } from './render/shared';

export interface Best { lap: number; rank: number }

export interface Save {
  /** Player profile name shown in the top-left profile badge and race standings. */
  name: string;
  /** Built-in avatar id ('preset:0'..'preset:7') or uploaded square data-URL. */
  avatar: string;
  /** Saved car customisation applied to the player's showcase and race car. */
  custom: CarCustom;
  team: number;
  paint: number;
  difficulty: Difficulty;
  open: number;
  best: Record<string, Best>;
  quality: 'auto' | Quality;
  volume: number;
  music: boolean;
  guide: boolean;
  camera: number;
  autoGas: boolean;
  /** Mobile steering mode: on-screen buttons or phone tilt (gyro). */
  controlMode: 'buttons' | 'gyro';
  gyroSens: number;
  calm: boolean;
}

const KEY = 'f101-racing-v1';

export const DEFAULT_CUSTOM: CarCustom = {
  team: 0,
  skin: 'dragon',
  paint: 1,
  base: TEAMS[0].base,
  second: TEAMS[0].second,
  accent: TEAMS[0].accent,
  pattern: 'blade',
  number: 1,
  carName: 'F101 PRO',
};

const FRESH: Save = {
  name: 'Racer 01',
  avatar: 'preset:0',
  custom: { ...DEFAULT_CUSTOM },
  team: 0,
  paint: 1,
  difficulty: 'medium',
  open: 0,
  best: {},
  quality: 'auto',
  volume: 0.7,
  music: true,
  guide: true,
  camera: 0,
  autoGas: false,
  controlMode: 'buttons',
  gyroSens: 1.0,
  calm: false,
};

/** Private windows and embedded frames can refuse storage, so progress then lasts for the session. */
export function load(): Save {
  const calm = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return {
      ...FRESH,
      calm,
      ...raw,
      custom: raw.custom ? { ...DEFAULT_CUSTOM, skin: 'none', ...raw.custom } : { ...DEFAULT_CUSTOM },
    };
  } catch {
    return { ...FRESH, calm, custom: { ...DEFAULT_CUSTOM } };
  }
}

export function save(s: Save) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    /* storage unavailable */
  }
}
