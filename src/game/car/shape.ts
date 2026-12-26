import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clamp } from '../math';

/*
 * A 5.6 m single-seater built from cross-sections. +z is forward, +x is the car's left.
 * `q` sets mesh density: 1 for the player's car, lower for the field.
 */
type P = [number, number, number];
type Rect = [number, number, number, number];

/** Areas of the livery texture (u0, v0, u1, v1). u runs nose to tail, v runs around the body. */
export const RECT = {
  chassis: [0, 0.66, 1, 1] as Rect,
  cover: [0, 0.36, 1, 0.64] as Rect,
  pod: [0, 0.08, 1, 0.34] as Rect,
};
export const SWATCH = { base: 0.05, second: 0.15, accent: 0.25, black: 0.35, white: 0.45 };
const flat = (u: number): Rect => [u, 0.03, u, 0.03];

export type Bucket = 'paint' | 'carbon' | 'dark' | 'metal' | 'visor';
export type Buckets = Record<Bucket, THREE.BufferGeometry[]>;

/** Cubic through rows of numbers keyed by their first column (descending). */
function rowAt(keys: number[][], z: number): number[] {
  const n = keys.length;
  let i = 0;
  while (i < n - 2 && z < keys[i + 1][0]) i++;
  const a = keys[i], b = keys[i + 1], h = b[0] - a[0];
  const t = clamp((z - a[0]) / h, 0, 1), t2 = t * t, t3 = t2 * t;
  const p = keys[i - 1], q = keys[i + 2];
  return a.map((av, c) => {
    if (c === 0) return z;
    const m0 = p ? ((b[c] - p[c]) / (b[0] - p[0])) * h : b[c] - av;
    const m1 = q ? ((q[c] - av) / (q[0] - a[0])) * h : b[c] - av;
    return (2 * t3 - 3 * t2 + 1) * av + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * b[c] + (t3 - t2) * m1;
  });
}

const pow = (v: number, e: number) => Math.sign(v) * Math.pow(Math.abs(v), e);

/** Skin a list of closed rings. Works out which way is outward by itself. */
function loft(rings: P[][], rect: Rect, caps: { start?: boolean; end?: boolean } = {}) {
  const n = rings.length, m = rings[0].length;
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const A = new THREE.Vector3(), B = new THREE.Vector3(), N = new THREE.Vector3(), C = new THREE.Vector3(), Q = new THREE.Vector3();
  const get = (i: number, j: number, v: THREE.Vector3) => v.fromArray(rings[clamp(i, 0, n - 1)][(j + m) % m]);
  const mid = Math.floor(n / 2);
  C.set(0, 0, 0);
  for (let j = 0; j < m; j++) C.add(get(mid, j, Q));
  C.divideScalar(m);
  const normal = (i: number, j: number) => {
    A.copy(get(i + 1, j, Q)).sub(get(i - 1, j, B));
    B.copy(get(i, j + 1, Q));
    B.sub(get(i, j - 1, Q));
    return N.crossVectors(A, B);
  };
  let vote = 0;
  for (let j = 0; j < m; j++) {
    normal(mid, j);
    vote += N.dot(get(mid, j, Q).sub(C));
  }
  const s = vote >= 0 ? 1 : -1;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= m; j++) {
      get(i, j, Q);
      pos.push(Q.x, Q.y, Q.z);
      normal(i, j).multiplyScalar(s);
      if (N.lengthSq() < 1e-14) N.set(0, 1, 0);
      N.normalize();
      nor.push(N.x, N.y, N.z);
      let v = j / m;
      if (rect === RECT.pod && v <= .5) {
        // Compensate for the steep curvature where the sidepod meets the
        // intake so printed artwork doesn't bulge around the middle.
        const low = rings[i][0][1], high = rings[i][m / 2][1];
        const height = (rings[i][j % m][1] - low) / (high - low);
        v = v * .32 + height * .34;
      }
      uv.push(rect[0] + (rect[2] - rect[0]) * (i / (n - 1)), rect[1] + (rect[3] - rect[1]) * v);
    }
  }
  const w = m + 1;
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < m; j++) {
      const a = i * w + j, b = a + w;
      if (s > 0) idx.push(a, b, a + 1, a + 1, b, b + 1);
      else idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const cap = (i: number, inner: number) => {
    C.set(0, 0, 0);
    for (let j = 0; j < m; j++) C.add(get(i, j, Q));
    C.divideScalar(m);
    get(inner, 0, A).sub(get(i, 0, B));
    N.set(0, 0, 0);
    const base = pos.length / 3;
    const D = new THREE.Vector3();
    for (let j = 0; j < m; j++) {
      get(i, j, A).sub(C);
      get(i, j + 1, B).sub(C);
      N.add(D.crossVectors(A, B));
    }
    N.normalize();
    // Point away from the body.
    D.set(0, 0, 0);
    for (let j = 0; j < m; j++) D.add(get(inner, j, Q));
    D.divideScalar(m).sub(C);
    const out = N.dot(D) > 0 ? -1 : 1;
    N.multiplyScalar(out);
    pos.push(C.x, C.y, C.z);
    nor.push(N.x, N.y, N.z);
    uv.push(rect[0], rect[1]);
    for (let j = 0; j <= m; j++) {
      get(i, j, Q);
      pos.push(Q.x, Q.y, Q.z);
      nor.push(N.x, N.y, N.z);
      uv.push(rect[0], rect[1]);
      if (j < m) {
        if (out > 0) idx.push(base, base + 1 + j, base + 2 + j);
        else idx.push(base, base + 2 + j, base + 1 + j);
      }
    }
  };
  if (caps.start) cap(0, 1);
  if (caps.end) cap(n - 1, n - 2);
  return geometry(pos, nor, uv, idx);
}

