import type { LevelDef } from '../levels';
import { clamp, mod, wrapAngle } from '../math';
import { brakeForce, cornerSpeed } from './physics';

/*
 * Conventions used everywhere in the game:
 *   heading 0 looks along +z, and turning left increases it.
 *   s = distance along the centre line, d = offset from it, positive to the left.
 */

export interface Pose {
  x: number; y: number; z: number;
  tx: number; tz: number;
  nx: number; nz: number;
  th: number; k: number; slope: number; bank: number;
}
export const makePose = (): Pose => ({
  x: 0, y: 0, z: 0, tx: 0, tz: 1, nx: 1, nz: 0, th: 0, k: 0, slope: 0, bank: 0,
});

type P3 = [number, number, number];

/**
 * Straights joined by arcs. The level lists corners in map view, so x is flipped here:
 * seen from above with +z up the page, world +x points left.
 */
export function layOut(def: LevelDef): P3[] {
  const v = def.points.map(([x, z, y, r]) => ({ x: -x, z, y, r }));
  const n = v.length;
  const dir = (i: number) => {
    const a = v[mod(i, n)], b = v[mod(i + 1, n)];
    const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz);
    return { x: dx / l, z: dz / l, l, th: Math.atan2(dx, dz) };
  };
  const out: P3[] = [];
  const straight = (ax: number, az: number, ay: number, bx: number, bz: number, by: number) => {
    const l = Math.hypot(bx - ax, bz - az), m = Math.max(1, Math.round(l / 2));
    for (let i = 0; i < m; i++) {
      const t = i / m;
      out.push([ax + (bx - ax) * t, az + (bz - az) * t, ay + (by - ay) * t]);
    }
  };
  const first = dir(0);
  const y0 = v[0].y + ((v[1].y - v[0].y) * def.start) / first.l;
  const sx = v[0].x + first.x * def.start, sz = v[0].z + first.z * def.start;
  let cx = sx, cz = sz, cy = y0;
  for (let q = 1; q <= n; q++) {
    const c = v[q % n], u = dir(q - 1), w = dir(q);
    const turn = wrapAngle(w.th - u.th);
    const t = c.r * Math.tan(Math.abs(turn) / 2);
    straight(cx, cz, cy, c.x - u.x * t, c.z - u.z * t, c.y);
    const side = Math.sign(turn) || 1;
    const ox = c.x - u.x * t + u.z * side * c.r, oz = c.z - u.z * t - u.x * side * c.r;
    const m = Math.max(2, Math.round((Math.abs(turn) * c.r) / 2));
    for (let i = 0; i < m; i++) {
      const h = u.th + (turn * i) / m;
      out.push([ox - Math.cos(h) * side * c.r, oz + Math.sin(h) * side * c.r, c.y]);
    }
    cx = c.x + w.x * t; cz = c.z + w.z * t; cy = c.y;
  }
  straight(cx, cz, cy, sx, sz, y0);
  return out;
}

