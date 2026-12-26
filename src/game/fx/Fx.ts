import * as THREE from 'three';
import { clamp } from '../math';
import type { Shared } from '../render/shared';
import type { Contact } from '../sim/contact';
import { Lines } from './Lines';

const MIST_VERT = /* glsl */ `
attribute vec2 aCorner;
attribute vec4 aPos;
attribute vec4 aCol;
varying vec2 vC;
varying vec4 vCol;
varying float vSeed;
void main() {
  vec4 v = viewMatrix * vec4(aPos.xyz, 1.);
  v.xy += aCorner * aPos.w;
  vC = aCorner;
  vCol = aCol;
  vSeed = float(gl_InstanceID) * .37;
  vCol.a *= smoothstep(.6, 3., -v.z);
  gl_Position = projectionMatrix * v;
}`;
const MIST_FRAG = /* glsl */ `
uniform sampler2D uNoise;
varying vec2 vC;
varying vec4 vCol;
varying float vSeed;
void main() {
  float r = dot(vC, vC);
  float n = texture2D(uNoise, vC * .16 + vSeed).r;
  gl_FragColor = vec4(vCol.rgb * vCol.a * smoothstep(1., .1, r) * (.25 + 1.1 * n), 1.);
}`;

const TRAIL = 8;
const SPARK = new THREE.Color(1, .53, .2);

/** Sparks, spray and trails. */
export class Fx {
  readonly lines: Lines;
  readonly mist: THREE.Mesh;

  private nS: number;
  private sp: Float32Array;
  private sv: Float32Array;
  private sc: Float32Array;
  private sl: Float32Array;
  private sHead = 0;

  private nM: number;
  private mv: Float32Array;
  private ml: Float32Array;
  private mPos: THREE.InstancedBufferAttribute;
  private mCol: THREE.InstancedBufferAttribute;
  private mBase: Float32Array;
  private mHead = 0;

  private trails = new Map<string, { pts: Float32Array; head: number; count: number; acc: number }>();

  /* Soft collision dust (normal-blended points, separate from additive spark lines). */
  readonly dust: THREE.Points;
  private dN = 96;
  private dPos = new Float32Array(this.dN * 3);
  private dCol = new Float32Array(this.dN * 3);
  private dAlpha = new Float32Array(this.dN);
  private dSize = new Float32Array(this.dN);
  private dVel = new Float32Array(this.dN * 3);
  private dLife = new Float32Array(this.dN * 2);
  private dBase = new Float32Array(this.dN);
  private dFloor = new Float32Array(this.dN);
  private dHead = 0;

  constructor(shared: Shared, sparks: number, mist: number) {
    this.nS = sparks;
    this.lines = new Lines(sparks + 1500);
    this.sp = new Float32Array(sparks * 3);
    this.sv = new Float32Array(sparks * 3);
    this.sc = new Float32Array(sparks * 3);
    this.sl = new Float32Array(sparks * 3); // life, max, floor height

    this.nM = mist;
    this.mv = new Float32Array(mist * 4); // velocity, growth
    this.ml = new Float32Array(mist * 2);
    this.mBase = new Float32Array(mist);
    const geo = new THREE.InstancedBufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
    geo.setAttribute('aCorner', new THREE.Float32BufferAttribute([-1, -1, 1, -1, 1, 1, -1, 1], 2));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.mPos = new THREE.InstancedBufferAttribute(new Float32Array(mist * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    this.mCol = new THREE.InstancedBufferAttribute(new Float32Array(mist * 4), 4).setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
    geo.setAttribute('aPos', this.mPos);
    geo.setAttribute('aCol', this.mCol);
    geo.instanceCount = mist;
    this.mist = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      vertexShader: MIST_VERT, fragmentShader: MIST_FRAG, uniforms: { uNoise: shared.uNoise },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    }));
    this.mist.frustumCulled = false;
    this.mist.renderOrder = 4;

