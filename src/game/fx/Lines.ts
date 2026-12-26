import * as THREE from 'three';

const VERT = /* glsl */ `
attribute vec2 aCorner;
attribute vec3 aP, aQ;
attribute vec4 aCol;
uniform vec2 uRes;
varying vec3 vCol;
varying float vX;
void main() {
  vec4 p = projectionMatrix * viewMatrix * vec4(aP, 1.);
  vec4 q = projectionMatrix * viewMatrix * vec4(aQ, 1.);
  const float N = .12;
  if (p.w < N && q.w < N) { gl_Position = vec4(2., 2., 2., 1.); return; }
  if (p.w < N) p = mix(p, q, (N - p.w) / (q.w - p.w));
  if (q.w < N) q = mix(q, p, (N - q.w) / (p.w - q.w));
  vec2 dir = normalize((q.xy / q.w - p.xy / p.w) * uRes + 1e-5);
  vec4 c = mix(p, q, aCorner.y);
  float want = aCol.w * projectionMatrix[1][1] * uRes.y / c.w;
  float px = max(want, 1.5);
  c.xy += (vec2(-dir.y, dir.x) * aCorner.x + dir * (aCorner.y - .5) * .5) * px / uRes * c.w;
  gl_Position = c;
  vX = aCorner.x;
  vCol = aCol.rgb * min(1., want / px + .12);
}`;
const FRAG = /* glsl */ `
varying vec3 vCol;
varying float vX;
void main() {
  float x = abs(vX);
  gl_FragColor = vec4(vCol * (exp(-x * x * 9.) + .16 * (1. - x)), 1.);
}`;

/** Glowing line segments of any width: sparks and light trails in one draw call. */
export class Lines {
  readonly mesh: THREE.Mesh;
  readonly res = { value: new THREE.Vector2(1, 1) };
  private geo = new THREE.InstancedBufferGeometry();
  private p: THREE.InstancedBufferAttribute;
  private q: THREE.InstancedBufferAttribute;
  private c: THREE.InstancedBufferAttribute;
  private n = 0;
  private max: number;

  constructor(max: number) {
    this.max = max;
    const dyn = (k: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(max * k), k);
      a.setUsage(THREE.DynamicDrawUsage);
      return a;
    };
    this.p = dyn(3);
    this.q = dyn(3);
    this.c = dyn(4);
    this.geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
    this.geo.setAttribute('aCorner', new THREE.Float32BufferAttribute([-1, 0, 1, 0, 1, 1, -1, 1], 2));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    this.geo.setAttribute('aP', this.p);
    this.geo.setAttribute('aQ', this.q);
    this.geo.setAttribute('aCol', this.c);
    this.geo.instanceCount = 0;
    this.mesh = new THREE.Mesh(this.geo, new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, uniforms: { uRes: this.res },
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }

  begin() { this.n = 0; }

  seg(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, g: number, b: number, w: number) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.p.setXYZ(i, ax, ay, az);
    this.q.setXYZ(i, bx, by, bz);
    this.c.setXYZW(i, r, g, b, w);
  }

  end() {
    this.geo.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    for (const a of [this.p, this.q, this.c]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * a.itemSize);
      a.needsUpdate = true;
    }
  }

  /** Crackling arc between two points. A new shape every call. */
  arc(ax: number, ay: number, az: number, bx: number, by: number, bz: number, steps: number, rough: number, r: number, g: number, b: number, w: number) {
    let px = ax, py = ay, pz = az;
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, k = i === steps ? 0 : rough * Math.sin(Math.PI * Math.min(1, t * 1.02)) + rough * 0.25;
      const x = ax + (bx - ax) * t + (Math.random() - 0.5) * k;
      const y = ay + (by - ay) * t + (Math.random() - 0.5) * k;
      const z = az + (bz - az) * t + (Math.random() - 0.5) * k;
      this.seg(px, py, pz, x, y, z, r, g, b, w);
      px = x; py = y; pz = z;
    }
  }
}
