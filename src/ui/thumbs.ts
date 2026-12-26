import { LEVELS } from '../game/levels';
import { Track } from '../game/sim/Track';

export interface TrackMap {
  /** Normalised centre-line points in a 100 x 62 box. */
  pts: [number, number][];
  accent: string;
  /** Raw-to-normalised transform, so live dots land on the same map. */
  frame: { x0: number; y0: number; k: number; ox: number; oy: number };
}

const maps = new Map<number, TrackMap>();
const thumbs = new Map<string, string>();

export function trackMap(level: number): TrackMap {
  let m = maps.get(level);
  if (!m) {
    const t = new Track(LEVELS[level]);
    const raw: [number, number][] = [];
    const step = Math.max(1, Math.floor(t.n / 220));
    for (let i = 0; i < t.n; i += step) raw.push([-t.x[i], -t.z[i]]);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (const [x, y] of raw) {
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
    const k = Math.min(92 / (x1 - x0), 54 / (y1 - y0));
    const ox = (100 - (x1 - x0) * k) / 2, oy = (62 - (y1 - y0) * k) / 2;
    m = {
      pts: raw.map(([x, y]) => [ox + (x - x0) * k, oy + (y - y0) * k]),
      accent: LEVELS[level].theme.a,
      frame: { x0, y0, k, ox, oy },
    };
    maps.set(level, m);
  }
  return m;
}

/** Small preview card for the track picker. */
export function trackThumb(level: number): string {
  const key = String(level);
  let u = thumbs.get(key);
  if (!u) {
    const m = trackMap(level);
    const c = document.createElement('canvas');
    c.width = 200;
    c.height = 124;
    const g = c.getContext('2d')!;
    g.fillStyle = '#070b12';
    g.fillRect(0, 0, 200, 124);
    const line = (pts: [number, number][], w: number, style: string) => {
      g.strokeStyle = style;
      g.lineWidth = w;
      g.lineJoin = 'round';
      g.lineCap = 'round';
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x * 2, y * 2) : g.moveTo(x * 2, y * 2)));
      g.closePath();
      g.stroke();
    };
    line(m.pts, 9, 'rgba(255,255,255,0.08)');
    line(m.pts, 5, '#232c3d');
    line(m.pts, 2, m.accent);
    // start line
    const [sx, sy] = m.pts[0];
    g.fillStyle = '#fff';
    g.fillRect(sx * 2 - 2, sy * 2 - 2, 4, 4);
    u = c.toDataURL();
    thumbs.set(key, u);
  }
  return u;
}
