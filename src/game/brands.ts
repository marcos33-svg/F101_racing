import { themeFor, type ThemeId } from './themes';

/*
 * Every company here is invented for the game. To use real sponsors you have the rights to,
 * change the name, colours and mark below: cars, walls, gates and city screens all read from this list.
 */
type Ctx = CanvasRenderingContext2D;

export interface Brand {
  name: string;
  tag: string;
  bg: string;
  fg: string;
  pop: string;
  /** Canvas font with {s} standing in for the size. */
  font: string;
  spacing?: number;
  /** Draws in a 100 x 100 box using the current fill and stroke colour. */
  mark: (c: Ctx) => void;
}

const poly = (c: Ctx, pts: [number, number][]) => {
  c.beginPath();
  pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y)));
  c.closePath();
};
const ring = (c: Ctx, x: number, y: number, r: number, w: number, a = 0, b = Math.PI * 2) => {
  c.lineWidth = w;
  c.beginPath();
  c.arc(x, y, r, a, b);
  c.stroke();
};
const dot = (c: Ctx, x: number, y: number, r: number) => {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fill();
};

export const BRANDS: Brand[] = [
  {
    name: 'ARCVOLT', tag: 'Store the storm', bg: '#0b1fd6', fg: '#ffffff', pop: '#ffe100',
    font: '400 {s}px Michroma',
    mark: c => {
      ring(c, 50, 50, 43, 9, -0.75, Math.PI * 1.62);
      poly(c, [[62, 0], [25, 56], [47, 56], [37, 100], [78, 40], [55, 40]]);
      c.fill();
    },
  },
  {
    name: 'GRIPPON', tag: 'Holds the wet line', bg: '#ffc400', fg: '#0a0a0c', pop: '#e8300c',
    font: '400 {s}px "Racing Sans One"',
    mark: c => {
      for (let i = 0; i < 3; i++) {
        const y = 4 + i * 29;
        poly(c, [[4, y + 24], [50, y], [96, y + 24], [96, y + 38], [50, y + 14], [4, y + 38]]);
        c.fill();
      }
    },
  },
  {
    name: 'OKTIVA', tag: 'Burns clean, runs mean', bg: '#d80f2a', fg: '#ffffff', pop: '#ffb199',
    font: '400 {s}px "Krona One"',
    mark: c => {
      c.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = Math.PI / 8 + (i * Math.PI) / 4;
        c.lineTo(50 + Math.cos(a) * 50, 50 + Math.sin(a) * 50);
      }
      c.closePath();
      c.moveTo(78, 50);
      c.arc(50, 50, 28, 0, Math.PI * 2);
      c.fill('evenodd');
      dot(c, 50, 50, 12);
    },
  },
  {
    name: 'nimbo', tag: 'Compute above the clouds', bg: '#e9f4ff', fg: '#0a2a5c', pop: '#2ab4ff',
    font: '700 {s}px Comfortaa',
    mark: c => {
      for (const [x, y, w] of [[24, 14, 48], [4, 41, 84], [32, 68, 64]]) {
        c.beginPath();
        c.roundRect(x, y, w, 18, 9);
        c.fill();
      }
    },
  },
  {
    name: 'KAIROSEC', tag: 'Every thousandth counts', bg: '#10130f', fg: '#efe3c2', pop: '#c9a24a',
    font: '400 {s}px Marcellus', spacing: 0.08,
    mark: c => {
      ring(c, 50, 50, 45, 5);
      for (let i = 0; i < 12; i++) {
        c.save();
        c.translate(50, 50);
        c.rotate((i * Math.PI) / 6);
        c.fillRect(-1.8, -38, 3.6, i % 3 ? 6 : 12);
        c.restore();
      }
      c.lineWidth = 6;
      c.beginPath();
      c.moveTo(50, 22);
      c.lineTo(50, 50);
      c.lineTo(68, 62);
      c.stroke();
    },
  },
  {
    name: 'Fizzio', tag: 'Shake well, drive better', bg: '#ff2c7d', fg: '#fff6ea', pop: '#ffd23e',
    font: '400 {s}px Yellowtail',
    mark: c => {
      ring(c, 38, 60, 31, 9);
      ring(c, 76, 28, 16, 8);
      dot(c, 84, 76, 11);
      ring(c, 38, 60, 16, 6, Math.PI, Math.PI * 1.5);
    },
  },
  {
    name: 'SKYLARQ', tag: 'Leave the ground', bg: '#00736c', fg: '#f2fffb', pop: '#ff8a2b',
    font: '700 {s}px Syncopate',
    mark: c => {
      c.beginPath();
      c.moveTo(0, 62);
      c.quadraticCurveTo(48, 58, 100, 6);
      c.quadraticCurveTo(82, 56, 34, 72);
      c.closePath();
      c.fill();
      c.beginPath();
      c.moveTo(22, 90);
      c.quadraticCurveTo(60, 84, 92, 40);
      c.quadraticCurveTo(84, 78, 50, 94);
      c.closePath();
      c.fill();
    },
  },
  {
    name: 'TETRAFORM', tag: 'Four cores, no mercy', bg: '#12151a', fg: '#b8ff1f', pop: '#5d7a14',
    font: '700 {s}px Goldman',
    mark: c => {
      c.fillRect(4, 4, 42, 42);
      c.fillRect(4, 54, 42, 42);
      c.fillRect(54, 54, 42, 42);
      c.save();
      c.translate(75, 25);
      c.rotate(Math.PI / 4);
      c.fillRect(-17, -17, 34, 34);
      c.restore();
    },
  },
  {
    name: 'ORBANK', tag: 'Money in motion', bg: '#0a1740', fg: '#f4d489', pop: '#3557d6',
    font: 'expanded 600 {s}px Saira', spacing: 0.06,
    mark: c => {
      dot(c, 50, 50, 25);
      c.lineWidth = 7;
      c.beginPath();
      c.ellipse(50, 50, 48, 17, -0.45, 0.32, Math.PI * 1.86);
      c.stroke();
    },
  },
  {
    name: 'DEEPWELL', tag: 'Hydrogen from the deep', bg: '#0f5cff', fg: '#eafcff', pop: '#3cf5e2',
    font: 'condensed 800 {s}px Saira', spacing: 0.02,
    mark: c => {
      for (const r of [45, 30, 15]) ring(c, 50, 42, r, 9, 0, Math.PI);
      c.fillRect(45.5, 2, 9, 40);
    },
  },
  {
    name: 'HOLOVANE', tag: 'See around corners', bg: '#1a0833', fg: '#f5d9ff', pop: '#b04dff',
    font: '400 {s}px Monoton',
    mark: c => {
      c.lineWidth = 8;
      c.beginPath();
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 6 + (i * Math.PI) / 3;
        c.lineTo(50 + Math.cos(a) * 45, 50 + Math.sin(a) * 45);
      }
      c.closePath();
      c.stroke();
      c.beginPath();
      for (const a of [Math.PI / 6, (5 * Math.PI) / 6, (3 * Math.PI) / 2]) {
        c.moveTo(50, 50);
        c.lineTo(50 + Math.cos(a) * 45, 50 + Math.sin(a) * 45);
      }
      c.stroke();
    },
  },
  {
    name: 'NOVA RAMEN', tag: 'Open until sunrise', bg: '#ff4b14', fg: '#fff3d6', pop: '#7a1000',
    font: '400 {s}px Bungee',
    mark: c => {
      c.beginPath();
      c.arc(50, 48, 44, 0, Math.PI);
      c.closePath();
      c.fill();
      c.fillRect(30, 92, 40, 8);
      poly(c, [[50, 0], [56, 15], [72, 20], [56, 25], [50, 40], [44, 25], [28, 20], [44, 15]]);
      c.fill();
    },
  },
];