    const dg = new THREE.BufferGeometry();
    this.dPos.fill(-999);
    dg.setAttribute('position', new THREE.BufferAttribute(this.dPos, 3).setUsage(THREE.DynamicDrawUsage));
    dg.setAttribute('aCol', new THREE.BufferAttribute(this.dCol, 3).setUsage(THREE.DynamicDrawUsage));
    dg.setAttribute('aAlpha', new THREE.BufferAttribute(this.dAlpha, 1).setUsage(THREE.DynamicDrawUsage));
    dg.setAttribute('aSize', new THREE.BufferAttribute(this.dSize, 1).setUsage(THREE.DynamicDrawUsage));
    this.dust = new THREE.Points(dg, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uTime: shared.uTime, uRes: this.lines.res },
      vertexShader: `attribute vec3 aCol; attribute float aAlpha; attribute float aSize;
        uniform vec2 uRes;
        varying vec3 vCol; varying float vA, vChip;
        void main(){ vCol = aCol; vChip = aSize < 0. ? float(gl_VertexID + 1) : 0.;
          vec4 mv = modelViewMatrix * vec4(position, 1.);
          vA = aAlpha * smoothstep(1.1, 4., -mv.z);
          gl_PointSize = clamp(abs(aSize) * uRes.y * .5 * projectionMatrix[1][1] / max(1., -mv.z), 1., 72.);
          gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vCol; varying float vA, vChip;
        uniform float uTime;
        void main(){
          vec2 q = gl_PointCoord - .5;
          float a = (1. - smoothstep(.04, .5, length(q))) * vA;
          if (vChip > 0.) {
            float ang = vChip * 42. + uTime * 16.;
            q = mat2(cos(ang), sin(ang), -sin(ang), cos(ang)) * q;
            a = abs(q.x) < .39 && abs(q.y + q.x * .2) < .135 + .08 * q.x ? vA : 0.;
          }
          if (a < .003) discard;
          gl_FragColor = vec4(vCol, a); }`,
    }));
    this.dust.frustumCulled = false;
    this.dust.renderOrder = 5;
  }

  reset() {
    this.sl.fill(0);
    this.ml.fill(0);
    this.dLife.fill(0);
    this.dAlpha.fill(0);
    this.dust.visible = false;
    this.trails.clear();
  }

  spark(x: number, y: number, z: number, vx: number, vy: number, vz: number, c: THREE.Color, power: number, life: number, floor: number) {
    const i = (this.sHead = (this.sHead + 1) % this.nS);
    this.sp.set([x, y, z], i * 3);
    this.sv.set([vx, vy, vz], i * 3);
    this.sc.set([c.r * power, c.g * power, c.b * power], i * 3);
    this.sl.set([life, life, floor], i * 3);
  }

  /** Shower of sparks thrown out from a point, carried along by vx, vz. */
  burst(x: number, y: number, z: number, vx: number, vz: number, n: number, speed: number, colours: THREE.Color[], floor: number, life = 0.7) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, u = Math.random(), s = speed * (0.25 + Math.random() * 0.9);
      this.spark(
        x, y, z,
        vx * (0.45 + Math.random() * 0.5) + Math.cos(a) * s * Math.sqrt(1 - u * u),
        s * u * 0.8 + 1, vz * (0.45 + Math.random() * 0.5) + Math.sin(a) * s * Math.sqrt(1 - u * u),
        colours[i % colours.length], 3 + Math.random() * 5, life * (0.4 + Math.random() * 0.9), floor,
      );
    }
  }

  /** Debris carries momentum along the contact surface, never through a wall. */
  impact(e: Contact & { type: 'wall' | 'contact' | 'scrape' }) {
    const { x, y, z, nx, nz, vx, vz } = e;
    const wall = e.type !== 'contact', scrape = e.type === 'scrape';
    const k = clamp(e.impact / 17, 0, 1);
    const floor = y - (wall ? .21 : .29);
    const sparks = scrape ? Number(Math.hypot(vx, vz) > 25) : Math.round(k * (wall ? 9 : 4));
    for (let i = 0; i < sparks; i++) {
      const speed = Math.random() * .46 + .24;
      const normal = (wall ? -Math.random() : Math.random() - .5) * (1.2 + k * 3.5);
      this.spark(x, y, z, vx * speed + nx * normal, Math.random() * (1.1 + 1.6 * k), vz * speed + nz * normal,
        SPARK, .43 + k * .62, .08 + Math.random() * .19, floor);
    }
    if (scrape || k < .17) return;
    const chips = Math.round(k * (wall ? 4 : 8));
    for (let i = 0; i < chips + Math.ceil(k * 2); i++) {
      const chip = i < chips;
      const d = (this.dHead = (this.dHead + 1) % this.dN);
      const carry = chip ? .46 + Math.random() * .35 : .19;
      const normal = (wall ? -Math.random() : Math.random() - .5) * (1.1 + k * 5);
      this.dPos.set([x, y, z], d * 3);
      this.dVel.set([vx * carry + nx * normal, chip ? 1 + Math.random() * k * 3 : .65, vz * carry + nz * normal], d * 3);
      const shade = chip ? .012 + Math.random() * .082 : .19;
      this.dCol.set([shade, shade, shade * 1.05], d * 3);
      this.dBase[d] = chip ? .91 : .062;
      this.dAlpha[d] = 0;
      this.dSize[d] = chip ? -.028 - Math.random() * .07 : .4;
      this.dFloor[d] = floor;
      const life = chip ? .54 + Math.random() * .31 : .32;
      this.dLife.set([life, life], d * 2);
    }
  }

  firework(x: number, y: number, z: number, c: THREE.Color, n = 90) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, u = Math.random() * 2 - 1, s = 24 + Math.random() * 10, q = Math.sqrt(1 - u * u);
      this.spark(x, y, z, Math.cos(a) * q * s, u * s, Math.sin(a) * q * s, c, 7, 1.3 + Math.random() * 0.9, -999);
    }
  }

  puff(x: number, y: number, z: number, vx: number, vy: number, vz: number, size: number, grow: number, life: number, c: THREE.Color, alpha: number) {
    const i = (this.mHead = (this.mHead + 1) % this.nM);
    this.mPos.setXYZW(i, x, y, z, size);
    this.mv.set([vx, vy, vz, grow], i * 4);
    this.ml.set([life, life], i * 2);
    this.mCol.setXYZW(i, c.r, c.g, c.b, alpha);
    this.mBase[i] = alpha;
  }

  /** Light trail left by the car. */
  trail(id: string, x: number, y: number, z: number, dt: number) {
    let t = this.trails.get(id);
    if (!t) this.trails.set(id, (t = { pts: new Float32Array(TRAIL * 3), head: 0, count: 0, acc: 0 }));
    t.acc += dt;
    if (t.acc > 1 / 50 || !t.count) {
      t.acc = 0;
      t.head = (t.head + 1) % TRAIL;
      t.count = Math.min(TRAIL, t.count + 1);
    }
    t.pts.set([x, y, z], t.head * 3);
  }
  drawTrail(id: string, c: THREE.Color, power: number, width: number) {
    const t = this.trails.get(id);
    if (!t || power <= 0.01) return;
    for (let i = 0; i < t.count - 1; i++) {
      const a = ((t.head - i + TRAIL) % TRAIL) * 3, b = ((t.head - i - 1 + TRAIL) % TRAIL) * 3;
      const f = 1 - i / (TRAIL - 1), k = power * f * f;
      const dx = t.pts[a] - t.pts[b], dz = t.pts[a + 2] - t.pts[b + 2];
      if (dx * dx + dz * dz > 100) break;
      this.lines.seg(t.pts[a], t.pts[a + 1], t.pts[a + 2], t.pts[b], t.pts[b + 1], t.pts[b + 2], c.r * k, c.g * k, c.b * k, width * (0.35 + 0.65 * f));
    }
  }
  dropTrail(id: string) { this.trails.delete(id); }

  /** Call between lines.begin() and lines.end(). */
  update(dt: number) {
    const L = this.lines;
    for (let i = 0; i < this.nS; i++) {
      const q = i * 3;
      if (this.sl[q] <= 0) continue;
      this.sl[q] -= dt;
      const drag = Math.exp(-dt * 1.3);
      this.sv[q] *= drag;
      this.sv[q + 2] *= drag;
      this.sv[q + 1] -= 15 * dt;
      this.sp[q] += this.sv[q] * dt;
      this.sp[q + 1] += this.sv[q + 1] * dt;
      this.sp[q + 2] += this.sv[q + 2] * dt;
      if (this.sp[q + 1] < this.sl[q + 2]) {
        this.sp[q + 1] = this.sl[q + 2];
        this.sv[q + 1] = Math.abs(this.sv[q + 1]) * 0.42;
      }
      const f = clamp(this.sl[q] / this.sl[q + 1], 0, 1), k = f * f + f * 0.3, st = 0.007;
      L.seg(
        this.sp[q], this.sp[q + 1], this.sp[q + 2],
        this.sp[q] - this.sv[q] * st, this.sp[q + 1] - this.sv[q + 1] * st, this.sp[q + 2] - this.sv[q + 2] * st,
        this.sc[q] * k * 0.8, this.sc[q + 1] * k * 0.8, this.sc[q + 2] * k * 0.8, 0.014,
      );
    }

    for (let i = 0; i < this.nM; i++) {
      if (this.ml[i * 2] <= 0) {
        if (this.mCol.array[i * 4 + 3] !== 0) this.mCol.setW(i, 0);
        continue;
      }
      this.ml[i * 2] -= dt;
      const p = this.mPos.array, q = i * 4;
      const drag = Math.exp(-dt * 2.2);
      this.mv[q] *= drag;
      this.mv[q + 1] *= drag;
      this.mv[q + 2] *= drag;
      p[q] += this.mv[q] * dt;
      p[q + 1] += this.mv[q + 1] * dt;
      p[q + 2] += this.mv[q + 2] * dt;
      p[q + 3] += this.mv[q + 3] * dt;
      const f = clamp(this.ml[i * 2] / this.ml[i * 2 + 1], 0, 1);
      this.mCol.setW(i, this.mBase[i] * f * Math.min(1, (1 - f) * 7));
    }
    this.mPos.needsUpdate = true;
    this.mCol.needsUpdate = true;

    let active = false;
    for (let i = 0; i < this.dN; i++) {
      const q = i * 3, l = i * 2;
      if (this.dLife[l] <= 0) { this.dAlpha[i] = 0; continue; }
      this.dLife[l] -= dt;
      const f = clamp(this.dLife[l] / this.dLife[l + 1], 0, 1);
      active = true;
      const chip = this.dSize[i] < 0;
      const drag = Math.exp(-dt * (chip ? 1.4 : 3.2));
      this.dVel[q] *= drag; this.dVel[q + 2] *= drag;
      this.dVel[q + 1] -= dt * (chip ? 9.81 : .7);
      this.dPos[q] += this.dVel[q] * dt;
      this.dPos[q + 1] += this.dVel[q + 1] * dt;
      this.dPos[q + 2] += this.dVel[q + 2] * dt;
      if (chip && this.dPos[q + 1] < this.dFloor[i]) {
        this.dPos[q + 1] = this.dFloor[i];
        this.dVel[q + 1] *= -.29;
        this.dVel[q] *= .58;
        this.dVel[q + 2] *= .58;
      }
      if (!chip) this.dSize[i] += dt * 1.4;
      this.dAlpha[i] = this.dBase[i] * Math.min(1, (1 - f) * 14) * (f < 0.35 ? f / 0.35 : 1);
    }
    this.dust.visible = active;
    if (!active) return;
    (this.dust.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.dust.geometry.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    (this.dust.geometry.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
    (this.dust.geometry.getAttribute('aCol') as THREE.BufferAttribute).needsUpdate = true;
  }
}
