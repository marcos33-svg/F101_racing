import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

const VERT = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

const DOWN = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uFirst;
vec3 S(float x, float y) { return min(max(texture2D(tSrc, vUv + vec2(x, y) * uTexel).rgb, 0.), 40.); }
float K(vec3 c) { return 1. / (1. + dot(c, vec3(.25, .6, .15))); }
void main() {
  vec3 a = S(-2., 2.), b = S(0., 2.), c = S(2., 2.), d = S(-2., 0.), e = S(0., 0.), f = S(2., 0.);
  vec3 g = S(-2., -2.), h = S(0., -2.), i = S(2., -2.), j = S(-1., 1.), k = S(1., 1.), l = S(-1., -1.), m = S(1., -1.);
  vec3 o;
  if (uFirst > .5) {
    vec3 q0 = (a + b + d + e) * .25, q1 = (b + c + e + f) * .25, q2 = (d + e + g + h) * .25, q3 = (e + f + h + i) * .25, q4 = (j + k + l + m) * .25;
    float w0 = K(q0) * .125, w1 = K(q1) * .125, w2 = K(q2) * .125, w3 = K(q3) * .125, w4 = K(q4) * .5;
    o = (q0 * w0 + q1 * w1 + q2 * w2 + q3 * w3 + q4 * w4) / (w0 + w1 + w2 + w3 + w4);
    float lum = max(o.r, max(o.g, o.b));
    o *= smoothstep(.35, 1.5, lum);
  } else {
    o = e * .125 + (a + c + g + i) * .03125 + (b + d + f + h) * .0625 + (j + k + l + m) * .125;
  }
  gl_FragColor = vec4(o, 1.);
}`;

const UP = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uGain;
void main() {
  vec2 r = uTexel * 1.1;
  vec3 c = texture2D(tSrc, vUv).rgb * 4.;
  c += (texture2D(tSrc, vUv + vec2(r.x, 0.)).rgb + texture2D(tSrc, vUv - vec2(r.x, 0.)).rgb + texture2D(tSrc, vUv + vec2(0., r.y)).rgb + texture2D(tSrc, vUv - vec2(0., r.y)).rgb) * 2.;
  c += texture2D(tSrc, vUv + r).rgb + texture2D(tSrc, vUv - r).rgb + texture2D(tSrc, vUv + vec2(r.x, -r.y)).rgb + texture2D(tSrc, vUv + vec2(-r.x, r.y)).rgb;
  gl_FragColor = vec4(c / 16. * uGain, 1.);
}`;

const FINAL = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tScene, tBloom;
uniform vec2 uPx;
uniform float uTime, uAspect, uBloom, uSharp, uBlur, uSplit, uExposure, uFade, uCalm;

float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 T(vec2 uv) { return max(texture2D(tScene, uv).rgb, 0.); }
/* Squash highlights so sharpening does not ring around neon. */
vec3 squash(vec3 c) { return c / (1. + max(c.r, max(c.g, c.b))); }
vec3 stretch(vec3 c) { return c / max(1. - max(c.r, max(c.g, c.b)), .002); }

vec3 aces(vec3 v) {
  v = mat3(.59719, .076, .0284, .35458, .90834, .13383, .04823, .01566, .83777) * v;
  vec3 a = v * (v + .0245786) - .000090537, b = v * (.983729 * v + .432951) + .238081;
  return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * (a / b), 0., 1.);
}
vec3 srgb(vec3 c) { return mix(c * 12.92, 1.055 * pow(max(c, 1e-5), vec3(1. / 2.4)) - .055, step(.0031308, c)); }

