import * as THREE from 'three';
import type { Team } from '../brands';
import { RECT, SWATCH } from './shape';

type Ctx = CanvasRenderingContext2D;

/**
 * Paints a team's bodywork. Shapes are drawn on a unit square per panel:
 * x 0 nose to 1 tail, y 0 sill to 1 spine, and mirrored for the other side of the car.
 */
export function paintLivery(t: Team, size: number, aniso: number) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.fillStyle = t.base;
  g.fillRect(0, 0, size, size);

  const panel = (rect: readonly number[], draw: (g: Ctx) => void) => {
    const top = (1 - rect[3]) * size, h = (rect[3] - rect[1]) * size;
    for (const half of [0, 1]) {
      g.save();
      g.beginPath();
      g.rect(0, half ? top : top + h / 2, size, h / 2);
      g.clip();
      // Left side occupies the lower half (v 0 to .5), right side the upper half, flipped.
      if (half) g.setTransform(size, 0, 0, h / 2, 0, top);
      else g.setTransform(size, 0, 0, -h / 2, 0, top + h);
      draw(g);
      g.restore();
    }
  };
  const shape = (g2: Ctx, colour: string, path: (g: Ctx) => void) => {
    g2.fillStyle = colour;
    g2.beginPath();
    path(g2);
    g2.closePath();
    g2.fill();
  };
  const ribbon = (g2: Ctx, colour: string, pts: [number, number][], w: number) => {
    // Constant-height stripe that follows a polyline.
    shape(g2, colour, p => {
      pts.forEach(([x, y], i) => (i ? p.lineTo(x, y + w / 2) : p.moveTo(x, y + w / 2)));
      [...pts].reverse().forEach(([x, y]) => p.lineTo(x, y - w / 2));
    });
  };
  const curve = (f: (x: number) => number, a: number, b: number, n = 40): [number, number][] =>
    Array.from({ length: n + 1 }, (_, i) => {
      const x = a + ((b - a) * i) / n;
      return [x, f(x)];
    });
  const under = (g2: Ctx, colour: string, pts: [number, number][]) =>
    shape(g2, colour, p => {
      p.moveTo(pts[0][0], -0.02);
      pts.forEach(([x, y]) => p.lineTo(x, y));
      p.lineTo(pts[pts.length - 1][0], -0.02);
    });
  const over = (g2: Ctx, colour: string, pts: [number, number][]) =>
    shape(g2, colour, p => {
      p.moveTo(pts[0][0], 1.02);
      pts.forEach(([x, y]) => p.lineTo(x, y));
      p.lineTo(pts[pts.length - 1][0], 1.02);
    });
  const ease = (x: number) => x * x * (3 - 2 * x);

  const { second: S, accent: A } = t;
  const carbon = '#0b0c0f';

  switch (t.pattern) {
    case 'blade': {
      const n = curve(x => 0.62 - 0.72 * ease(Math.min(1, x / 0.72)), 0, 0.72);
      panel(RECT.chassis, q => { under(q, S, n); ribbon(q, A, n.map(([x, y]) => [x, y + 0.035]), 0.045); });
      panel(RECT.cover, q => {
        shape(q, S, p => { p.moveTo(0.5, -0.02); p.lineTo(0.74, 1.02); p.lineTo(1.01, 1.02); p.lineTo(1.01, -0.02); });
        shape(q, A, p => { p.moveTo(0.475, -0.02); p.lineTo(0.715, 1.02); p.lineTo(0.735, 1.02); p.lineTo(0.495, -0.02); });
      });
      const d = curve(x => 0.12 + 0.8 * ease(Math.max(0, (x - 0.42) / 0.58)), 0, 1);
      panel(RECT.pod, q => { under(q, S, d); ribbon(q, A, d.map(([x, y]) => [x, y + 0.03]), 0.04); });
      break;
    }
    case 'split': {
      panel(RECT.chassis, q => {
        shape(q, S, p => { p.moveTo(-0.01, -0.02); p.lineTo(0.3, -0.02); p.lineTo(0.2, 1.02); p.lineTo(-0.01, 1.02); });
        shape(q, A, p => { p.moveTo(0.3, -0.02); p.lineTo(0.2, 1.02); p.lineTo(0.215, 1.02); p.lineTo(0.315, -0.02); });
        over(q, S, curve(() => 0.9, 0.2, 1));
      });
      panel(RECT.cover, q => { over(q, S, curve(x => 0.78 - 0.5 * x, 0, 1)); ribbon(q, A, curve(x => 0.76 - 0.5 * x, 0, 1), 0.035); });
      panel(RECT.pod, q => {
        shape(q, S, p => { p.moveTo(0.62, -0.02); p.lineTo(0.76, 1.02); p.lineTo(1.01, 1.02); p.lineTo(1.01, -0.02); });
        shape(q, A, p => { p.moveTo(0.6, -0.02); p.lineTo(0.74, 1.02); p.lineTo(0.755, 1.02); p.lineTo(0.615, -0.02); });
        under(q, S, curve(() => 0.16, 0, 0.7));
      });
      break;
    }
    case 'wave': {
      const w = (o: number, k: number) => (x: number) => o + k * Math.sin(x * 5.2 + o * 4);
      panel(RECT.chassis, q => { under(q, S, curve(w(0.3, 0.2), 0, 1)); ribbon(q, A, curve(x => w(0.3, 0.2)(x) + 0.07, 0, 1), 0.05); });
      panel(RECT.cover, q => { under(q, S, curve(w(0.34, 0.24), 0, 1)); ribbon(q, A, curve(x => w(0.34, 0.24)(x) + 0.08, 0, 1), 0.05); });
      panel(RECT.pod, q => { under(q, S, curve(x => 0.12 + 0.62 * ease(Math.max(0, (x - 0.45) / 0.55)) + 0.03 * Math.sin(x * 9), 0, 1)); ribbon(q, A, curve(x => 0.18 + 0.62 * ease(Math.max(0, (x - 0.45) / 0.55)) + 0.03 * Math.sin(x * 9), 0, 1), 0.035); });
      break;
    }
    default: {
      const bar = (q: Ctx, x: number, w: number, colour: string, lean = 0.1) =>
        shape(q, colour, p => { p.moveTo(x, -0.02); p.lineTo(x + lean, 1.02); p.lineTo(x + lean + w, 1.02); p.lineTo(x + w, -0.02); });
      panel(RECT.chassis, q => { bar(q, 0.04, 0.07, S, -0.03); bar(q, 0.13, 0.02, A, -0.03); under(q, S, curve(x => 0.2 + 0.12 * x, 0.2, 1)); });
      panel(RECT.cover, q => { bar(q, 0.6, 0.16, S, 0.16); bar(q, 0.8, 0.04, A, 0.16); bar(q, 0.88, 0.2, S, 0.16); });
      panel(RECT.pod, q => { under(q, S, curve(() => 0.14, 0, 1)); bar(q, 0.66, 0.1, S, 0.1); bar(q, 0.79, 0.03, A, 0.1); bar(q, 0.85, 0.2, S, 0.1); });
    }
  }

  /* bare carbon along the sills, shut lines */
  panel(RECT.chassis, q => {
    under(q, carbon, curve(x => 0.05 + 0.1 * x, 0, 1));
    q.fillStyle = 'rgba(0,0,0,.45)';
    for (const x of [0.135, 0.385, 0.6]) q.fillRect(x, 0, 0.0016, 1);
  });
  panel(RECT.pod, q => {
    under(q, carbon, curve(() => 0.07, 0, 1));
    q.fillStyle = 'rgba(0,0,0,.4)';
    for (const x of [0.115, 0.7]) q.fillRect(x, 0, 0.0016, 1);
  });
  panel(RECT.cover, q => {
    q.fillStyle = 'rgba(0,0,0,.4)';
    for (const x of [0.12, 0.56]) q.fillRect(x, 0, 0.0016, 1);
  });

  const sw: [number, string][] = [
    [SWATCH.base, t.base], [SWATCH.second, S], [SWATCH.accent, A], [SWATCH.black, carbon], [SWATCH.white, '#f2f4f8'],
  ];
  for (const [u, colour] of sw) {
    g.fillStyle = colour;
    g.fillRect((u - 0.05) * size, size * 0.94, 0.1 * size, size * 0.06);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = aniso;
  return tex;
}