function geometry(pos: number[], nor: number[], uv: number[], idx: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** Give a stock shape one livery colour and make sure it can be merged. */
function tint(g: THREE.BufferGeometry, u: number) {
  const n = g.attributes.position.count;
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) { uv[i * 2] = u; uv[i * 2 + 1] = 0.03; }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
  if (!g.index) g.setIndex(Array.from({ length: n }, (_, i) => i));
  return g;
}

/** Flat plate drawn in side view (z, y) and stood up at x. */
function plate(pts: [number, number][], x: number, t: number, u: number) {
  const s = new THREE.Shape(pts.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(s, { depth: t, bevelEnabled: true, bevelThickness: t * 0.3, bevelSize: t * 0.3, bevelSegments: 1, curveSegments: 6 });
  g.rotateY(-Math.PI / 2);
  g.translate(x + t / 2, 0, 0);
  return tint(g, u);
}

function strut(a: P, b: P, r: number, wide: number, u: number, seg = 8) {
  const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), d = B.clone().sub(A);
  const g = new THREE.CylinderGeometry(r, r, d.length(), seg, 1, true);
  g.scale(1, 1, wide);
  const y = d.normalize(), z = new THREE.Vector3(0, 0, 1);
  const x = new THREE.Vector3().crossVectors(y, z).normalize();
  z.crossVectors(x, y);
  g.applyMatrix4(new THREE.Matrix4().makeBasis(x, y, z).setPosition(A.add(B).multiplyScalar(0.5)));
  return tint(g, u);
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, u: number, rx = 0) => {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  g.translate(x, y, z);
  return tint(g, u);
};

/* ------------------------------------------------------------------ main body */

// z, bottom, top, half width, squareness top, squareness bottom, height of widest point
const CHASSIS = [
  [2.82, 0.152, 0.21, 0.062, 2.1, 2.1, 0.5],
  [2.74, 0.152, 0.248, 0.098, 2.3, 2.3, 0.5],
  [2.6, 0.166, 0.312, 0.126, 2.5, 2.5, 0.52],
  [2.3, 0.186, 0.408, 0.146, 2.7, 2.6, 0.55],
  [1.9, 0.2, 0.502, 0.18, 2.9, 2.6, 0.6],
  [1.5, 0.2, 0.582, 0.222, 3, 2.6, 0.62],
  [1.15, 0.18, 0.632, 0.268, 3, 2.7, 0.62],
  [0.8, 0.14, 0.66, 0.322, 3.1, 3, 0.6],
  [0.45, 0.1, 0.672, 0.366, 3.2, 3.4, 0.58],
  [0.1, 0.085, 0.678, 0.392, 3.2, 3.6, 0.56],
  [-0.3, 0.08, 0.682, 0.4, 3.1, 3.6, 0.55],
  [-0.7, 0.08, 0.66, 0.37, 2.8, 3.4, 0.52],
  [-1.1, 0.08, 0.56, 0.3, 2.6, 3.2, 0.5],
];
// z, bottom, top, half width, narrowing towards the top, squareness
const COVER = [
  [-0.4, 0.62, 0.972, 0.142, 0.2, 2.5],
  [-0.52, 0.5, 0.985, 0.182, 0.32, 2.5],
  [-0.78, 0.38, 0.972, 0.248, 0.5, 2.5],
  [-1.1, 0.29, 0.915, 0.29, 0.62, 2.4],
  [-1.45, 0.24, 0.82, 0.275, 0.68, 2.4],
  [-1.8, 0.225, 0.695, 0.222, 0.62, 2.4],
  [-2.12, 0.24, 0.56, 0.155, 0.45, 2.4],
  [-2.4, 0.275, 0.455, 0.1, 0.25, 2.3],
  [-2.54, 0.3, 0.41, 0.07, 0.1, 2.2],
];
// z, inner x, outer x, bottom, top, undercut, squareness
const POD = [
  [0.56, 0.35, 0.735, 0.415, 0.612, 0.02, 2.9],
  [0.44, 0.34, 0.815, 0.352, 0.632, 0.14, 2.9],
  [0.2, 0.33, 0.888, 0.262, 0.64, 0.27, 3],
  [-0.12, 0.32, 0.918, 0.19, 0.634, 0.27, 3.1],
  [-0.48, 0.3, 0.915, 0.15, 0.606, 0.2, 3.1],
  [-0.86, 0.27, 0.845, 0.13, 0.546, 0.11, 3],
  [-1.18, 0.23, 0.68, 0.122, 0.468, 0.05, 2.8],
  [-1.5, 0.18, 0.49, 0.122, 0.39, 0, 2.6],
  [-1.85, 0.13, 0.345, 0.13, 0.318, 0, 2.4],
  [-2.1, 0.09, 0.24, 0.15, 0.27, 0, 2.3],
];

const angle = (j: number, m: number) => -Math.PI / 2 + (j / m) * Math.PI * 2;

const COCKPIT = { z: 0.17, half: 0.56, wide: 0.235 };
const mouth = (z: number) => {
  const f = 1 - Math.pow((z - COCKPIT.z) / COCKPIT.half, 2);
  return f > 0 ? COCKPIT.wide * Math.pow(f, 0.42) : 0;
};