const setFont = (c: Ctx, b: Brand, size: number) => {
  c.font = b.font.replace('{s}', String(size));
  if ('letterSpacing' in c) c.letterSpacing = `${(b.spacing ?? 0) * size}px`;
};

/** Mark and wordmark, scaled to sit inside the box. */
export function drawLogo(
  c: Ctx, b: Brand, x: number, y: number, w: number, h: number, colour: string,
  opt: { markOnly?: boolean; wordOnly?: boolean; align?: 'left' | 'center' } = {},
) {
  c.save();
  c.fillStyle = colour;
  c.strokeStyle = colour;
  c.lineJoin = 'miter';
  c.lineCap = 'butt';
  c.textBaseline = 'alphabetic';
  c.textAlign = 'left';
  setFont(c, b, 100);
  const m = c.measureText(b.name);
  const tw = m.width;
  const up = m.actualBoundingBoxAscent, down = m.actualBoundingBoxDescent;
  const th = up + down;
  const mark = opt.wordOnly ? 0 : th * 1.18;
  const gap = opt.wordOnly || opt.markOnly ? 0 : th * 0.36;
  const total = opt.markOnly ? mark : mark + gap + tw;
  const tall = Math.max(mark, th);
  const k = Math.min(w / total, h / tall);
  const ox = opt.align === 'left' ? x : x + (w - total * k) / 2;
  c.translate(ox, y + h / 2);
  c.scale(k, k);
  if (!opt.wordOnly) {
    c.save();
    c.translate(0, -mark / 2);
    c.scale(mark / 100, mark / 100);
    b.mark(c);
    c.restore();
  }
  if (!opt.markOnly) c.fillText(b.name, mark + gap, th / 2 - down);
  c.restore();
}

