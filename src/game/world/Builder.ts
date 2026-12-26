import * as THREE from 'three';
import { mod } from '../math';
import type { Track } from '../sim/Track';

/** One point of a cross-section: sideways offset, height, normal, a free value and a part id. */
export interface Pt { d: number; h: number; nd: number; nh: number; v: number; part: number }

export const PART = {
  board: 0, tube: 1, deck: 2, chevron: 3, tunnel: 4, shell: 5, crowd: 6, roof: 7,
  metal: 8, lamp: 9, trim: 10, sign: 11, startLight: 12,
} as const;

/** Collects everything beside the road into one mesh, so the whole circuit is a single draw call. */
export class Builder {
  private pos: number[] = [];
  private nor: number[] = [];
  private a: number[] = [];
  private b: number[] = [];
  private idx: number[] = [];

  private vert(p: THREE.Vector3, n: THREE.Vector3, a: [number, number, number, number], b: [number, number, number, number]) {
    this.pos.push(p.x, p.y, p.z);
    this.nor.push(n.x, n.y, n.z);
    this.a.push(...a);
    this.b.push(...b);
    return this.pos.length / 3 - 1;
  }

  /** Pull a cross-section along the road from sample `start` for `rings` steps. */
  sweep(track: Track, start: number, rings: number, step: number, profile: Pt[] | ((i: number) => Pt[])) {
    const m = (typeof profile === 'function' ? profile(mod(start, track.n)) : profile).length;
    const base = this.pos.length / 3;
    const T = new THREE.Vector3(), L = new THREE.Vector3(), U = new THREE.Vector3();
    const p = new THREE.Vector3(), n = new THREE.Vector3();
    let last: Pt[] = [];
    for (let r = 0; r <= rings; r++) {
      const j = start + r * step, i = mod(j, track.n);
      const prof = typeof profile === 'function' ? profile(i) : profile;
      last = prof;
      T.set(track.tx[i], track.slope[i], track.tz[i]).normalize();
      L.set(track.tz[i], -Math.tan(track.bank[i]), -track.tx[i]);
      U.crossVectors(T, L).normalize();
      for (const q of prof) {
        p.set(track.x[i], track.y[i], track.z[i]).addScaledVector(L, q.d).addScaledVector(U, q.h);
        n.set(0, 0, 0).addScaledVector(L, q.nd).addScaledVector(U, q.nh).normalize();
        const tunnel = track.inTunnel(i * track.ds) ? 1 : 0;
        this.vert(p, n, [j * track.ds, q.d, q.v, q.part], [track.k[i], tunnel, q.h, 0]);
      }
    }
    for (let r = 0; r < rings; r++) {
      for (let k = 0; k < m - 1; k++) {
        if (last[k].part !== last[k + 1].part) continue;
        const q = base + r * m + k;
        this.idx.push(q, q + m, q + 1, q + 1, q + m, q + m + 1);
      }
    }
  }

  quad(c: THREE.Vector3[], n: THREE.Vector3, uv: [number, number][], z: number, part: number, b: [number, number, number, number] = [0, 0, 0, 0]) {
    const i = c.map((p, k) => this.vert(p, n, [uv[k][0], uv[k][1], z, part], b));
    this.idx.push(i[0], i[1], i[2], i[0], i[2], i[3]);
  }

  /** Box from a to b in the frame m, `w` across and `t` thick. */
  bar(m: THREE.Matrix4, a: THREE.Vector3, b: THREE.Vector3, w: number, t: number, part: number, tint = 0, up?: THREE.Vector3) {
    const y = b.clone().sub(a);
    const len = y.length();
    y.normalize();
    const hint = up ?? (Math.abs(y.z) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1));
    const x = new THREE.Vector3().crossVectors(y, hint).normalize();
    const z = new THREE.Vector3().crossVectors(x, y);
    const at = (sx: number, sy: number, sz: number) =>
      a.clone().addScaledVector(y, sy * len).addScaledVector(x, (sx * w) / 2).addScaledVector(z, (sz * t) / 2).applyMatrix4(m);
    const dir = (v: THREE.Vector3, s: number) => v.clone().multiplyScalar(s).transformDirection(m);
    const uv: [number, number][] = [[0, 0], [1, 0], [1, 1], [0, 1]];
    const f = (p: THREE.Vector3[], n: THREE.Vector3) => this.quad(p, n, uv, tint, part, [0, 0, len, 0]);
    f([at(1, 0, 1), at(1, 0, -1), at(1, 1, -1), at(1, 1, 1)], dir(x, 1));
    f([at(-1, 0, -1), at(-1, 0, 1), at(-1, 1, 1), at(-1, 1, -1)], dir(x, -1));
    f([at(-1, 0, 1), at(1, 0, 1), at(1, 1, 1), at(-1, 1, 1)], dir(z, 1));
    f([at(1, 0, -1), at(-1, 0, -1), at(-1, 1, -1), at(1, 1, -1)], dir(z, -1));
    f([at(-1, 1, 1), at(1, 1, 1), at(1, 1, -1), at(-1, 1, -1)], dir(y, 1));
    f([at(-1, 0, -1), at(1, 0, -1), at(1, 0, 1), at(-1, 0, 1)], dir(y, -1));
  }

  /** Surface of revolution, used for the storm spire. Points are radius, height. */
  lathe(x: number, y: number, z: number, profile: [number, number, number, number][], segments: number) {
    const base = this.pos.length / 3, m = profile.length;
    const p = new THREE.Vector3(), n = new THREE.Vector3();
    for (let s = 0; s <= segments; s++) {
      const a = (s / segments) * Math.PI * 2;
      for (const [r, h, part, tint] of profile) {
        n.set(Math.sin(a), 0.1, Math.cos(a)).normalize();
        p.set(x + Math.sin(a) * r, y + h, z + Math.cos(a) * r);
        this.vert(p, n, [s / segments, h, tint, part], [0, 0, 1, 0]);
      }
    }
    for (let s = 0; s < segments; s++) {
      for (let k = 0; k < m - 1; k++) {
        if (profile[k][2] !== profile[k + 1][2]) continue;
        const q = base + s * m + k;
        this.idx.push(q, q + m, q + 1, q + 1, q + m, q + m + 1);
      }
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('aA', new THREE.Float32BufferAttribute(this.a, 4));
    g.setAttribute('aB', new THREE.Float32BufferAttribute(this.b, 4));
    g.setIndex(new THREE.Uint32BufferAttribute(this.idx, 1));
    g.computeBoundingSphere();
    return g;
  }
}