function chassisRing(z: number, m: number, cut: boolean): P[] {
  const [, yb, yt, hw, nt, nb, wide] = rowAt(CHASSIS, z);
  const yc = yb + (yt - yb) * wide;
  const open = cut ? mouth(z) : 0;
  return Array.from({ length: m }, (_, j) => {
    const a = angle(j, m), c = Math.cos(a), s = Math.sin(a), n = s > 0 ? nt : nb;
    const x = hw * pow(c, 2 / n);
    let y = yc + (s > 0 ? yt - yc : yc - yb) * pow(s, 2 / n);
    if (s > 0 && Math.abs(x) < open && y > yc) y = 0.36 + 0.05 * Math.abs(x);
    return [x, y, z];
  });
}
function coverRing(z: number, m: number): P[] {
  const [, yb, yt, hw, taper, n] = rowAt(COVER, z);
  const yc = yb + (yt - yb) * 0.4;
  return Array.from({ length: m }, (_, j) => {
    const a = angle(j, m), c = Math.cos(a), s = Math.sin(a);
    const y = yc + (s > 0 ? yt - yc : yc - yb) * pow(s, 2 / n);
    const f = clamp((y - yb) / (yt - yb), 0, 1);
    return [hw * pow(c, 2 / n) * (1 - taper * Math.pow(f, 1.25)), y, z];
  });
}
function podRing(z: number, side: number, m: number): P[] {
  const [, xi, xo, yb, yt, under, n] = rowAt(POD, z);
  const yc = yb + (yt - yb) * 0.55, xc = (xi + xo) / 2, hw = (xo - xi) / 2;
  return Array.from({ length: m }, (_, j) => {
    const a = angle(j, m), c = Math.cos(a), s = Math.sin(a);
    const y = yc + (s > 0 ? yt - yc : yc - yb) * pow(s, 2 / n);
    const f = clamp((y - yb) / (yt - yb), 0, 1);
    let x = xc + hw * pow(c, 2 / n);
    if (c > 0) x -= under * Math.pow(1 - f, 1.7) * c;
    return [x * side, y, z];
  });
}

const steps = (a: number, b: number, n: number) => Array.from({ length: n }, (_, i) => a + ((b - a) * i) / (n - 1));

/* ---------------------------------------------------------------------- wings */

interface Section { z: number; y: number; c: number; a: number; t: number; k: number }
type Wing = (x: number) => Section;

/** Point on a wing: c 0 leading edge to 1 trailing edge, side 1 upper, -1 lower. */
function wingPoint(w: Section, x: number, c: number, side: number): P {
  const th = w.t * (1.9 * Math.sqrt(Math.max(c, 0)) * (1 - c) + 0.035) * side;
  const cam = -w.k * 4 * c * (1 - c);
  return [x, w.y + w.c * (c * Math.sin(w.a) + (th + cam) * Math.cos(w.a)), w.z - w.c * (c * Math.cos(w.a) - (th + cam) * Math.sin(w.a))];
}
function wing(w: Wing, x0: number, x1: number, n: number, m: number, u: number) {
  const rings = steps(x0, x1, n).map(x => {
    const s = w(x);
    return Array.from({ length: m }, (_, j) => {
      const a = (j / m) * Math.PI * 2;
      return wingPoint(s, x, 0.5 + 0.5 * Math.cos(a), Math.sin(a));
    });
  });
  return loft(rings, flat(u), { start: true, end: true });
}

const sweep = (x: number) => 0.21 * Math.pow(Math.abs(x), 1.9);
const FRONT: Wing[] = [
  x => ({ z: 2.94 - sweep(x), y: 0.082 + 0.045 * Math.exp(-x * x * 22), c: 0.27, a: 0.06, t: 0.1, k: 0.05 }),
  x => ({ z: 2.71 - sweep(x), y: 0.122 + 0.03 * (1 - Math.abs(x)), c: 0.185, a: 0.34, t: 0.09, k: 0.06 }),
  x => ({ z: 2.55 - sweep(x) * 0.96, y: 0.185 + 0.055 * (1 - Math.abs(x)), c: 0.175, a: 0.52, t: 0.08, k: 0.06 }),
];
const REAR_MAIN: Wing = x => ({ z: -2.25 - 0.03 * x * x, y: 0.795 + 0.02 * x * x, c: 0.27, a: 0.2, t: 0.1, k: 0.09 });
/** Drawn around its own hinge so it can open. */
const REAR_FLAP: Wing = () => ({ z: 0, y: 0, c: 0.165, a: 0.82, t: 0.08, k: 0.08 });
export const FLAP_HINGE: P = [0, 0.873, -2.492];
const BEAM: Wing[] = [
  () => ({ z: -2.34, y: 0.405, c: 0.15, a: 0.3, t: 0.09, k: 0.07 }),
  () => ({ z: -2.465, y: 0.462, c: 0.11, a: 0.6, t: 0.09, k: 0.07 }),
];

/* ------------------------------------------------------------------- assembly */

export const AXLE = { front: 1.85, rear: -1.75, radius: 0.36, frontX: 0.845, rearX: 0.798, frontW: 0.305, rearW: 0.405 };

export interface BodyShape {
  parts: Partial<Record<Bucket, THREE.BufferGeometry>>;
  flap: THREE.BufferGeometry;
  helmet: THREE.BufferGeometry;
  helmetBand: THREE.BufferGeometry;
  visor: THREE.BufferGeometry;
}

