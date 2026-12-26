import * as THREE from 'three';
import { BRANDS, drawLogo } from '../brands';
import { makeRng, type Rng } from '../math';

const canvas = (w: number, h: number) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d', { willReadFrequently: true })! };
};

/** Tiling value noise in 0..1. */
function tileNoise(size: number, cells: number, octaves: number, r: Rng) {
  const out = new Float32Array(size * size);
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    const n = cells << o;
    const grid = new Float32Array(n * n);
    for (let i = 0; i < grid.length; i++) grid[i] = r();
    for (let y = 0; y < size; y++) {
      const fy = (y / size) * n, y0 = Math.floor(fy), ty = fy - y0, sy = ty * ty * (3 - 2 * ty);
      const ra = (y0 % n) * n, rb = ((y0 + 1) % n) * n;
      for (let x = 0; x < size; x++) {
        const fx = (x / size) * n, x0 = Math.floor(fx), tx = fx - x0, sx = tx * tx * (3 - 2 * tx);
        const xa = x0 % n, xb = (x0 + 1) % n;
        const p = grid[ra + xa] + (grid[ra + xb] - grid[ra + xa]) * sx;
        const q = grid[rb + xa] + (grid[rb + xb] - grid[rb + xa]) * sx;
        out[y * size + x] += (p + (q - p) * sy) * amp;
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

const spread = (a: Float32Array) => {
  let lo = Infinity, hi = -Infinity;
  for (const v of a) { if (v < lo) lo = v; if (v > hi) hi = v; }
  for (let i = 0; i < a.length; i++) a[i] = (a[i] - lo) / (hi - lo);
  return a;
};

function pack(size: number, r: Float32Array, g: Float32Array, height: Float32Array, bump: number, aniso: number) {
  const px = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const dx = height[y * size + ((x + 1) % size)] - height[y * size + ((x + size - 1) % size)];
      const dy = height[((y + 1) % size) * size + x] - height[((y + size - 1) % size) * size + x];
      px[i * 4] = r[i] * 255;
      px[i * 4 + 1] = g[i] * 255;
      px[i * 4 + 2] = Math.max(0, Math.min(255, 127.5 - dx * bump * 127));
      px[i * 4 + 3] = Math.max(0, Math.min(255, 127.5 - dy * bump * 127));
    }
  }
  const t = new THREE.DataTexture(px, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

/** r, g: cloud noise at two scales. b, a: slope of r, used as ripples. */
export function noiseTexture(aniso: number) {
  const r = makeRng(3);
  const a = spread(tileNoise(256, 8, 5, r));
  const b = spread(tileNoise(256, 4, 5, r));
  return pack(256, a, b, a, 5, aniso);
}

/** r: stone speckle, g: cracks and seams, b, a: slope. */
export function asphaltTexture(aniso: number) {
  const size = 512, r = makeRng(9);
  const fine = tileNoise(size, 128, 2, r), mid = tileNoise(size, 24, 3, r);
  const stone = new Float32Array(size * size), crack = new Float32Array(size * size);
  for (let i = 0; i < stone.length; i++) {
    const v = fine[i] * 0.62 + mid[i] * 0.38;
    stone[i] = Math.min(1, Math.max(0, (v - 0.28) * 2.1));
    crack[i] = Math.pow(1 - Math.min(1, Math.abs(mid[i] - 0.5) * 9), 3);
  }
  return pack(size, stone, crack, stone, 2.4, aniso);
}

export const ATLAS_COLS = 2;
export const ATLAS_ROWS = 8;

/** Sponsor logos in white on clear, two columns of 4:1 cells. Tinted wherever they are used. */
export function brandAtlas(aniso: number) {
  const cw = 1024, ch = 256;
  const { c, g } = canvas(cw * ATLAS_COLS, ch * ATLAS_ROWS);
  BRANDS.forEach((b, i) => {
    const x = (i % ATLAS_COLS) * cw, y = Math.floor(i / ATLAS_COLS) * ch;
    drawLogo(g, b, x + 34, y + 34, cw - 68, ch - 68, '#fff');
  });
  const y = Math.floor(BRANDS.length / ATLAS_COLS) * ch;
  g.fillStyle = '#fff';
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  g.font = 'italic expanded 900 184px Saira';
  g.fillText('F101', 512, y + 138, 960);
  g.font = 'italic expanded 900 164px Saira';
  g.fillText('RACING', 1536, y + 138, 960);
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = aniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
export const CELL_TITLE = 12;
export const CELL_GP = 13;

/** u0, v0, u1, v1 of an atlas cell, with v running up. */
export function brandCell(i: number): [number, number, number, number] {
  const x = i % ATLAS_COLS, y = Math.floor(i / ATLAS_COLS);
  return [x / ATLAS_COLS, 1 - (y + 1) / ATLAS_ROWS, (x + 1) / ATLAS_COLS, 1 - y / ATLAS_ROWS];
}

/** Full-colour adverts for the city screens: 2 columns x 6 rows of 2:1 posters. */
export function posterAtlas(cell: number, aniso: number) {
  const W = cell, H = cell / 2;
  const { c, g } = canvas(W * 2, H * 6);
  BRANDS.forEach((b, i) => {
    g.save();
    g.translate((i % 2) * W, Math.floor(i / 2) * H);
    g.scale(W / 1024, H / 512);
    g.beginPath();
    g.rect(0, 0, 1024, 512);
    g.clip();
    g.fillStyle = b.bg;
    g.fillRect(0, 0, 1024, 512);
    const tag = (x: number, y: number, size: number, colour: string, align: CanvasTextAlign = 'left') => {
      g.fillStyle = colour;
      g.textAlign = align;
      g.textBaseline = 'alphabetic';
      if ('letterSpacing' in g) g.letterSpacing = '0px';
      g.font = `semi-condensed 600 ${size}px Saira`;
      g.fillText(b.tag, x, y);
    };
    switch (i % 4) {
      case 0:
        drawLogo(g, b, 470, -90, 700, 700, b.pop, { markOnly: true });
        drawLogo(g, b, 56, 250, 640, 130, b.fg, { wordOnly: true, align: 'left' });
        tag(60, 448, 54, b.fg);
        break;
      case 1:
        g.fillStyle = b.pop;
        for (let k = -2; k < 9; k++) {
          g.beginPath();
          g.moveTo(k * 150, 512);
          g.lineTo(k * 150 + 70, 512);
          g.lineTo(k * 150 + 250, 380);
          g.lineTo(k * 150 + 180, 380);
          g.fill();
        }
        drawLogo(g, b, 80, 70, 864, 200, b.fg);
        tag(512, 344, 50, b.fg, 'center');
        break;
      case 2:
        g.fillStyle = b.pop;
        g.fillRect(0, 0, 1024, 26);
        drawLogo(g, b, 40, 120, 944, 230, b.fg, { wordOnly: true });
        drawLogo(g, b, 846, 372, 110, 110, b.pop, { markOnly: true });
        tag(56, 456, 56, b.fg);
        break;
      default:
        g.fillStyle = b.pop;
        g.beginPath();
        g.moveTo(0, 0);
        g.lineTo(430, 0);
        g.lineTo(330, 512);
        g.lineTo(0, 512);
        g.fill();
        drawLogo(g, b, 50, 116, 280, 280, b.bg, { markOnly: true });
        drawLogo(g, b, 450, 150, 520, 120, b.fg, { wordOnly: true, align: 'left' });
        tag(452, 350, 46, b.fg);
    }
    g.restore();
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}

/** Ring of lettering for the tyre wall. */
export function tyreTexture(aniso: number) {
  const { c, g } = canvas(512, 512);
  g.translate(256, 256);
  g.strokeStyle = '#ffc439';
  g.lineWidth = 7;
  for (const a of [0, Math.PI]) {
    g.beginPath();
    g.arc(0, 0, 213, a - .83, a + .83);
    g.stroke();
    g.lineWidth = 2;
    g.beginPath();
    g.arc(0, 0, 202, a - .83, a + .83);
    g.stroke();
    g.lineWidth = 7;
    g.save();
    g.rotate(a);
    g.fillStyle = '#aaa8a4';
    g.fillRect(182, -32, 12, 61);
    g.fillStyle = '#252525';
    for (let i = -30; i < 26; i += 4) g.fillRect(184, i, 8, i % 3 ? 2 : 1);
    g.restore();
  }
  const ring = (text: string, at: number, size: number, colour: string) => {
    g.font = `${size}px "Racing Sans One"`;
    g.fillStyle = colour;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const step = (size * 0.66) / 212;
    [...text].forEach((ch, i) => {
      g.save();
      g.rotate(at + (i - (text.length - 1) / 2) * step);
      g.translate(0, -212);
      g.fillText(ch, 0, 0);
      g.restore();
    });
  };
  ring('GRIPPON', 0, 47, '#ffc439');
  ring('R SOFT', Math.PI, 42, '#ffc439');
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}

export function detailTexture(kind: 'carbon' | 'slick' | 'hub', aniso: number) {
  const size = kind === 'carbon' ? 256 : 512;
  const { c, g } = canvas(size, size);
  const random = makeRng(174);
  if (kind === 'hub') {
    g.translate(256, 256);
    g.fillStyle = '#242731';
    g.fillRect(-256, -256, 512, 512);
    for (let i = 0; i < 270; i++) {
      g.strokeStyle = `rgba(138,145,158,${random() * .13})`;
      g.beginPath(); g.arc(0, 0, i, 0, Math.PI * 2); g.stroke();
    }
    for (const [r, w, col] of [[84, 12, '#15161a'], [76, 4, '#83868c'], [224, 8, '#121316'], [246, 4, '#777b82']] as const) {
      g.lineWidth = w; g.strokeStyle = col;
      g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke();
    }
    for (let i = 0; i < 16; i++) {
      g.rotate(Math.PI / 8);
      g.fillStyle = '#090b0c';
      g.strokeStyle = '#565c64';
      g.lineWidth = 1.5;
      g.beginPath(); g.ellipse(0, 197, 7, 12, -.37, 0, Math.PI * 2); g.stroke(); g.fill();
      if (i % 2) {
        g.beginPath(); g.arc(0, 114, 4, 0, Math.PI * 2); g.stroke(); g.fill();
      }
    }
  } else {
    const image = g.createImageData(size, size);
    for (let y = 0; y < size; y++) {
      const line = random() * 6 + (Math.abs(y - size / 2) < 2 ? -6 : 0);
      for (let x = 0; x < size; x++) {
        const i = (y * size + x) * 4;
        const weave = ((x >> 2) + (y >> 2)) % 4 < 2;
        const g0 = kind === 'slick' ? 29 + random() * 13 + line : 23 + ((weave ? x : y) % 4) * 4.6 + (weave ? 8 : 0);
        image.data.set([g0, g0 + 1, g0 + 4, 255], i);
      }
    }
    g.putImageData(image, 0, 0);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (kind === 'slick') t.repeat.x = 3;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}

/** Race number and driver code on clear. */
export function numberTexture(num: number, ink: string, aniso: number) {
  const { c, g } = canvas(256, 256);
  g.fillStyle = ink;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = 'italic condensed 900 210px Saira';
  g.fillText(String(num), 124, 138, 236);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}

/** Official F101 formatted driver nameplate printed on the car chassis. */
export function namePlateTexture(label: string, num: number, accent: string, aniso: number) {
  const W = 512, H = 104;
  const { c, g } = canvas(W, H);
  const clean = (label || 'RACER').toUpperCase().slice(0, 12);
  const numStr = String(num).padStart(2, '0');

  // Slanted carbon-dark backing badge
  g.save();
  g.beginPath();
  g.moveTo(22, 10);
  g.lineTo(W - 10, 10);
  g.lineTo(W - 24, H - 10);
  g.lineTo(8, H - 10);
  g.closePath();
  g.fillStyle = 'rgba(8, 11, 18, 0.86)';
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = 'rgba(255, 255, 255, 0.24)';
  g.stroke();

  // Left team-accent slash bar
  g.beginPath();
  g.moveTo(22, 10);
  g.lineTo(44, 10);
  g.lineTo(30, H - 10);
  g.lineTo(8, H - 10);
  g.closePath();
  g.fillStyle = accent;
  g.fill();

  // Right number tab
  g.beginPath();
  g.moveTo(W - 116, 16);
  g.lineTo(W - 18, 16);
  g.lineTo(W - 29, H - 16);
  g.lineTo(W - 127, H - 16);
  g.closePath();
  g.fillStyle = accent;
  g.fill();

  // Formatted driver name
  g.fillStyle = '#ffffff';
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.font = 'italic condensed 800 52px Saira';
  g.fillText(clean, 56, H / 2 + 3, W - 196);

  // Formatted race number inside accent tab
  g.fillStyle = '#090c12';
  g.textAlign = 'center';
  g.font = 'italic condensed 900 46px Saira';
  g.fillText(`#${numStr}`, W - 72, H / 2 + 3, 88);
  g.restore();

  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}