void main() {
  vec2 uv = vUv, c = uv - .5;
  float r = length(c * vec2(uAspect, 1.)) / (.5 * length(vec2(uAspect, 1.)));

  vec3 col = T(uv);
  vec3 n = squash(T(uv + vec2(0., uPx.y))), s = squash(T(uv - vec2(0., uPx.y))), e = squash(T(uv + vec2(uPx.x, 0.))), w = squash(T(uv - vec2(uPx.x, 0.)));
  vec3 q = squash(col);
  vec3 lo = min(q, min(min(n, s), min(e, w))), hi = max(q, max(max(n, s), max(e, w)));
  q = clamp(q + (q * 4. - n - s - e - w) * uSharp, max(lo * .9, 0.), min(hi * 1.05, .997));
  col = stretch(q);

  float blur = uBlur * smoothstep(.22, 1., r);
  if (blur > .004) {
    float j = hash(gl_FragCoord.xy + fract(uTime) * 61.);
    vec3 acc = col;
    for (int i = 1; i < 8; i++) acc += T(uv - c * blur * ((float(i) - j) / 8.));
    col = mix(col, acc / 8., smoothstep(.004, .02, blur));
  }
  float ab = uSplit * r * r;
  if (ab > .0003) {
    col.r = mix(col.r, T(uv - c * ab * 1.6).r, .85);
    col.b = mix(col.b, T(uv + c * ab * 1.6).b, .85);
  }
  if (uBloom > 0.) col += texture2D(tBloom, uv).rgb * uBloom;

  col = aces(col * uExposure);
  float l = dot(col, vec3(.2126, .7152, .0722));
  col = mix(vec3(l), col, 1.02);
  col = mix(col, col * col * (3. - 2. * col), .04);
  col *= 1. - smoothstep(.6, 1.35, r) * mix(.16, .11, uCalm);
  col = srgb(col) * uFade;
  col += (hash(gl_FragCoord.xy + fract(uTime * 7.) * 91.) - .5) / 160.;
  gl_FragColor = vec4(col, 1.);
}`;

export class Post {
  readonly u = {
    tScene: { value: null as THREE.Texture | null }, tBloom: { value: null as THREE.Texture | null },
    uPx: { value: new THREE.Vector2() }, uTime: { value: 0 }, uAspect: { value: 1 }, uBloom: { value: 0.028 }, uSharp: { value: 0.1 },
    uBlur: { value: 0 }, uSplit: { value: 0 }, uExposure: { value: 1.02 },
    uFade: { value: 1 }, uCalm: { value: 0 },
  };
  private scene: THREE.WebGLRenderTarget | null = null;
  private mips: THREE.WebGLRenderTarget[] = [];
  private quad = new FullScreenQuad();
  private down = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: DOWN, depthTest: false, depthWrite: false,
    uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } },
  });
  private up = new THREE.ShaderMaterial({
    vertexShader: VERT, fragmentShader: UP, depthTest: false, depthWrite: false, transparent: true, blending: THREE.AdditiveBlending,
    uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uGain: { value: 0.7 } },
  });
  private final = new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: FINAL, uniforms: this.u, depthTest: false, depthWrite: false });
  private renderer: THREE.WebGLRenderer;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
  }

  setSize(w: number, h: number, samples: number) {
    const W = Math.max(2, Math.floor(w)), H = Math.max(2, Math.floor(h));
    if (this.scene && this.scene.width === W && this.scene.height === H && this.scene.samples === samples) return;
    this.dispose();
    this.scene = new THREE.WebGLRenderTarget(W, H, { type: THREE.HalfFloatType, samples, depthBuffer: true, stencilBuffer: false });
    let mw = W, mh = H;
    this.u.uBloom.value = samples > 0 ? .024 : 0;
    for (let i = 0; i < (samples > 0 ? 4 : 0); i++) {
      mw = Math.max(1, mw >> 1);
      mh = Math.max(1, mh >> 1);
      if (Math.min(mw, mh) < 6) break;
      this.mips.push(new THREE.WebGLRenderTarget(mw, mh, { type: THREE.HalfFloatType, depthBuffer: false }));
    }
    this.u.uPx.value.set(1 / W, 1 / H);
    this.u.uAspect.value = W / H;
  }

  render(scene: THREE.Scene, camera: THREE.Camera) {
    const r = this.renderer;
    if (!this.scene) return;
    r.setRenderTarget(this.scene);
    r.clear();
    r.render(scene, camera);

    const auto = r.autoClear;
    r.autoClear = false;
    let src: THREE.WebGLRenderTarget = this.scene;
    this.quad.material = this.down;
    this.mips.forEach((m, i) => {
      this.down.uniforms.tSrc.value = src.texture;
      this.down.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
      this.down.uniforms.uFirst.value = i === 0 ? 1 : 0;
      r.setRenderTarget(m);
      this.quad.render(r);
      src = m;
    });
    this.quad.material = this.up;
    for (let i = this.mips.length - 1; i > 0; i--) {
      const s = this.mips[i];
      this.up.uniforms.tSrc.value = s.texture;
      this.up.uniforms.uTexel.value.set(1 / s.width, 1 / s.height);
      r.setRenderTarget(this.mips[i - 1]);
      this.quad.render(r);
    }
    this.u.tScene.value = this.scene.texture;
    this.u.tBloom.value = this.mips[0]?.texture ?? null;
    this.quad.material = this.final;
    r.setRenderTarget(null);
    this.quad.render(r);
    r.autoClear = auto;
  }

  dispose() {
    this.scene?.dispose();
    this.scene = null;
    this.mips.forEach(m => m.dispose());
    this.mips = [];
  }
}