export function buildBody(q: number): BodyShape {
  const b: Buckets = { paint: [], carbon: [], dark: [], metal: [], visor: [] };
  const M = Math.round(80 * q) & ~1, fine = q > 0.8;

  /* monocoque and nose */
  const zs = [...steps(2.82, 2.5, Math.round(9 * q) + 2), ...steps(2.42, 0.78, Math.round(16 * q) + 3), ...steps(0.73, -0.4, Math.round(26 * q) + 4), ...steps(-0.5, -1.1, 5)];
  b.paint.push(loft(zs.map(z => chassisRing(z, M, true)), RECT.chassis, { start: true }));
  /* padded cockpit rim */
  const rim = Array.from({ length: 40 }, (_, i) => {
    const a = (i / 40) * Math.PI * 2;
    const z = COCKPIT.z + COCKPIT.half * Math.cos(a) * 0.995, x = Math.sign(Math.sin(a)) * mouth(z) * 1.01;
    return new THREE.Vector3(x, topY(z, x) + 0.004, z);
  });
  b.dark.push(tint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim, true), Math.round(60 * q), 0.026, 8, true), 0.35));
  b.dark.push(tint(new THREE.SphereGeometry(1, 16, 10).scale(0.19, 0.1, 0.13).translate(0, 0.7, -0.3), 0.35));
  // A separate inner lining keeps the exterior paint out of the driver tub.
  for (const s of [1, -1]) {
    const pads = steps(.729, -.385, 40).map(z => {
      const x = s * mouth(z), y = topY(z, x);
      return [[x * .98, y], [x * .89, y - .03], [x * .73, .37], [x, .36], [x, y - .02]]
        .map(([u, v]) => [u, v, z] as P);
    });
    b.carbon.push(loft(pads, flat(SWATCH.black), { start: true, end: true }));
  }
  b.dark.push(box(.367, .244, .06, 0, .508, .56, SWATCH.black));

  /* airbox and engine cover */
  b.paint.push(loft(steps(-0.4, -2.54, Math.round(26 * q) + 6).map(z => coverRing(z, Math.round(44 * q) & ~1)), RECT.cover, { end: true }));
  const shrink = (r: P[], k: number, dz: number): P[] => {
    const c = r.reduce((s, p) => [s[0] + p[0] / r.length, s[1] + p[1] / r.length], [0, 0]);
    return r.map(p => [c[0] + (p[0] - c[0]) * k, c[1] + (p[1] - c[1]) * k, p[2] + dz]);
  };
  const lip = coverRing(-0.4, Math.round(44 * q) & ~1);
  b.dark.push(loft([lip, shrink(lip, 0.84, 0.012), shrink(lip, 0.76, -0.12)], flat(0.35), { end: true }));
  b.paint.push(plate([[-0.98, 0.93], [-1.3, 0.885], [-2.05, 0.6], [-2.34, 0.5], [-2.36, 0.72], [-2.1, 0.87], [-1.4, 0.955]], 0, 0.014, SWATCH.second));
  b.paint.push(plate([[-1.09,.91],[-1.4,.935],[-2.1,.85],[-2.35,.699],[-2.36,.72],[-2.1,.87],[-1.4,.955],[-1.05,.933]], 0, .018, SWATCH.accent));
  for (const side of [1, -1]) {
    b.carbon.push(plate([[-.4,.98],[-.26,.87],[-.32,.71],[-.78,.69]], side * .094,.07, SWATCH.black));
    b.paint.push(plate([[-.417,.949],[-.306,.865],[-.41,.78],[-.53,.8]], side * .132,.012,SWATCH.accent));
  }

  /* sidepods with real openings */
  const pm = Math.round(60 * q) & ~1;
  for (const s of [1, -1]) {
    b.paint.push(loft(steps(0.56, -2.1, Math.round(28 * q) + 6).map(z => podRing(z, s, pm)), RECT.pod, { end: true }));
    const l = podRing(0.56, s, pm);
    b.dark.push(loft([l, shrink(l, 0.86, 0.014), shrink(l, 0.72, -0.2)], flat(0.35), { end: true }));
    if (fine) {
      for (let i = 0; i < 6; i++) b.dark.push(box(0.15, 0.006, 0.02, s * (0.52 - i * 0.012), podTop(-0.62 - i * 0.075, 0.52) + 0.003, -0.62 - i * 0.075, 0.35, 0.16));
    }
  }

  /* floor, edge wing and diffuser */
  const half: [number, number][] = [[0.3, 1.24], [0.54, 1.04], [0.73, 0.74], [0.795, 0.32], [0.795, -1.26], [0.7, -1.42], [0.5, -1.5]];
  const outline = [...half, ...half.map(([x, z]) => [-x, z] as [number, number]).reverse()];
  const floor = new THREE.ExtrudeGeometry(new THREE.Shape(outline.map(([x, z]) => new THREE.Vector2(x, z))), { depth: 0.02, bevelEnabled: true, bevelThickness: 0.006, bevelSize: 0.008, bevelSegments: 1 });
  floor.rotateX(Math.PI / 2);
  floor.translate(0, 0.075, 0);
  b.carbon.push(tint(floor, 0.35));
  for (const s of [1, -1]) {
    b.carbon.push(plate([[0.55, 0.075], [0.5, 0.145], [-0.1, 0.12], [-1.2, 0.12], [-1.28, 0.075]], s * 0.79, 0.01, 0.35));
    b.paint.push(plate([[.54,.077],[.5,.1],[-1.24,.095],[-1.27,.077]], s * .798, .008, SWATCH.accent));
    if (fine) for (let i = 0; i < 3; i++) b.carbon.push(plate([[1.14 - i * 0.1, 0.07], [1.08 - i * 0.1, 0.23], [0.86 - i * 0.12, 0.25], [0.72 - i * 0.1, 0.07]], s * (0.4 + i * 0.1), 0.008, 0.35));
  }
  const dif: P[][] = steps(-1.5, -2.32, 9).map(z => {
    const f = (-1.5 - z) / 0.82, y = 0.055 + 0.27 * Math.pow(f, 1.5);
    return [[-0.5, y, z], [0.5, y, z], [0.5, y + 0.02, z], [-0.5, y + 0.02, z]];
  });
  b.carbon.push(loft(dif, flat(0.35), { start: true, end: true }));
  for (const x of [0.5, 0.3, 0.11, -0.11, -0.3, -0.5]) {
    b.carbon.push(plate([[-1.5, 0.05], [-1.95, 0.05], [-2.36, 0.12], [-2.36, 0.35], [-1.9, 0.17]], x, 0.01, 0.35));
  }

  /* front wing */
  const fm = Math.round(18 * q) + 4;
  b.carbon.push(wing(FRONT[0], -0.965, 0.965, Math.round(26 * q) + 5, fm, 0.35));
  for (const s of [1, -1]) {
    b.carbon.push(wing(FRONT[1], s * 0.1, s * 0.965, Math.round(14 * q) + 4, fm, 0.35));
    b.paint.push(plate([[2.6, 0.243], [2.38, 0.302], [2.16, 0.332], [2.06, 0.316], [2.07, 0.296], [2.16, 0.311], [2.38, 0.281], [2.56, 0.221]], s * 0.974, 0.014, SWATCH.accent));
    b.paint.push(wing(FRONT[2], s * 0.1, s * 0.965, Math.round(14 * q) + 4, fm, SWATCH.second));
    b.paint.push(plate([[2.78, 0.05], [2.79, 0.085], [2.7, 0.15], [2.56, 0.225], [2.38, 0.285], [2.16, 0.315], [2.07, 0.3], [2.09, 0.2], [2.17, 0.12], [2.18, 0.05]], s * 0.972, 0.01, SWATCH.base));
    b.carbon.push(strut([s * 0.98, 0.055, 2.78], [s * 1.0, 0.05, 2.14], 0.012, 1.8, 0.35, 6));
    b.paint.push(plate([[2.76,.066],[2.55,.091],[2.14,.255],[2.09,.295],[2.56,.132]], s * .982, .009, SWATCH.accent));
    b.paint.push(strut([s * .07,.075,2.95], [s * .56,.066,2.866], .006, 1.5, SWATCH.accent));
    b.paint.push(strut([s * .56,.066,2.866], [s * .965,.065,2.74], .006, 1.5, SWATCH.accent));
    if (fine) for (const x of [0.3, 0.55, 0.78]) b.carbon.push(plate([[2.66 - sweep(x), 0.1], [2.3 - sweep(x), 0.22], [2.28 - sweep(x), 0.33], [2.36 - sweep(x), 0.33], [2.7 - sweep(x), 0.14]], s * x, 0.006, 0.35));
  }

  /* rear wing */
  b.paint.push(wing(REAR_MAIN, -0.49, 0.49, Math.round(12 * q) + 4, fm, SWATCH.base));
  for (const w of BEAM) b.carbon.push(wing(w, -0.47, 0.47, 6, fm, 0.35));
  for (const s of [1, -1]) {
    b.paint.push(plate([[-2.14, 0.7], [-2.17, 0.9], [-2.24, 0.945], [-2.7, 0.965], [-2.76, 0.9], [-2.755, 0.62], [-2.68, 0.44], [-2.46, 0.35], [-2.28, 0.42]], s * 0.5, 0.014, SWATCH.base));
    b.paint.push(plate([[-2.175,.896],[-2.24,.948],[-2.7,.968],[-2.76,.9],[-2.7,.91],[-2.24,.888]], s * .506, .012, SWATCH.accent));
    b.carbon.push(plate([[-2.19,.62],[-2.69,.45],[-2.46,.35],[-2.28,.42]], s * .507, .013, SWATCH.black));
    if (fine) for (const z of [-2.3, -2.39, -2.48, -2.57]) {
      b.dark.push(plate([[z,.837],[z-.035,.842],[z-.06,.793],[z-.033,.794]],s*.513,.006,SWATCH.black));
    }
  }
  b.carbon.push(plate([[-2.18, 0.5], [-2.3, 0.77], [-2.36, 0.83], [-2.45, 0.84], [-2.42, 0.5], [-2.36, 0.4]], 0.045, 0.012, 0.35));
  b.carbon.push(plate([[-2.18, 0.5], [-2.3, 0.77], [-2.36, 0.83], [-2.45, 0.84], [-2.42, 0.5], [-2.36, 0.4]], -0.045, 0.012, 0.35));
  b.carbon.push(box(0.12, 0.13, 0.3, 0, 0.335, -2.5, 0.35));
  b.carbon.push(box(.058, .045, .25, 0, .956, -2.34, SWATCH.black, .21));
  b.metal.push(strut([0,.975,-2.43],[0,1.003,-2.58],.009,1,SWATCH.black));
  b.carbon.push(box(.12,.075,.4,0,.185,-2.38,SWATCH.black,-.13));
  b.metal.push(tint(new THREE.CylinderGeometry(0.045, 0.052, 0.2, 16, 1, true).rotateX(Math.PI / 2).translate(0, 0.435, -2.58), 0.35));

  /* halo */
  const loop = [[0.315, 0.67, -0.5], [0.345, 0.775, -0.26], [0.335, 0.835, 0.04], [0.28, 0.868, 0.34], [0.16, 0.885, 0.57], [0, 0.89, 0.65]].map(p => new THREE.Vector3(...(p as P)));
  const full = [...loop, ...loop.slice(0, -1).reverse().map(p => new THREE.Vector3(-p.x, p.y, p.z))];
  b.carbon.push(tint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(full), Math.round(64 * q), 0.034, Math.round(10 * q) + 4), 0.35));
  if (fine) {
    const vane = full.map(p => new THREE.Vector3(p.x * 1.07, p.y + .031, p.z * 1.025));
    b.carbon.push(tint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(vane), 64, .009, 6), .35));
    for (const s of [-1, 1]) {
      b.carbon.push(plate([[-.45,.66],[-.34,.792],[-.2,.806],[-.21,.75],[-.29,.664]], .329 * s, .04, .35));
      b.metal.push(tint(new THREE.CylinderGeometry(.014,.014,.04,10).rotateZ(Math.PI / 2).translate(.34*s,.737,-.34), .35));
    }
  }
  const post = new THREE.CatmullRomCurve3([new THREE.Vector3(0, 0.885, 0.65), new THREE.Vector3(0, 0.78, 0.81), new THREE.Vector3(0, 0.62, 0.98)]);
  b.carbon.push(tint(new THREE.TubeGeometry(post, 10, 0.026, 8).scale(0.7, 1, 1), 0.35));

  /* mirrors, camera pod, aerials */
  for (const s of [1, -1]) {
    b.paint.push(tint(new THREE.CapsuleGeometry(.045,.114,4,16).rotateZ(Math.PI/2).scale(1.13,.82,1.23).translate(s * .545,.749,.5), SWATCH.accent));
    b.carbon.push(box(.218,.018,.074,s * .545,.728,.495,.35));
    b.metal.push(box(0.19, 0.056, 0.004, s * 0.545, 0.745, 0.452, 0.35));
    b.carbon.push(strut([s * 0.36, 0.64, 0.5], [s * 0.5, 0.735, 0.51], 0.008, 2.4, 0.35, 6));
    b.carbon.push(strut([s * 0.62, 0.62, 0.42], [s * 0.6, 0.72, 0.5], 0.006, 2, 0.35, 6));
  }
  b.paint.push(box(0.2, 0.034, 0.11, 0, 1.03, -0.47, SWATCH.accent));
  b.carbon.push(box(0.03, 0.06, 0.08, 0, 1.0, -0.47, 0.35));
  b.dark.push(box(0.03, 0.026, 0.01, 0.075, 1.03, -0.412, 0.35), box(0.03, 0.026, 0.01, -0.075, 1.03, -0.412, 0.35));
  if (fine) b.carbon.push(strut([0, 0.52, 1.85], [0, 0.61, 1.83], 0.005, 1, 0.35, 6), strut([0.05, 0.6, 1.4], [0.05, 0.7, 1.38], 0.004, 1, 0.35, 6));

  /* suspension */
  const F: [P, P, number][] = [
    [[0.18, 0.49, 2.06], [0.7, 0.5, 1.87], 0.0115], [[0.22, 0.52, 1.48], [0.7, 0.5, 1.83], 0.0115],
    [[0.15, 0.24, 2.05], [0.71, 0.22, 1.87], 0.0115], [[0.21, 0.22, 1.46], [0.71, 0.22, 1.83], 0.0115],
    [[0.19, 0.53, 1.8], [0.68, 0.27, 1.85], 0.012], [[0.17, 0.37, 2.12], [0.7, 0.36, 1.98], 0.009],
  ];
  const R: [P, P, number][] = [
    [[0.17, 0.46, -1.42], [0.62, 0.49, -1.73], 0.0115], [[0.11, 0.45, -2.04], [0.62, 0.49, -1.77], 0.0115],
    [[0.17, 0.21, -1.38], [0.62, 0.21, -1.73], 0.0115], [[0.1, 0.22, -2.08], [0.62, 0.21, -1.77], 0.0115],
    [[0.14, 0.5, -1.6], [0.62, 0.26, -1.75], 0.012], [[0.09, 0.35, -1.75], [0.64, 0.36, -1.75], 0.024],
  ];
  for (const s of [1, -1]) {
    for (const [a, c, r] of [...F, ...R]) b.carbon.push(strut([a[0] * s, a[1], a[2]], [c[0] * s, c[1], c[2]], r, r > 0.02 ? 1 : 2.6, 0.35, fine ? 10 : 6));
    if (fine) {
      // Curved carbon deflector on the inner shoulder of each front tyre.
      const arc = steps(.45, 1.99, 17).map(a => [
        [.622, .39], [.727, .39], [.735, .398], [.63, .4],
      ].map(([x,r]) => [s * x, AXLE.radius + Math.sin(a) * r, AXLE.front + Math.cos(a) * r] as P));
      b.carbon.push(loft(arc, flat(.35), { start: true, end: true }));
      b.carbon.push(plate([[2.2,.385],[2.215,.536],[2.08,.673],[1.946,.735],[1.98,.572],[2.007,.4]],s*.63,.014,.35));
      b.paint.push(plate([[2.18,.52],[2.09,.66],[1.936,.733],[2.013,.674]],s*.619,.01,SWATCH.accent));
    }
    for (const [z, x] of [[AXLE.front, 0.69], [AXLE.rear, 0.6]]) {
      b.carbon.push(tint(new THREE.CylinderGeometry(0.205, 0.205, 0.1, Math.round(28 * q) + 6).rotateZ(Math.PI / 2).translate(s * x, AXLE.radius, z), 0.35));
      b.carbon.push(plate([[z + 0.1, 0.28], [z + 0.26, 0.34], [z + 0.24, 0.5], [z + 0.08, 0.5]], s * (x - 0.05), 0.02, 0.35));
    }
  }

  /* driver */
  b.dark.push(tint(new THREE.SphereGeometry(1, 14, 10).scale(0.21, 0.1, 0.16).translate(0, 0.56, -0.05), 0.35));
  const shell = (rows: [number, number][], start = 0, span = Math.PI * 2) =>
    new THREE.LatheGeometry(rows.map(([r,y]) => new THREE.Vector2(r,y)), 40, start, span).scale(1,1,1.16);
  const helmet = tint(shell([[.102,-.104],[.135,-.06],[.14,.01],[.137,.058],[.124,.094],[.103,.12],[.076,.139],[.038,.151],[0,.155]]), SWATCH.accent);
  const helmetBand = mergeGeometries([
    tint(shell([[.137,-.066],[.14,-.043],[.142,-.028]]),SWATCH.black),
    tint(shell([[.142,-.022],[.142,-.014]]),SWATCH.white),
    tint(shell([[.139,.058],[.126,.095],[.116,.11]]),SWATCH.second),
    tint(shell([[.113,.112],[.105,.121]]),SWATCH.white),
  ])!;
  const visor = shell([[.142,-.011],[.145,.021],[.143,.061],[.136,.076]], -1.28, 2.56);

  const parts: BodyShape['parts'] = {};
  (Object.keys(b) as Bucket[]).forEach(k => {
    if (b[k].length) parts[k] = mergeGeometries(b[k])!;
    b[k].forEach(g => g.dispose());
  });

  const carbon = parts.carbon!;
  const xyz = carbon.attributes.position;
  for (let i = 0; i < xyz.count; i++) {
    carbon.attributes.uv.setXY(i, (xyz.getX(i) + xyz.getY(i) * .52) * 4, (xyz.getZ(i) - xyz.getY(i) * .86) * 4);
  }
  return {
    parts,
    flap: wing(REAR_FLAP, -0.486, 0.486, 8, fm, SWATCH.black),
    helmet, helmetBand, visor,
  };
}