export interface Team {
  name: string;
  short: string;
  base: string;
  second: string;
  accent: string;
  /** Colour of sponsor logos on the bodywork. */
  ink: string;
  /** UI and boost trail colour. */
  glow: string;
  pattern: 'blade' | 'split' | 'wave' | 'bands';
  /** Brand indexes: sidepod, engine cover, nose side, rear wing. */
  sponsors: [number, number, number, number];
}

export const TEAMS: Team[] = [
  { name: 'Arcvolt Racing', short: 'ARC', base: '#1740ff', second: '#f4f7ff', accent: '#ffe100', ink: '#ffffff', glow: '#4d8dff', pattern: 'blade', sponsors: [0, 8, 1, 0] },
  { name: 'Grippon Works', short: 'GRP', base: '#ffb700', second: '#101014', accent: '#ff3d14', ink: '#101014', glow: '#ffc53d', pattern: 'split', sponsors: [1, 2, 7, 1] },
  { name: 'Scuderia Oktiva', short: 'OKT', base: '#d30b24', second: '#17090b', accent: '#ffffff', ink: '#ffffff', glow: '#ff4256', pattern: 'wave', sponsors: [2, 4, 1, 2] },
  { name: 'Nimbo Aero', short: 'NIM', base: '#eef4fb', second: '#1fa9ff', accent: '#0a2a5c', ink: '#0a2a5c', glow: '#7fd0ff', pattern: 'blade', sponsors: [3, 10, 6, 3] },
  { name: 'Skylarq GP', short: 'SKY', base: '#008f86', second: '#04211f', accent: '#ff7a1a', ink: '#f2fffb', glow: '#1fe0cf', pattern: 'bands', sponsors: [6, 5, 1, 6] },
  { name: 'Tetraform Lab', short: 'TET', base: '#16191f', second: '#a4f000', accent: '#ffffff', ink: '#b8ff1f', glow: '#b8ff1f', pattern: 'split', sponsors: [7, 3, 9, 7] },
  { name: 'Fizzio Racing', short: 'FIZ', base: '#ff2a78', second: '#fff0dc', accent: '#5b0a2c', ink: '#fff6ea', glow: '#ff5c9b', pattern: 'wave', sponsors: [5, 11, 1, 5] },
  { name: 'Orbank Mercury', short: 'ORB', base: '#0c1c55', second: '#e2b04a', accent: '#f4e6c2', ink: '#f4d489', glow: '#f1c766', pattern: 'bands', sponsors: [8, 4, 6, 8] },
  { name: 'Kairosec Silver', short: 'KAI', base: '#b4bcc8', second: '#15171b', accent: '#e3172e', ink: '#15171b', glow: '#dfe6f0', pattern: 'blade', sponsors: [4, 0, 2, 4] },
  { name: 'Deepwell Hydro', short: 'DPW', base: '#5a22f0', second: '#2ff0dc', accent: '#ffffff', ink: '#ffffff', glow: '#a07bff', pattern: 'wave', sponsors: [9, 7, 10, 9] },
];