/** Even spacing. The count is a multiple of 64 so the racing line solver can work coarse to fine. */
function resample(pts: P3[], target: number): { pts: P3[]; ds: number } {
  const n = pts.length;
  const cum = [0];
  for (let i = 0; i < n; i++) {
    const a = pts[i], b = pts[(i + 1) % n];
    cum.push(cum[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  const total = cum[n];
  const count = Math.max(4, Math.round(total / target / 64)) * 64;
  const ds = total / count;
  const out: P3[] = [];
  let j = 0;
  for (let i = 0; i < count; i++) {
    const s = i * ds;
    while (cum[j + 1] < s) j++;
    const f = (s - cum[j]) / Math.max(1e-9, cum[j + 1] - cum[j]);
    const a = pts[j], b = pts[(j + 1) % n];
    out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f, a[2] + (b[2] - a[2]) * f]);
  }
  return { pts: out, ds };
}

function relax(a: Float64Array, iterations: number) {
  const n = a.length;
  let src: Float64Array = a;
  let dst: Float64Array = new Float64Array(n);
  for (let k = 0; k < iterations; k++) {
    for (let i = 0; i < n; i++) dst[i] = (src[(i + n - 1) % n] + 2 * src[i] + src[(i + 1) % n]) / 4;
    const t = src; src = dst; dst = t;
  }
  if (src !== a) a.set(src);
}

export class Track {
  readonly def: LevelDef;
  readonly n: number;
  readonly ds: number;
  readonly length: number;
  readonly hw: number;
  readonly x: Float64Array;
  readonly y: Float64Array;
  readonly z: Float64Array;
  readonly tx: Float64Array;
  readonly tz: Float64Array;
  readonly k: Float64Array;
  readonly slope: Float64Array;
  readonly bank: Float64Array;
  /** Racing line offset from the centre. */
  readonly line: Float64Array;
  /** Fastest speed that still makes the next corner. */
  readonly vref: Float64Array;
  readonly bounds: { minX: number; maxX: number; minZ: number; maxZ: number };
  readonly charge: { s0: number; s1: number; d: number }[];
  readonly straights: { s: number; len: number }[];

  constructor(def: LevelDef) {
    this.def = def;
    this.hw = def.hw;
    let r = resample(layOut(def), 2);
    {
      const xs = Float64Array.from(r.pts, p => p[0]);
      const zs = Float64Array.from(r.pts, p => p[1]);
      const ys = Float64Array.from(r.pts, p => p[2]);
      relax(xs, 34);
      relax(zs, 34);
      relax(ys, 900);
      r = resample(r.pts.map((_, i) => [xs[i], zs[i], ys[i]] as P3), 2);
    }
    const n = (this.n = r.pts.length);
    const ds = (this.ds = r.ds);
    this.length = n * ds;
    this.x = Float64Array.from(r.pts, p => p[0]);
    this.z = Float64Array.from(r.pts, p => p[1]);
    this.y = Float64Array.from(r.pts, p => p[2]);
    this.tx = new Float64Array(n);
    this.tz = new Float64Array(n);
    this.k = new Float64Array(n);
    this.slope = new Float64Array(n);
    this.bank = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n, b = (i + 1) % n;
      const dx = this.x[b] - this.x[a], dz = this.z[b] - this.z[a];
      const l = Math.hypot(dx, dz) || 1;
      this.tx[i] = dx / l;
      this.tz[i] = dz / l;
      this.slope[i] = (this.y[b] - this.y[a]) / (2 * ds);
    }
    for (let i = 0; i < n; i++) {
      const a = (i + n - 1) % n, b = (i + 1) % n;
      const ha = Math.atan2(this.tx[a], this.tz[a]), hb = Math.atan2(this.tx[b], this.tz[b]);
      this.k[i] = wrapAngle(hb - ha) / (2 * ds);
    }
    relax(this.k, 12);
    for (let i = 0; i < n; i++) this.bank[i] = clamp(this.k[i] * 7, -0.12, 0.12);
    relax(this.bank, 80);

    this.line = this.solveLine(1.9);
    this.vref = this.solveSpeed(def.grip);

    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < n; i++) {
      minX = Math.min(minX, this.x[i]); maxX = Math.max(maxX, this.x[i]);
      minZ = Math.min(minZ, this.z[i]); maxZ = Math.max(maxZ, this.z[i]);
    }
    this.bounds = { minX, maxX, minZ, maxZ };
    this.straights = this.findStraights();
    const sides = [0.55, -0.55, 0];
    this.charge = this.straights
      .filter(r => r.len > 120)
      .map((r, i) => {
        const len = Math.min(100, r.len * 0.4), mid = r.s + r.len * 0.5;
        return { s0: mid - len / 2, s1: mid + len / 2, d: sides[i % 3] * (def.hw - 2.6) };
      });
  }

  /** Runs of nearly straight road, in lap order. */
  private findStraights() {
    const runs: { s: number; len: number }[] = [];
    const n = this.n;
    let from = 0;
    while (from < n && Math.abs(this.k[from]) < 0.0035) from++;
    let start = -1;
    for (let j = 0; j <= n; j++) {
      const i = (from + j) % n, ok = j < n && Math.abs(this.k[i]) < 0.0035;
      if (ok && start < 0) start = from + j;
      if (!ok && start >= 0) {
        const len = (from + j - start) * this.ds;
        if (len > 40) runs.push({ s: mod(start * this.ds, this.length), len });
        start = -1;
      }
    }
    return runs.sort((a, b) => a.s - b.s);
  }

  /** Remi Coulom's K1999 method: even out curvature change along the lap. */
  private solveLine(margin: number) {
    const n = this.n, lim = this.hw - margin;
    const d = new Float64Array(n), px = Float64Array.from(this.x), pz = Float64Array.from(this.z);
    const nx = this.tz, nz = this.tx; // left normal is (tz, -tx)
    const upd = (i: number) => { px[i] = this.x[i] + nx[i] * d[i]; pz[i] = this.z[i] - nz[i] * d[i]; };
    const rinv = (p: number, X: number, Z: number, q: number) => {
      const x1 = px[q] - X, z1 = pz[q] - Z, x2 = px[p] - X, z2 = pz[p] - Z;
      const x3 = px[q] - px[p], z3 = pz[q] - pz[p];
      const m = (x1 * x1 + z1 * z1) * (x2 * x2 + z2 * z2) * (x3 * x3 + z3 * z3);
      return m > 1e-12 ? (2 * (x1 * z2 - x2 * z1)) / Math.sqrt(m) : 0;
    };
    const adjust = (p: number, i: number, q: number, target: number) => {
      const cx = px[q] - px[p], cz = pz[q] - pz[p];
      const a = cx * -nz[i] - cz * nx[i];
      const b = cx * (this.z[i] - pz[p]) - cz * (this.x[i] - px[p]);
      if (Math.abs(a) > 1e-9) d[i] = clamp(-b / a, -this.hw * 1.3, this.hw * 1.3);
      upd(i);
      const e = 1e-3;
      const r = rinv(p, px[i] + nx[i] * e, pz[i] - nz[i] * e, q) / e;
      if (Math.abs(r) > 1e-9) d[i] += target / r;
      d[i] = clamp(d[i], -lim, lim);
      upd(i);
    };
    for (let step = 64; step > 0; step >>= 1) {
      const loops = Math.round(50 * Math.sqrt(step));
      for (let l = 0; l < loops; l++) {
        for (let i = 0; i < n; i += step) {
          const p = mod(i - step, n), pp = mod(i - 2 * step, n), q = (i + step) % n, qq = (i + 2 * step) % n;
          const r0 = rinv(pp, px[p], pz[p], i), r1 = rinv(i, px[q], pz[q], qq);
          const lp = Math.hypot(px[i] - px[p], pz[i] - pz[p]), ln = Math.hypot(px[i] - px[q], pz[i] - pz[q]);
          adjust(p, i, q, (ln * r0 + lp * r1) / (ln + lp));
        }
      }
      if (step > 1) {
        for (let i = 0; i < n; i += step) {
          const q = (i + step) % n;
          for (let j = 1; j < step; j++) {
            d[i + j] = d[i] + ((d[q] - d[i]) * j) / step;
            upd(i + j);
          }
        }
      }
    }
    relax(d, 6);
    return d;
  }

  private solveSpeed(grip: number) {
    const n = this.n;
    const px = new Float64Array(n), pz = new Float64Array(n), v = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      px[i] = this.x[i] + this.tz[i] * this.line[i];
      pz[i] = this.z[i] - this.tx[i] * this.line[i];
    }
    const kk = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const a = mod(i - 3, n), b = (i + 3) % n;
      const x1 = px[i] - px[a], z1 = pz[i] - pz[a], x2 = px[b] - px[i], z2 = pz[b] - pz[i];
      const ang = wrapAngle(Math.atan2(x2, z2) - Math.atan2(x1, z1));
      kk[i] = ang / ((Math.hypot(x1, z1) + Math.hypot(x2, z2)) / 2);
    }
    relax(kk, 6);
    for (let i = 0; i < n; i++) v[i] = cornerSpeed(kk[i], grip * 0.95);
    for (let pass = 0; pass < 2; pass++) {
      for (let i = n - 1; i >= 0; i--) {
        const w = v[(i + 1) % n];
        v[i] = Math.min(v[i], Math.sqrt(w * w + 2 * brakeForce(w) * 0.78 * grip * this.ds));
      }
    }
    return v;
  }

  wrap(s: number) { return mod(s, this.length); }

  /** Shortest signed distance from a to b along the lap. */
  delta(a: number, b: number) {
    const r = mod(b - a, this.length);
    return r > this.length / 2 ? r - this.length : r;
  }

  private at(a: Float64Array, s: number) {
    const f = mod(s, this.length) / this.ds;
    const i = Math.floor(f) % this.n;
    const t = f - Math.floor(f);
    return a[i] + (a[(i + 1) % this.n] - a[i]) * t;
  }
  lineAt(s: number) { return this.at(this.line, s); }
  vrefAt(s: number) { return this.at(this.vref, s); }
  kAt(s: number) { return this.at(this.k, s); }

  poseAt(s: number, out: Pose): Pose {
    const f = mod(s, this.length) / this.ds;
    const i = Math.floor(f) % this.n, j = (i + 1) % this.n, t = f - Math.floor(f);
    const mix = (a: Float64Array) => a[i] + (a[j] - a[i]) * t;
    out.x = mix(this.x); out.y = mix(this.y); out.z = mix(this.z);
    let tx = mix(this.tx), tz = mix(this.tz);
    const l = Math.hypot(tx, tz) || 1;
    tx /= l; tz /= l;
    out.tx = tx; out.tz = tz; out.nx = tz; out.nz = -tx;
    out.th = Math.atan2(tx, tz);
    out.k = mix(this.k); out.slope = mix(this.slope); out.bank = mix(this.bank);
    return out;
  }

  /** Nearest point on the lap. A hint keeps the search on the right deck where roads cross. */
  project(x: number, z: number, hint: number, out: { s: number; d: number; i: number }) {
    const n = this.n;
    let best = 0, bd = Infinity;
    const from = hint < 0 ? 0 : hint - 16, to = hint < 0 ? n - 1 : hint + 16;
    for (let j = from; j <= to; j++) {
      const i = mod(j, n);
      const dx = x - this.x[i], dz = z - this.z[i], q = dx * dx + dz * dz;
      if (q < bd) { bd = q; best = i; }
    }
    const dx = x - this.x[best], dz = z - this.z[best];
    const t = dx * this.tx[best] + dz * this.tz[best];
    const d = dx * this.tz[best] - dz * this.tx[best];
    const k = this.k[best];
    out.i = best;
    out.s = mod(best * this.ds + t / Math.max(0.2, 1 - k * d), this.length);
    out.d = d - (k * t * t) / 2;
    return out;
  }

  /** Distance from a point to the nearest road centre, plus that road's height. */
  nearest(x: number, z: number, stride = 4) {
    let bd = Infinity, bi = 0;
    for (let i = 0; i < this.n; i += stride) {
      const dx = x - this.x[i], dz = z - this.z[i], q = dx * dx + dz * dz;
      if (q < bd) { bd = q; bi = i; }
    }
    return { dist: Math.sqrt(bd), i: bi, y: this.y[bi] };
  }

  inTunnel(s: number) {
    const f = mod(s, this.length) / this.length;
    return this.def.tunnels.some(([a, b]) => f >= a && f <= b);
  }

  /** Starting position k on the grid, 0 = pole. */
  gridSlot(k: number) {
    return { s: this.length - (9 + k * 8.5), d: k % 2 === 0 ? 3.1 : -3.1 };
  }
}