/* --------------------------------------------------------------------- wheels */

export interface WheelShape {
  tyre: THREE.BufferGeometry;
  rim: THREE.BufferGeometry;
  /** Full disc cover on the outer face. */
  cover: THREE.BufferGeometry;
  ring: THREE.BufferGeometry;
  nut: THREE.BufferGeometry;
  wall: THREE.BufferGeometry;
  disc: THREE.BufferGeometry;
}

/** Outer face points to +x. */
export function buildWheel(width: number, q: number): WheelShape {
  const W = width / 2, seg = Math.round(56 * q) + 8;
  const spin = (pts: [number, number][]) => new THREE.LatheGeometry(pts.map(([r, x]) => new THREE.Vector2(r, x)), seg).rotateZ(-Math.PI / 2);
  const p: [number, number][] = [
    [0.231, W * 0.8], [0.238, W * 0.93], [0.262, W * 0.99], [0.29, W], [0.32, W * 0.985], [0.342, W * 0.94], [0.355, W * 0.84], [0.3605, W * 0.68], [0.362, W * 0.35],
  ];
  const tyre = spin([...p, [0.362, 0], ...p.map(([r, x]) => [r, -x] as [number, number]).reverse()].reverse() as [number, number][]);
  tyre.computeVertexNormals();
  const rim = spin([
    [0.03, W * 0.72], [0.09, W * 0.74], [0.16, W * 0.82], [0.215, W * 0.9], [0.23, W * 0.93], [0.236, W * 0.86], [0.232, W * 0.6],
    [0.23, -W * 0.6], [0.236, -W * 0.86], [0.228, -W * 0.93], [0.2, -W * 0.7], [0.05, -W * 0.66],
  ].reverse() as [number, number][]);
  rim.computeVertexNormals();
  const cover = spin([[.237,W*.92],[.232,W+.002],[.22,W+.004],[.213,W+.002],[.205,W+.008],
    [.167,W+.011],[.104,W+.013],[.086,W+.01],[.069,W+.002],[.058,W-.015],[.045,W-.017],[.032,W-.013]]);
  cover.computeVertexNormals();
  const cv = cover.attributes.position;
  for (let i = 0; i < cv.count; i++) {
    cover.attributes.uv.setXY(i, .5 - cv.getZ(i) / .48, .5 + cv.getY(i) / .48);
  }
  const ring = new THREE.TorusGeometry(.215, .003, 6, Math.round(48 * q) + 8).rotateY(Math.PI / 2).translate(W + .004, 0, 0);
  const nut = mergeGeometries([
    new THREE.CylinderGeometry(.034, .037, .033, 12, 1, true).rotateZ(-Math.PI / 2).translate(W - .008, 0, 0),
    new THREE.RingGeometry(.023,.034,12).rotateY(Math.PI/2).translate(W+.009,0,0),
  ])!;
  const wall = new THREE.RingGeometry(0.255, 0.345, Math.round(56 * q) + 8);
  {
    const pos = wall.attributes.position, uv = wall.attributes.uv;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, 0.5 + pos.getX(i) / 0.724, 0.5 + pos.getY(i) / 0.724);
  }
  wall.rotateY(Math.PI / 2).translate(W + 0.0025, 0, 0);
  const disc = new THREE.TorusGeometry(0.185, 0.02, 6, 36).rotateY(Math.PI / 2).scale(0.5, 1, 1).translate(-W * 0.98, 0, 0);
  return { tyre, rim, cover, ring, nut, wall, disc };
}