export const DRIVERS = [
  { name: 'Ines Varga', code: 'VAR', number: 7 },
  { name: 'Tobi Okafor', code: 'OKA', number: 23 },
  { name: 'Luca Santangelo', code: 'SAN', number: 16 },
  { name: 'Runa Thorsen', code: 'THO', number: 41 },
  { name: 'Joost Achterberg', code: 'ACH', number: 5 },
  { name: 'Kenji Moriyama', code: 'MOR', number: 88 },
  { name: 'Sofia Duarte', code: 'DUA', number: 12 },
  { name: 'Pia Lindqvist', code: 'LIN', number: 31 },
  { name: 'Arman Rahimi', code: 'RAH', number: 64 },
];

/** Paint schemes the player can choose on top of any team. Index 0 keeps the team colours. */
export interface Paint { name: string; base: string; second: string; accent: string; glow: string; ink: string }
export const PAINTS: Paint[] = [
  { name: 'Team colours', base: '', second: '', accent: '', glow: '', ink: '' },
  { name: 'Obsidian', base: '#0b0d12', second: '#1fd1c5', accent: '#d31a2b', glow: '#1fd1c5', ink: '#e8eef5' },
  { name: 'Rosso', base: '#c8102e', second: '#15171b', accent: '#ffffff', glow: '#ff4256', ink: '#ffffff' },
  { name: 'Papaya', base: '#ff8000', second: '#0f1a2c', accent: '#47c7fc', glow: '#ffa040', ink: '#101014' },
  { name: 'Royal blue', base: '#0f2fa8', second: '#eef2ff', accent: '#ffd400', glow: '#4d8dff', ink: '#ffffff' },
  { name: 'Racing green', base: '#0b4d3a', second: '#101512', accent: '#f4e3a1', glow: '#3fd49a', ink: '#f2fff8' },
  { name: 'Silver arrow', base: '#b9c0ca', second: '#121418', accent: '#1fd1c5', glow: '#dfe6f0', ink: '#15171b' },
  { name: 'Pearl white', base: '#f1f3f7', second: '#1f3f9c', accent: '#e3172e', glow: '#9fc5ff', ink: '#0a2a5c' },
  { name: 'Violet', base: '#4a1fb8', second: '#10101a', accent: '#ff5fa2', glow: '#a07bff', ink: '#ffffff' },
  { name: 'Gold', base: '#c99a2e', second: '#1a140a', accent: '#ffffff', glow: '#f1c766', ink: '#1a140a' },
  { name: 'Hot pink', base: '#ff2a78', second: '#1a0b12', accent: '#ffffff', glow: '#ff5c9b', ink: '#ffffff' },
  { name: 'Lime', base: '#b8ff1f', second: '#16191f', accent: '#ffffff', glow: '#b8ff1f', ink: '#101014' },
  { name: 'Matte grey', base: '#3a3f47', second: '#0e1013', accent: '#ff6a00', glow: '#ffb27a', ink: '#f2f2f2' },
];

