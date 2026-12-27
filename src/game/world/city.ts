import * as THREE from 'three';
import { BRANDS } from '../brands';
import { clamp, lerp, makeRng, mod } from '../math';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GLSL, withShared, type Quality, type Shared } from '../render/shared';
import type { Track } from '../sim/Track';

const BLOCK = 46;

/* ----------------------------------------------------------------- buildings */

const TOWER_VERT = /* glsl */ `
attribute vec4 aDim, aSty;
attribute float aFace;
varying vec2 vUV, vSize;
varying vec3 vW, vN;
varying vec4 vDim, vSty;
varying float vFace;
void main() {
  vec3 p = position;
  p.xz *= 1. - aSty.z * p.y;
  vec4 w = instanceMatrix * vec4(p, 1.);
  vW = w.xyz;
  vN = normalize(mat3(instanceMatrix) * normal);
  float fw = aFace < .5 ? aDim.z : aFace < 1.5 ? aDim.x : aDim.x * 3.1416;
  vSize = vec2(fw, aDim.y);
  vUV = uv * vSize;
  vDim = aDim; vSty = aSty; vFace = aFace;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const TOWER_FRAG = /* glsl */ `
${GLSL}
varying vec2 vUV, vSize;
varying vec3 vW, vN;
varying vec4 vDim, vSty;
varying float vFace;
float soft(float x, float a, float b, float fw) {
  return smoothstep(a - fw * .6, a + fw * .6, x) * (1. - smoothstep(b - fw * .6, b + fw * .6, x));
}
void main() {
  vec3 toCam = cameraPosition - vW;
  float dist = length(toCam);
  vec3 V = toCam / dist, N = normalize(vN);
  float seed = vDim.w;
  float fres = pow(1. - max(dot(N, V), 0.), 4.);
  vec3 wall = mix(vec3(.014, .017, .024), vec3(.04, .042, .05), hash11(seed * 7.1));
  vec3 street = uHaze * exp(-vW.y * .035);
  vec3 solid, em = vec3(0.);
  if (vFace > 1.5 && vFace < 2.5) {
    solid = wall * uSkyLow * 1.3;
  } else {
    float h1 = hash11(seed), h2 = hash11(seed + 3.1), h3 = hash11(seed + 5.7);
    vec2 cell = vec2(mix(1.8, 3.4, h1), mix(3.1, 3.7, h2));
    vec2 g = vUV / cell, id = floor(g), f = fract(g), fw = fwidth(g);
    float fine = max(fw.x, fw.y);
    float lod = smoothstep(.2, .62, fine);
    float on, cover;
    vec2 m;
    if (h3 < .42) {
      m = vec2(soft(f.x, .13, .87, fw.x), soft(f.y, .2, .84, fw.y));
      on = hash12(id + seed * 91.); cover = .47;
    } else if (h3 < .74) {
      m = vec2(1., soft(f.y, .32, .82, fw.y));
      on = hash12(vec2(floor(g.x / (3. + floor(h1 * 4.))), id.y) + seed * 57.); cover = .5;
    } else {
      m = vec2(soft(f.x, .33, .67, fw.x), 1.);
      on = hash12(vec2(id.x, floor(g.y / (4. + floor(h2 * 6.)))) + seed * 33.); cover = .34;
    }
    float floorRnd = hash12(vec2(id.y, seed * 13.));
    float ratio = clamp(vSty.x + (floorRnd > .92 ? .5 : 0.) - (floorRnd < .2 ? .3 : 0.), 0., 1.);
    float glass = m.x * m.y;
    float win = glass * step(1. - ratio, on);
    float r2 = hash12(id + seed * 17.);
    vec3 wc = mix(uWarm, uCool, step(vSty.w, hash12(floor(id / vec2(2., 1.)) + seed * 5.)));
    vec3 detail = wc * win * (.12 + 1.25 * r2 * r2 * r2 + .3 * step(.93, r2));
    /* Far away, whole blocks of floors glow instead of single windows flickering between pixels. */
    vec2 big = g / vec2(5., 4.);
    float patch1 = hash12(floor(big) + seed * 23.);
    float far = smoothstep(.35, 1., fine / 4.);
    float glowing = mix(smoothstep(.35, 1., patch1) * 1.9, .62, far);
    vec3 avg = mix(mix(uCool, uWarm, vSty.w), mix(uCool, uWarm, step(.5, hash12(floor(big) + seed * 3.))), .5 * (1. - far)) * vSty.x * cover * .55 * glowing;
    em = mix(detail, avg, lod);
    solid = wall * (uSkyLow * .8 + street * .8) + mix(uSkyLow, street, .35) * (fres * .3 + .05 * glass * (1. - lod));
    solid += wall * uDusk * vec3(.9, .6, .4) * (.4 + .6 * max(dot(N, uSunDir), 0.)) * 4.;
    solid += street * .07 * exp(-vUV.y * .06);

    float ed = min(vUV.x, vSize.x - vUV.x), top = vSize.y - vUV.y;
    vec3 nc = hash11(seed + 9.) > .5 ? uColA : uColB;
    float k = vSty.y;
    if (k > .46 && k < .66 && vFace < 2.) em += nc * band(ed, .4, .13) * (.35 + pow(fract(vUV.y / 80. - uTime * .2 + seed), 12.) * 1.5);
    if (k > .6 && k < .86) em += nc * band(top, 1.3, .32) * .8;
    if (k > .82 && k < .93) em += nc * band(mod(vUV.y, 30.), 15., .18) * .45;
    if (k > .94) {
      /* light bars climbing the tower */
      float col = floor(vUV.x / 2.6), cx = abs(fract(vUV.x / 2.6) - .5);
      float lvl = fract(vUV.y / 64. - uTime * (.05 + .06 * hash11(col + seed)) + hash11(col * 1.7 + seed * 3.));
      em += nc * smoothstep(.36, .3, cx) * (pow(lvl, 5.) * .8 + .015) * step(fract(vUV.y / 1.1), .75);
    }
  }
  if (uDay > 0.) {
    vec3 dayWall = (wall * 6.5 + vec3(.11,.14,.18)) * (.45 + .55 * max(dot(N, uSunDir), 0.)) + vec3(.06,.08,.12) * fres;
    solid = mix(solid, dayWall + wall * uSkyLow, uDay);
    em *= (1. - .88 * uDay);
  }
  gl_FragColor = vec4(fogged(solid, em, dist, vW.y), 1.);
}`;

function boxGeometry() {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], face: number[] = [], idx: number[] = [];
  const add = (c: number[][], n: number[], f: number) => {
    const b = pos.length / 3;
    c.forEach((p, i) => {
      pos.push(...p);
      nor.push(...n);
      uv.push(i === 1 || i === 2 ? 1 : 0, i > 1 ? 1 : 0);
      face.push(f);
    });
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  };
  const h = 0.5;
  add([[h, 0, h], [h, 0, -h], [h, 1, -h], [h, 1, h]], [1, 0, 0], 0);
  add([[-h, 0, -h], [-h, 0, h], [-h, 1, h], [-h, 1, -h]], [-1, 0, 0], 0);
  add([[-h, 0, h], [h, 0, h], [h, 1, h], [-h, 1, h]], [0, 0, 1], 1);
  add([[h, 0, -h], [-h, 0, -h], [-h, 1, -h], [h, 1, -h]], [0, 0, -1], 1);
  add([[-h, 1, h], [h, 1, h], [h, 1, -h], [-h, 1, -h]], [0, 1, 0], 2);
  return finish(pos, nor, uv, face, idx);
}
function drumGeometry(seg = 24) {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], face: number[] = [], idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2, x = Math.sin(a), z = Math.cos(a);
    for (const y of [0, 1]) {
      pos.push(x / 2, y, z / 2);
      nor.push(x, 0, z);
      uv.push(i / seg, y);
      face.push(3);
    }
    if (i < seg) {
      const b = i * 2;
      idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
    }
  }
  const c = pos.length / 3;
  pos.push(0, 1, 0);
  nor.push(0, 1, 0);
  uv.push(0.5, 0.5);
  face.push(2);
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    pos.push(Math.sin(a) / 2, 1, Math.cos(a) / 2);
    nor.push(0, 1, 0);
    uv.push(0, 0);
    face.push(2);
    if (i < seg) idx.push(c, c + 1 + i, c + 2 + i);
  }
  return finish(pos, nor, uv, face, idx);
}
function finish(pos: number[], nor: number[], uv: number[], face: number[], idx: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aFace', new THREE.Float32BufferAttribute(face, 1));
  g.setIndex(idx);
  return g;
}

/* -------------------------------------------------------------------- ground */

const GROUND_FRAG = /* glsl */ `
${GLSL}
varying vec3 vW;
uniform vec3 uWater;
uniform float uWaterOn;
uniform float uWild;
void main() {
  vec2 p = vW.xz;
  vec3 toCam = cameraPosition - vW;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec2 q = mod(p + ${BLOCK / 2}., ${BLOCK}.) - ${BLOCK / 2}.;
  bool ns = abs(q.x) < abs(q.y);
  float off = ns ? q.x : q.y, along = ns ? p.y : p.x;
  float lane = floor(((ns ? p.x : p.y) + ${BLOCK / 2}.) / ${BLOCK}.) + (ns ? 0. : 57.);
  float road = 1. - smoothstep(4.2, 5.2, abs(off));
  float lod = smoothstep(.12, .5, fwidth(along) / 22.);
  vec3 solid = vec3(.01, .012, .018) + uHaze * .035;
  vec3 em = uWarm * road * (.05 + .3 * exp(-pow(mod(along, 15.) - 7.5, 2.) * .14) * (1. - lod) + .07 * lod);
  float dir = off > 0. ? 1. : -1.;
  float t = fract((along * dir - uTime * (9. + 7. * hash11(lane))) / 22. + hash11(lane * 3.1));
  float car = mix(smoothstep(.9, .94, t), .08, lod) * band(abs(off), 1.9, .75);
  em += (dir > 0. ? vec3(1., .9, .75) : vec3(1., .1, .05)) * car * 1.1;
  float moss = texture2D(uNoise, p * .02).r * .6 + texture2D(uNoise, p * .15).g * .4;
  vec3 floor_ = vec3(0.);
  if (uWild > .5) {
    floor_ = uWild > 2.5
      ? mix(vec3(.34, .38, .42), vec3(.52, .56, .58), moss)
      : uWild > 1.5
        ? mix(vec3(.05, .038, .026), vec3(.11, .085, .055), moss)
        : mix(vec3(.009, .018, .011), vec3(.03, .058, .026), moss);
    solid = floor_ + uHaze * .012;
    em = mix(uColA, uColB, step(.5, texture2D(uNoise, p * .006).r)) * smoothstep(.75, .95, moss) * .05;
  }
  float w = uWaterOn * smoothstep(0., 2., dot(vec2(-p.x, p.y), uWater.xy) - uWater.z);
  if (w > 0.) {
    vec2 n = (texture2D(uNoise, p * .013 + uTime * .012).ba - .5) + (texture2D(uNoise, p.yx * .05 - uTime * .021).ba - .5) * .7;
    vec3 N = normalize(vec3(n.x * .34, 1., n.y * .34));
    vec3 R = reflect(-V, N);
    float up = max(R.y, 0.);
    float fr = .04 + .96 * pow(1. - max(dot(N, V), 0.), 5.);
    float az = atan(R.x, R.z);
    float cols = pow(texture2D(uNoise, vec2(az * 2.1, .31)).r, 5.) * 5. * exp(-up * 7.);
    vec3 tint = mix(uWarm, mix(uColA, uColB, step(.55, texture2D(uNoise, vec2(az * .9, .77)).r)), .55);
    vec3 sea = mix(vec3(.004, .007, .012), mix(uSkyLow, uSkyHigh, smoothstep(0., .5, up)) + uHaze * .1, fr);
    solid = mix(solid, sea, w);
    em = mix(em, tint * cols * fr * 1.6, w);
  }
  if (uDay > 0.) {
    vec3 dayGround = solid;
    if (uWild > 2.5) dayGround = floor_ * 1.55;
    else if (uWild > 1.5) dayGround = mix(vec3(.24,.15,.085), vec3(.36,.24,.13), moss);
    else if (uWild > .5) dayGround = mix(vec3(.045,.11,.02), vec3(.08,.19,.035), moss);
    else dayGround = vec3(.12,.135,.15) + vec3(.03) * texture2D(uNoise, p * .03).r;
    solid = mix(solid, dayGround, uDay);
    em *= (1. - .94 * uDay);
  }
  gl_FragColor = vec4(fogged(solid, em, dist, vW.y), 1.);
}`;

/* ------------------------------------------------------------------- screens */

const SCREEN_VERT = /* glsl */ `
attribute vec4 aInfo;
attribute vec2 aSize;
varying vec4 vInfo;
varying vec2 vUv2, vSize;
varying vec3 vW, vN;
void main() {
  vInfo = aInfo; vUv2 = uv; vSize = aSize; vW = position; vN = normal;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
}`;

const SCREEN_FRAG = /* glsl */ `
${GLSL}
varying vec4 vInfo;
varying vec2 vUv2, vSize;
varying vec3 vW, vN;
uniform sampler2D uPosters;
vec4 poster(vec2 uv, float cell, vec2 dx, vec2 dy) {
  vec2 o = vec2(mod(cell, 2.), 5. - floor(cell / 2.));
  return textureGrad(uPosters, (o + clamp(uv, .002, .998)) / vec2(2., 6.), dx / vec2(2., 6.), dy / vec2(2., 6.));
}
void main() {
  vec3 toCam = cameraPosition - vW;
  float dist = length(toCam);
  bool back = dot(vN, toCam) < 0.;
  vec2 uv = vUv2, dx = dFdx(uv), dy = dFdy(uv);
  float seed = vInfo.w;
  float t = uTime / 9. + seed, slot = floor(t), ph = fract(t);
  float a = mod(vInfo.x + slot * 5., 12.), b = mod(vInfo.x + (slot + 1.) * 5., 12.);
#ifdef HOLO
  if (back) uv.x = 1. - uv.x;
  float line = floor(uv.y * vSize.y * 3.);
  float gl = step(.985, hash12(vec2(floor(uTime * 11.), seed)));
  uv.x += (hash12(vec2(line, floor(uTime * 18.))) - .5) * (.012 + gl * .16);
  float cell = ph > .93 && hash12(vec2(line, slot)) < (ph - .93) * 15. ? b : a;
  vec3 c = poster(uv, cell, dx, dy).rgb;
  float scan = .62 + .38 * sin(vUv2.y * vSize.y * 14. - uTime * 5.);
  scan = mix(scan, .7, smoothstep(.2, .8, fwidth(vUv2.y) * vSize.y * 2.2));
  vec2 e = smoothstep(vec2(0.), vec2(.05, .08), uv) * smoothstep(vec2(0.), vec2(.05, .08), 1. - uv);
  float rim = band(min(min(vUv2.x, 1. - vUv2.x) * vSize.x, min(vUv2.y, 1. - vUv2.y) * vSize.y), .12, .05);
  vec3 em = (c * scan * e.x * e.y * .5 + mix(uColA, uColB, vInfo.z) * rim * .5) * (.85 + .15 * sin(uTime * 23. + seed));
  float f = fogAmount(dist);
  gl_FragColor = vec4(em * (1. - f * .8) * smoothstep(14., 34., dist), 1.);
#else
  if (back) { gl_FragColor = vec4(fogged(vec3(.012), vec3(0.), dist, vW.y), 1.); return; }
  float wipe = smoothstep(.9, 1., ph) * 1.3 - .15;
  float cell = uv.x + (uv.y - .5) * .2 < wipe ? b : a;
  vec3 c = poster(uv, cell, dx, dy).rgb;
  c += vec3(1.) * smoothstep(.03, 0., abs(uv.x + (uv.y - .5) * .2 - wipe)) * 1.5;
  vec2 px = uv * vSize * 5.;
  float fw = max(fwidth(px.x), fwidth(px.y));
  float led = mix(.55 + .8 * smoothstep(.5, .22, length(fract(px) - .5)), 1., smoothstep(.22, .55, fw));
  vec2 m = min(uv, 1. - uv) * vSize;
  float edge = min(m.x, m.y);
  vec3 em = c * led * .55 * smoothstep(.25, .35, edge) + mix(uColA, uColB, vInfo.z) * band(edge, .1, .07) * .7;
  gl_FragColor = vec4(fogged(vec3(.01), em, dist, vW.y), 1.);
#endif
}`;

interface Screen { x: number; y: number; z: number; yaw: number; w: number; h: number; brand: number; holo: boolean }

/** Corridor kept free of buildings so adverts stay in view. */
interface Lane { ax: number; az: number; bx: number; bz: number; r: number }

function placeScreens(t: Track, seed: number) {
  const r = makeRng(seed * 31 + 5);
  const out: Screen[] = [], lanes: Lane[] = [];
  let brand = seed % BRANDS.length;
  const next = () => (brand = (brand + 5) % BRANDS.length);
  /* a big one straight ahead at the end of each run into a corner */
  for (const run of t.straights) {
    const end = mod(run.s + run.len, t.length);
    if (t.inTunnel(end) || t.inTunnel(end - 30)) continue;
    const i = Math.floor(end / t.ds) % t.n;
    for (let q = 46; q < 150; q += 7) {
      const x = t.x[i] + t.tx[i] * q, z = t.z[i] + t.tz[i] * q;
      const near = t.nearest(x, z, 3);
      if (near.dist < t.hw + 15) continue;
      const w = run.len > 200 ? 38 : 28;
      out.push({ x, y: t.y[i] + 7 + w * 0.28 + r() * 4, z, yaw: Math.atan2(-t.tx[i], -t.tz[i]), w, h: w / 2, brand: next(), holo: false });
      lanes.push({ ax: t.x[i], az: t.z[i], bx: x, bz: z, r: 21 });
      break;
    }
  }
  /* holograms floating beside the longer straights */
  let side = 1;
  for (const run of t.straights) {
    if (run.len < 110) continue;
    const n = Math.min(4, Math.floor(run.len / 130) + 1);
    for (let q = 0; q < n; q++) {
      const s = mod(run.s + (run.len * (q + 0.6)) / (n + 0.2), t.length);
      const fromStart = Math.min(s, t.length - s);
      if (t.inTunnel(s) || fromStart < 125) continue;
      side = -side;
      const i = Math.floor(s / t.ds) % t.n;
      const d = side * (t.hw + 14.5);
      const x = t.x[i] + t.tz[i] * d, z = t.z[i] - t.tx[i] * d;
      if (t.nearest(x, z, 3).dist < t.hw + 9) continue;
      const yaw = Math.atan2(-t.tx[i], -t.tz[i]) + side * 0.42;
      out.push({ x, y: t.y[i] + 10.5 + r() * 3, z, yaw, w: 19, h: 9.5, brand: next(), holo: true });
      lanes.push({ ax: x - t.tx[i] * 40, az: z - t.tz[i] * 40, bx: x, bz: z, r: 13 });
    }
  }
  return { out, lanes };
}

function screenGeometry(list: Screen[]) {
  const pos: number[] = [], nor: number[] = [], uv: number[] = [], info: number[] = [], size: number[] = [], idx: number[] = [];
  list.forEach((s, k) => {
    const nx = Math.sin(s.yaw), nz = Math.cos(s.yaw);
    // Screen right for someone looking at the face.
    const rx = nz, rz = -nx;
    const b = pos.length / 3;
    for (const [u, v] of [[0, 0], [1, 0], [1, 1], [0, 1]]) {
      pos.push(s.x + rx * (u - 0.5) * s.w, s.y + (v - 0.5) * s.h, s.z + rz * (u - 0.5) * s.w);
      nor.push(nx, 0, nz);
      uv.push(u, v);
      info.push(s.brand, 0, k % 2, (k * 0.37) % 1);
      size.push(s.w, s.h);
    }
    idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('aInfo', new THREE.Float32BufferAttribute(info, 4));
  g.setAttribute('aSize', new THREE.Float32BufferAttribute(size, 2));
  g.setIndex(idx);
  return g;
}

/* ------------------------------------------------- traffic, beams and beacons */

const TRAFFIC_VERT = /* glsl */ `
attribute vec3 aFrom, aTo;
attribute vec2 aSeed;
uniform float uTime;
varying float vEnd;
varying float vDist;
void main() {
  vec3 dir = aTo - aFrom;
  float len = length(dir);
  dir /= len;
  float f = fract(aSeed.x + uTime * aSeed.y / len);
  vec3 c = aFrom + dir * len * f;
  c.y += sin(f * 25. + aSeed.x * 40.) * 1.2;
  vec3 r = normalize(cross(vec3(0., 1., 0.), dir));
  vec3 p = c + dir * position.z * 4.2 + r * position.x * 1.5 + vec3(0., position.y * .6, 0.);
  vEnd = position.z;
  vDist = distance(p, cameraPosition);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`;
const TRAFFIC_FRAG = /* glsl */ `
${GLSL}
varying float vEnd, vDist;
void main() {
  vec3 c = vEnd > .3 ? vec3(1., .94, .85) * 1.2 : vEnd < -.3 ? vec3(1., .07, .04) * 1.1 : uColA * .18;
  gl_FragColor = vec4(fogged(vec3(0.), c, vDist, 80.), 1.);
}`;

const BEAM_VERT = /* glsl */ `
attribute vec4 aBeam;
uniform float uTime;
varying float vH;
varying vec3 vN2, vV;
void main() {
  float h = position.y;
  vec3 p = vec3(position.x * mix(1., 11., h), h * 300., position.z * mix(1., 11., h));
  float a = sin(uTime * .17 + aBeam.w * 6.) * .5, b = cos(uTime * .13 + aBeam.w * 11.) * .5;
  p.x += p.y * a;
  p.z += p.y * b;
  p += aBeam.xyz;
  vH = h;
  vN2 = normalize(vec3(position.x, 0., position.z));
  vV = normalize(cameraPosition - p);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
}`;
const BEAM_FRAG = /* glsl */ `
${GLSL}
varying float vH;
varying vec3 vN2, vV;
void main() {
  float rim = pow(abs(dot(vN2, vV)), 1.6);
  gl_FragColor = vec4(mix(uLamp, uColA, .4) * pow(1. - vH, 1.7) * rim * .04, 1.);
}`;

/* --------------------------------------------------------------------- build */

function pineGeometry() {
  const trunk = new THREE.CylinderGeometry(0.35, 0.55, 3.4, 6);
  trunk.translate(0, 1.7, 0);
  const c1 = new THREE.ConeGeometry(3.4, 5.4, 7);
  c1.translate(0, 5.4, 0);
  const c2 = new THREE.ConeGeometry(2.5, 4.4, 7);
  c2.translate(0, 8, 0);
  const c3 = new THREE.ConeGeometry(1.6, 3.6, 7);
  c3.translate(0, 10.2, 0);
  return mergeGeometries([trunk, c1, c2, c3])!;
}

export interface City {
  group: THREE.Group;
  /** Tall roofs with spires. */
  roofs: THREE.Vector3[];
  uPx: { value: number };
  dispose(): void;
}

export function buildCity(t: Track, shared: Shared, posters: THREE.Texture, quality: Quality, day = false): City {
  const def = t.def, r = makeRng(def.seed * 977 + 13);
  const group = new THREE.Group();
  const trash: { dispose(): void }[] = [];
  const keep = <T extends { dispose(): void }>(x: T) => (trash.push(x), x);

  const biome = def.biome;
  const { out: rawScreens, lanes } = placeScreens(t, def.seed);
  const screens = biome === 'forest' || biome === 'winter' ? [] : biome === 'shore' ? rawScreens.filter(x => !x.holo) : rawScreens;
  const blocked = (x: number, z: number, size: number) => lanes.some(l => {
    const dx = l.bx - l.ax, dz = l.bz - l.az;
    const f = clamp(((x - l.ax) * dx + (z - l.az) * dz) / (dx * dx + dz * dz), 0, 1.02);
    return Math.hypot(x - l.ax - dx * f, z - l.az - dz * f) < l.r + size * 0.6;
  });

  interface Tree { x: number; z: number; y: number; s: number; rot: number; shade: number }
  const trees: Tree[] = [];
  interface Mountain { x: number; z: number; r: number; h: number; rot: number; shade: number }
  const mountains: Mountain[] = [];
  const M = quality === 'low' ? 330 : quality === 'medium' ? 450 : 600;
  const b = t.bounds;
  type Tower = { x: number; z: number; y: number; w: number; d: number; h: number; rot: number; seed: number; lit: number; neon: number; taper: number; hue: number };
  const boxes: Tower[] = [], drums: Tower[] = [];
  const roofs: THREE.Vector3[] = [], beacons: number[] = [], phases: number[] = [];
  const spire = def.spire ? { x: -def.spire[0], z: def.spire[1], r: def.spire[2] } : null;
  const wave = (x: number, z: number) =>
    Math.max(0, Math.sin(x * 0.0061 + def.seed) * Math.cos(z * 0.0053 + def.seed * 1.7) + 0.35 * Math.sin((x + z) * 0.013));

  for (let gx = Math.floor((b.minX - M) / BLOCK); gx <= (b.maxX + M) / BLOCK; gx++) {
    for (let gz = Math.floor((b.minZ - M) / BLOCK); gz <= (b.maxZ + M) / BLOCK; gz++) {
      const x = (gx + 0.5) * BLOCK + (r() - 0.5) * 5, z = (gz + 0.5) * BLOCK + (r() - 0.5) * 5;
      let w = 19 + r() * 16, d = 19 + r() * 16;
      const roll = r(), roll2 = r(), roll3 = r();
      const near = t.nearest(x, z);
      if (def.water) {
        const over = -x * def.water[0] + z * def.water[1] - def.water[2];
        if (over > -14 && (over < 230 || roll > 0.42)) continue;
      }
      if (spire && Math.hypot(x - spire.x, z - spire.z) < spire.r + 34) continue;
      const s = near.i * t.ds, start = Math.min(Math.abs(s), Math.abs(t.length - s));
      const gap = near.dist - t.hw - (start < 125 ? 29 : 8.5);
      let half = Math.hypot(w, d) / 2;
      if (gap < half) {
        if (gap < 8) continue;
        const k = gap / half;
        w *= k;
        d *= k;
        half = gap;
      }
      if (blocked(x, z, half)) continue;
      if (biome !== 'city') {
        if (biome === 'shore' && near.dist < t.hw + 60 && roll < 0.3 && gap > 14) {
          const cw = 10 + roll2 * 8, cd = 8 + roll3 * 6, ch = 4.5 + roll * 3.5;
          boxes.push({
            x, z, rot: Math.atan2(t.tx[near.i], t.tz[near.i]), seed: r() * 97 + 1,
            lit: 0.75 + roll2 * 0.25, neon: 0, hue: 0.12, y: 0, w: cw, d: cd, h: ch, taper: 0,
          });
          roofs.push(new THREE.Vector3(x, ch + 2, z));
          continue;
        }
        if (near.dist < t.hw + 5) continue;
        if (biome === 'winter' && roll < 0.075) {
          const mr = 48 + roll2 * 70, mh = 40 + roll3 * 58;
          if (near.dist > mr + t.hw + 38) mountains.push({ x, z, r: mr, h: mh, rot: r() * 6.28, shade: r() });
        }
        if (r() > (biome === 'forest' || biome === 'winter' ? 1 : 0.4)) continue;
        const n = biome === 'forest' ? 2 + Math.floor(r() * 3) : biome === 'winter' ? 2 + Math.floor(r() * 2) : 1;
        for (let k = 0; k < n; k++) {
          const tx = x + (r() - 0.5) * BLOCK * 0.9, tz = z + (r() - 0.5) * BLOCK * 0.9;
          if (t.nearest(tx, tz, 3).dist < t.hw + 4.5) continue;
          if (def.water && -tx * def.water[0] + tz * def.water[1] - def.water[2] > -10) continue;
          trees.push({ x: tx, z: tz, y: 0, s: 0.75 + r() * 1.1, rot: r() * 6.28, shade: r() });
        }
        continue;
      }
      const close = near.dist < t.hw + 62;
      const deck = near.y;
      let h: number;
      if (close) h = roll < 0.24 ? deck + 3 + roll2 * 12 : deck + 22 + roll2 * 70 + wave(x, z) * 60;
      else h = 26 + roll2 * 52 + Math.pow(wave(x, z), 1.3) * 170 * (0.5 + roll) + (roll > 0.94 ? 90 : 0);
      const rot = close ? Math.atan2(t.tx[near.i], t.tz[near.i]) : 0;
      const seed = r() * 97 + 1;
      const base = { x, z, rot, seed, lit: 0.13 + r() * 0.36, neon: r(), hue: 0.2 + r() * 0.65 };
      if (roll3 > 0.86 && h > 50) {
        const q = Math.min(w, d);
        drums.push({ ...base, y: 0, w: q, d: q, h, taper: roll > 0.5 ? 0.22 : 0 });
      } else {
        const taper = roll3 < 0.13 && h > 70 ? 0.2 + roll * 0.25 : 0;
        boxes.push({ ...base, y: 0, w, d, h, taper });
        if (h > 62 && !taper && roll2 > 0.3) {
          const k = 0.55 + roll * 0.25, h2 = h * (0.16 + roll3 * 0.4);
          boxes.push({ ...base, seed: seed + 0.3, y: h, w: w * k, d: d * k, h: h2, taper: 0 });
          h += h2;
        } else if (h > 30 && quality !== 'low') {
          boxes.push({ ...base, y: h, x: x + (roll - 0.5) * w * 0.35, z: z + (roll2 - 0.5) * d * 0.35, w: w * 0.3, d: d * 0.26, h: 3.4, lit: 0, neon: 0, taper: 0 });
        }
      }
      if (h > 105) {
        const mast = 9 + roll2 * 24;
        boxes.push({ ...base, y: h, w: 0.8, d: 0.8, h: mast, lit: 0, neon: 0, taper: 0.7 });
        beacons.push(x, h + mast, z);
        phases.push(r());
        roofs.push(new THREE.Vector3(x, h + mast, z));
      }
    }
  }
  if (spire) {
    beacons.push(spire.x, 353, spire.z);
    phases.push(0);
  }
  if (biome === 'forest') {
    for (let i = 0; i < trees.length; i += 37) {
      const tr = trees[i];
      roofs.push(new THREE.Vector3(tr.x, 13 * tr.s, tr.z));
    }
  }

  const towerMat = keep(new THREE.ShaderMaterial({ vertexShader: TOWER_VERT, fragmentShader: TOWER_FRAG, uniforms: withShared(shared) }));
  const addTowers = (list: Tower[], geo: THREE.BufferGeometry) => {
    if (!list.length) return;
    keep(geo);
    const mesh = new THREE.InstancedMesh(geo, towerMat, list.length);
    const dim = new Float32Array(list.length * 4), sty = new Float32Array(list.length * 4);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    list.forEach((o, i) => {
      m.compose(new THREE.Vector3(o.x, o.y, o.z), q.setFromAxisAngle(up, o.rot), new THREE.Vector3(o.w, o.h, o.d));
      mesh.setMatrixAt(i, m);
      dim.set([o.w, o.h, o.d, o.seed], i * 4);
      sty.set([o.lit, o.neon, o.taper, o.hue], i * 4);
    });
    geo.setAttribute('aDim', new THREE.InstancedBufferAttribute(dim, 4));
    geo.setAttribute('aSty', new THREE.InstancedBufferAttribute(sty, 4));
    mesh.frustumCulled = false;
    group.add(mesh);
    keep(mesh);
  };
  addTowers(boxes, boxGeometry());
  addTowers(drums, drumGeometry());

  /* ground */
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  const groundGeo = keep(new THREE.PlaneGeometry(4200, 4200));
  groundGeo.rotateX(-Math.PI / 2);
  groundGeo.translate(cx, 0, cz);
  const ground = new THREE.Mesh(groundGeo, keep(new THREE.ShaderMaterial({
    vertexShader: 'varying vec3 vW; void main() { vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.); }',
    fragmentShader: GROUND_FRAG,
    uniforms: withShared(shared, {
      uWater: { value: new THREE.Vector3(...(def.water ?? [0, 0, 0])) },
      uWaterOn: { value: def.water ? 1 : 0 },
      uWild: { value: biome === 'forest' ? 1 : biome === 'shore' ? 2 : biome === 'winter' ? 3 : 0 },
    }),
  })));
  group.add(ground);

  /* adverts */
  const solidScreens = screens.filter(s => !s.holo), holos = screens.filter(s => s.holo);
  const screenUniforms = withShared(shared, { uPosters: { value: posters } });
  if (solidScreens.length) {
    group.add(new THREE.Mesh(keep(screenGeometry(solidScreens)), keep(new THREE.ShaderMaterial({
      vertexShader: SCREEN_VERT, fragmentShader: SCREEN_FRAG, uniforms: screenUniforms, side: THREE.DoubleSide,
    }))));
    const legs = new THREE.InstancedMesh(keep(new THREE.BoxGeometry(1, 1, 1)), keep(new THREE.MeshBasicMaterial({ color: 0x0a0c11 })), solidScreens.length * 3);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    solidScreens.forEach((s, i) => {
      q.setFromAxisAngle(up, s.yaw);
      const nx = Math.sin(s.yaw), nz = Math.cos(s.yaw);
      const low = s.y - s.h / 2;
      [-0.3, 0.3].forEach((f, k) => {
        m.compose(new THREE.Vector3(s.x + nz * f * s.w - nx * 1.2, low / 2, s.z - nx * f * s.w - nz * 1.2), q, new THREE.Vector3(1.3, low, 1.3));
        legs.setMatrixAt(i * 3 + k, m);
      });
      m.compose(new THREE.Vector3(s.x - nx * 0.8, s.y, s.z - nz * 0.8), q, new THREE.Vector3(s.w + 0.6, s.h + 0.6, 1.2));
      legs.setMatrixAt(i * 3 + 2, m);
    });
    legs.frustumCulled = false;
    group.add(legs);
    keep(legs);
  }
  if (holos.length) {
    const mesh = new THREE.Mesh(keep(screenGeometry(holos)), keep(new THREE.ShaderMaterial({
      vertexShader: SCREEN_VERT, fragmentShader: SCREEN_FRAG, uniforms: screenUniforms, defines: { HOLO: '' },
      side: THREE.DoubleSide, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    })));
    mesh.renderOrder = 3;
    group.add(mesh);
  }

  /* pines */
  if (trees.length) {
    const mesh = new THREE.InstancedMesh(keep(pineGeometry()), keep(new THREE.MeshBasicMaterial({ fog: true })), trees.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
    trees.forEach((tr, i) => {
      m.compose(
        new THREE.Vector3(tr.x, tr.y - 0.3, tr.z), q.setFromAxisAngle(up, tr.rot),
        new THREE.Vector3(tr.s, tr.s * (0.85 + (tr.shade % 0.3)), tr.s),
      );
      mesh.setMatrixAt(i, m);
      if (day) mesh.setColorAt(i, col.setHSL(0.35 + tr.shade * 0.03, 0.42, (biome === 'winter' ? 0.28 : 0.22) + tr.shade * 0.12));
      else if (biome === 'winter') mesh.setColorAt(i, col.setHSL(0.36 + tr.shade * 0.04, 0.34, 0.13 + tr.shade * 0.08));
      else mesh.setColorAt(i, col.setHSL(0.34 + tr.shade * 0.07, 0.42, 0.05 + tr.shade * 0.05));
    });
    mesh.frustumCulled = false;
    group.add(mesh);
    keep(mesh);
  }

  /* green mountains with snow caps */
  if (mountains.length) {
    const rock = keep(new THREE.ConeGeometry(1, 1, 7));
    rock.translate(0, 0.5, 0);
    const peaks = new THREE.InstancedMesh(rock, keep(new THREE.MeshBasicMaterial({ fog: true })), mountains.length);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
    mountains.forEach((mo, i) => {
      m.compose(new THREE.Vector3(mo.x, -4, mo.z), q.setFromAxisAngle(up, mo.rot), new THREE.Vector3(mo.r, mo.h, mo.r));
      peaks.setMatrixAt(i, m);
      peaks.setColorAt(i, day ? col.setHSL(0.34, 0.4, 0.24 + mo.shade * 0.12) : col.setHSL(0.35 + mo.shade * 0.04, 0.3, 0.09 + mo.shade * 0.07));
    });
    peaks.frustumCulled = false;
    group.add(peaks);
    keep(peaks);
    const capGeo = keep(new THREE.ConeGeometry(0.4, 0.32, 7));
    capGeo.translate(0, 0.84, 0);
    const caps = new THREE.InstancedMesh(capGeo, keep(new THREE.MeshBasicMaterial({ color: day ? 0xf5f8fc : 0xb9c8cf, fog: true })), mountains.length);
    mountains.forEach((mo, i) => {
      m.compose(new THREE.Vector3(mo.x, -4, mo.z), q.setFromAxisAngle(up, mo.rot), new THREE.Vector3(mo.r, mo.h, mo.r));
      caps.setMatrixAt(i, m);
    });
    caps.frustumCulled = false;
    group.add(caps);
    keep(caps);
  }

  /* flying traffic */
  if (quality !== 'low' && biome === 'city') {
    const n = quality === 'medium' ? 90 : 200;
    const geo = keep(new THREE.InstancedBufferGeometry().copy(new THREE.BoxGeometry(1, 1, 1) as unknown as THREE.InstancedBufferGeometry));
    geo.instanceCount = n;
    const from = new Float32Array(n * 3), to = new Float32Array(n * 3), seed = new Float32Array(n * 2);
    const routes = 9;
    const spanX = b.maxX - b.minX + 700, spanZ = b.maxZ - b.minZ + 700;
    const lines = Array.from({ length: routes }, (_, i) => {
      const y = 78 + r() * 85, f = (i + 0.5) / routes;
      return i % 2
        ? { a: [cx - spanX / 2, y, cz + (f - 0.5) * spanZ], b: [cx + spanX / 2, y + 10, cz + (f - 0.5) * spanZ + 90] }
        : { a: [cx + (f - 0.5) * spanX, y, cz - spanZ / 2], b: [cx + (f - 0.5) * spanX - 80, y - 8, cz + spanZ / 2] };
    });
    for (let i = 0; i < n; i++) {
      const l = lines[i % routes], flip = r() > 0.5, o = flip ? 7 : -7;
      const p = flip ? l.a : l.b, q = flip ? l.b : l.a;
      from.set([p[0] + o, p[1] + o * 0.3, p[2] + o], i * 3);
      to.set([q[0] + o, q[1] + o * 0.3, q[2] + o], i * 3);
      seed.set([r(), 26 + r() * 22], i * 2);
    }
    geo.setAttribute('aFrom', new THREE.InstancedBufferAttribute(from, 3));
    geo.setAttribute('aTo', new THREE.InstancedBufferAttribute(to, 3));
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seed, 2));
    const mesh = new THREE.Mesh(geo, keep(new THREE.ShaderMaterial({ vertexShader: TRAFFIC_VERT, fragmentShader: TRAFFIC_FRAG, uniforms: withShared(shared) })));
    mesh.frustumCulled = false;
    group.add(mesh);
  }

  /* searchlights */
  const beamsAt = roofs.filter((_, i) => i % Math.max(1, Math.floor(roofs.length / 3)) === 0).slice(0, 3);
  if (beamsAt.length && quality !== 'low' && biome === 'city') {
    const geo = keep(new THREE.InstancedBufferGeometry().copy(
      new THREE.CylinderGeometry(1, 1, 1, 20, 1, true).translate(0, 0.5, 0) as unknown as THREE.InstancedBufferGeometry,
    ));
    geo.instanceCount = beamsAt.length;
    geo.setAttribute('aBeam', new THREE.InstancedBufferAttribute(new Float32Array(beamsAt.flatMap((p, i) => [p.x, p.y - 10, p.z, lerp(0, 1, i / 5)])), 4));
    const mesh = new THREE.Mesh(geo, keep(new THREE.ShaderMaterial({
      vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG, uniforms: withShared(shared),
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    })));
    mesh.frustumCulled = false;
    mesh.renderOrder = 2;
    group.add(mesh);
  }
  if (spire) roofs.push(new THREE.Vector3(spire.x, 352, spire.z));

  return { group, roofs, uPx: { value: 800 }, dispose: () => trash.forEach(x => x.dispose()) };
}