/* --------------------------------------------------------------------- decals */

/** Height of the bodywork at z, x, ignoring the cockpit opening. */
function topY(z: number, x: number) {
  const [, yb, yt, hw, nt, , wide] = rowAt(CHASSIS, z);
  const yc = yb + (yt - yb) * wide;
  const k = clamp(Math.abs(x) / hw, 0, 1);
  return yc + (yt - yc) * Math.pow(1 - Math.pow(k, nt), 1 / nt);
}
function podTop(z: number, x: number) {
  return Math.max(...podRing(z, 1, 48).filter(p => Math.abs(p[0] - x) < 0.05).map(p => p[1]));
}
/** Outermost x of a ring at height y. */
function sideX(ring: P[], y: number) {
  let best = 0;
  for (let j = 0; j < ring.length; j++) {
    const a = ring[j], b = ring[(j + 1) % ring.length];
    if ((a[1] - y) * (b[1] - y) <= 0 && a[1] !== b[1]) {
      const t = (y - a[1]) / (b[1] - a[1]);
      best = Math.max(best, a[0] + (b[0] - a[0]) * t);
    }
  }
  return best;
}

export interface DecalPatch { slot: number; from: number; count: number }
export interface Decals {
  geometry: THREE.BufferGeometry;
  patches: DecalPatch[];
  /** Same idea for the race number. */
  numbers: THREE.BufferGeometry;
  /** Formatted driver nameplate patches on the cockpit sides and nose. */
  namePlates: THREE.BufferGeometry;
}