export type Pattern = Team['pattern'];
export const PATTERNS: { id: Pattern; name: string }[] = [
  { id: 'blade', name: 'Blade' },
  { id: 'split', name: 'Split' },
  { id: 'wave', name: 'Wave' },
  { id: 'bands', name: 'Bands' },
];

/** Player's car customisation. Sent temporarily to other players when a match starts. */
export interface CarCustom {
  team: number;
  skin?: ThemeId;
  /** Keep the custom paint underneath the art when choosing a different finish. */
  usePaint?: boolean;
  /** 0 = team colours, 1..PAINTS-1 = preset paint, -1 = custom hex colours below. */
  paint: number;
  base: string;
  second: string;
  accent: string;
  pattern: Pattern;
  number: number;
  /** Driver name printed on the chassis in the official F101 format. */
  carName: string;
}

/** Sanitises any input into the game's uppercase F101 chassis lettering format. */
export function formatCarName(raw: string): string {
  return raw
    .toUpperCase()
    .replace(/[^A-Z0-9 .-]/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 12);
}

function autoInk(hex: string): string {
  const h = hex.replace('#', '');
  if (h.length !== 6) return '#ffffff';
  const r = parseInt(h.slice(0, 2), 16), g = parseInt(h.slice(2, 4), 16), b = parseInt(h.slice(4, 6), 16);
  return (r * 0.299 + g * 0.587 + b * 0.114) > 165 ? '#101218' : '#ffffff';
}

/* Team and paint travel together as one number when no custom colours are used. */
export const encodeTeam = (team: number, paint: number) => Math.max(0, paint) * TEAMS.length + team;
export const teamOf = (code: number) => ((code % TEAMS.length) + TEAMS.length) % TEAMS.length;
export const paintOf = (code: number) => Math.floor(Math.max(0, code) / TEAMS.length) % PAINTS.length;
export const resolveTeam = (code: number): Team => {
  const t = TEAMS[teamOf(code)], p = PAINTS[paintOf(code)];
  return paintOf(code) ? { ...t, base: p.base, second: p.second, accent: p.accent, glow: p.glow, ink: p.ink } : t;
};

/** Resolves either a numeric team code (bots) or a full CarCustom (player / remote friend). */
export function resolveCarSpec(spec: number | CarCustom, fallbackNum = 1, fallbackName = ''): { team: Team; number: number; carName: string } {
  if (typeof spec === 'number') {
    return { team: resolveTeam(spec), number: fallbackNum, carName: formatCarName(fallbackName) };
  }
  const baseTeam = TEAMS[teamOf(spec.team)];
  let team: Team;
  if (spec.paint === -1) {
    const base = spec.base || baseTeam.base;
    const second = spec.second || baseTeam.second;
    const accent = spec.accent || baseTeam.accent;
    team = {
      ...baseTeam,
      base,
      second,
      accent,
      glow: accent,
      ink: autoInk(base),
      pattern: spec.pattern || baseTeam.pattern,
    };
  } else if (spec.paint > 0 && PAINTS[spec.paint]) {
    const p = PAINTS[spec.paint];
    team = {
      ...baseTeam,
      base: p.base,
      second: p.second,
      accent: p.accent,
      glow: p.glow,
      ink: p.ink,
      pattern: spec.pattern || baseTeam.pattern,
    };
  } else {
    team = { ...baseTeam, pattern: spec.pattern || baseTeam.pattern };
  }
  const theme = themeFor(spec.skin);
  if (theme && !spec.usePaint) {
    const { base, second, accent, glow, ink } = theme;
    team = { ...team, base, second, accent, glow, ink };
  }
  const num = Math.max(1, Math.min(99, Math.round(spec.number || fallbackNum)));
  return { team, number: num, carName: formatCarName(spec.carName || fallbackName).trim() };
}