/** Sponsor patches that follow the curve of the bodywork. */
export function buildDecals(): Decals {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
  const patches: DecalPatch[] = [];
  const nPos: number[] = [], nNor: number[] = [], nUv: number[] = [], nIdx: number[] = [];
  const pPos: number[] = [], pNor: number[] = [], pUv: number[] = [], pIdx: number[] = [];

  const grid = (fn: (u: number, v: number) => P, nx: number, ny: number, lift: number, out: { pos: number[]; nor: number[]; uv: number[]; idx: number[] }) => {
    const base = out.pos.length / 3;
    const A = new THREE.Vector3(), B = new THREE.Vector3(), N = new THREE.Vector3(), Q = new THREE.Vector3();
    for (let j = 0; j <= ny; j++) {
      for (let i = 0; i <= nx; i++) {
        const u = i / nx, v = j / ny, e = 0.01;
        A.set(...fn(u + e, v)).sub(B.set(...fn(u - e, v)));
        B.set(...fn(u, v + e)).sub(Q.set(...fn(u, v - e)));
        N.crossVectors(A, B).normalize();
        Q.set(...fn(u, v)).addScaledVector(N, lift);
        out.pos.push(Q.x, Q.y, Q.z);
        out.nor.push(N.x, N.y, N.z);
        out.uv.push(u, v);
      }
    }
    const w = nx + 1;
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = base + j * w + i;
      out.idx.push(a, a + 1, a + w, a + 1, a + w + 1, a + w);
    }
    return (nx + 1) * (ny + 1);
  };
  const logo = (slot: number, fn: (u: number, v: number) => P, nx = 14, ny = 5) => {
    const from = pos.length / 3;
    patches.push({ slot, from, count: grid(fn, nx, ny, 0.004, { pos, nor, uv, idx }) });
  };
  const number = (fn: (u: number, v: number) => P, nx = 4, ny = 4) => grid(fn, nx, ny, 0.004, { pos: nPos, nor: nNor, uv: nUv, idx: nIdx });
  const plateDecal = (fn: (u: number, v: number) => P, nx = 10, ny = 4) => grid(fn, nx, ny, 0.0045, { pos: pPos, nor: pNor, uv: pUv, idx: pIdx });

  for (const s of [1, -1]) {
    // Text always reads left to right for someone standing beside the car.
    const along = (zc: number, w: number, u: number) => zc - s * (u - 0.5) * w;
    const side = (ring: (z: number) => P[], zc: number, yc: number, w: number, h: number, tilt = 0) => (u: number, v: number): P => {
      const z = along(zc, w, u), y = yc + (v - 0.5) * h + (z - zc) * tilt;
      return [s * sideX(ring(z), y), y, z];
    };
    logo(0, side(z => podRing(z, 1, 64), -0.3, 0.425, 1.2, 0.3, 0.02));
    logo(1, side(z => coverRing(z, 64), -1.2, 0.62, 0.84, 0.21, 0.12));
    logo(2, side(z => chassisRing(z, 64, false), 1.025, 0.43, 0.58, 0.12, -0.05));
    plateDecal(side(z => chassisRing(z, 64, false), 0.81, 0.578, 0.46, 0.092, -0.04));
    // Front wing, read from in front of the car.
    logo(3, (u, v) => {
      const x = s * 0.56 + (u - 0.5) * 0.62;
      return wingPoint(FRONT[2](x), x, 0.12 + v * 0.8, 1);
    }, 8, 3);
    logo(1, (u, v) => [s * 0.5095, 0.66 + (v - 0.5) * 0.105 + 0.03, along(-2.47, 0.42, u)], 1, 1);
    logo(2, (u, v) => [s * .989, .224 + (v - .5) * .074 - (along(2.32,.274,u) - 2.32) * .32, along(2.32,.274,u)], 1, 1);
    number((u, v) => [s * 0.009, 0.8 + (v - 0.5) * 0.17, along(-1.93, 0.17, u)], 1, 1);
  }
  number((u, v) => {
    // Read from in front, on top of the nose.
    const x = (u - 0.5) * 0.19, z = 2.12 - (v - 0.5) * 0.24;
    return [x, topY(z, x), z];
  });
  plateDecal((u, v) => {
    const x = (u - 0.5) * 0.3, z = 1.62 - (v - 0.5) * 0.075;
    return [x, topY(z, x), z];
  }, 8, 3);

  return {
    geometry: geometry(pos, nor, uv, idx),
    patches,
    numbers: geometry(nPos, nNor, nUv, nIdx),
    namePlates: geometry(pPos, pNor, pUv, pIdx),
  };
}

/** The rear flap's sponsor, in the flap's own frame, read from behind. */
export function flapDecal() {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [];
  const s = REAR_FLAP(0);
  const n = new THREE.Vector3(0, -Math.cos(s.a), -Math.sin(s.a));
  for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
    const p = wingPoint(s, (0.5 - u) * 0.87, 0.05 + v * 0.91, -1);
    pos.push(p[0], p[1] + n.y * 0.012, p[2] + n.z * 0.012);
    nor.push(n.x, n.y, n.z);
    uv.push(u, v);
  }
  return geometry(pos, nor, uv, [0, 1, 2, 0, 2, 3]);
}
