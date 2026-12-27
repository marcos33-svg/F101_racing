import * as THREE from 'three';
import { BRANDS } from '../brands';
import { mod } from '../math';
import { CELL_GP, CELL_TITLE } from '../render/textures';
import { GLSL, LAMP_GAP, LAMP_H, LAMP_IN, WALL_H, withShared, type Shared } from '../render/shared';
import { makePose, type Track } from '../sim/Track';
import { Builder, PART, type Pt } from './Builder';

export const MAX_CARS = 10;

/* ---------------------------------------------------------------- road surface */

const ROAD_VERT = /* glsl */ `
attribute vec4 aA, aB;
attribute vec3 aT;
varying vec4 vA, vB;
varying vec3 vW, vN, vT;
void main() {
  vA = aA; vB = aB; vN = normal; vT = aT;
  vW = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
}`;

const ROAD_FRAG = /* glsl */ `
${GLSL}
varying vec4 vA, vB;
varying vec3 vW, vN, vT;
uniform sampler2D uAsphalt, uRefl;
uniform mat4 uReflMat;
uniform float uReflOn, uHW, uWet, uLen, uGuide, uSpeed, uGridN, uHeadOn, uMud, uIce;
uniform vec4 uLanes[10];
uniform int uLaneN;
uniform vec4 uCar[${MAX_CARS}];
uniform vec4 uCarInfo[${MAX_CARS}];
uniform vec3 uCarCol[${MAX_CARS}];
uniform vec4 uHead;

void main() {
  float s = vA.x, d = vA.y, ad = abs(d), edge = uHW - ad;
  vec3 toCam = cameraPosition - vW;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec3 T = normalize(vT), N0 = normalize(vN), L = cross(N0, T);
  vec3 sideCol = d > 0. ? uColA : uColB;
  float inTun = vB.w;

  vec4 as1 = texture2D(uAsphalt, vW.xz * .42);
  vec4 as2 = texture2D(uAsphalt, vW.zx * .093 + .37);
  vec4 nz = texture2D(uNoise, vW.xz * .0127);
  float stone = as1.r * .65 + as2.r * .35;
  float rubber = exp(-pow((d - vB.y) / 2.1, 2.));
  float wet = uWet * (1. - inTun * .85);
  float low = (1. - smoothstep(0., 2.6, edge)) * .08;
  float pud = smoothstep(.62 - .2 * wet, .76 - .15 * wet, nz.g + (stone - .5) * .07 + low) * smoothstep(.05, .3, wet);
  pud *= 1. - .55 * rubber * (1. - wet * .7);
  float rough = mix(mix(.62, .33, wet), .03, pud);

  vec3 alb = vec3(.036, .039, .046) * (.4 + 1.15 * stone) * (1. - .4 * as2.g);
  alb *= (1. - .42 * rubber) * mix(1., .42, pud);
  float dirt = 0.;
  if (uMud > .5) {
    dirt = 1.;
    vec3 soil = vec3(.13, .088, .055) * (.35 + 1.3 * stone) * (1. - .35 * as2.g);
    alb = mix(alb, soil * (1. - .3 * rubber), .94);
    rough = mix(rough, .85, .75);
    pud *= .25;
  }
  if (uIce > .5) {
    /* packed snow and polished ice: pale, readable, with darker wheel tracks */
    vec3 ice = vec3(.30, .36, .40) * (.45 + 1.05 * stone) * (1. - .22 * as2.g);
    alb = mix(alb, ice * (1. - .38 * rubber), .94);
    rough = mix(rough, .22, .8);
    pud = max(pud, .18 * (1. - rubber));
  }

  vec2 bump = (as1.ba * 2. - 1.) * mix(.34, .015, pud) / (1. + dist * .07);
  vec2 r1 = texture2D(uNoise, vW.xz * .55 + uTime * vec2(.13, .09)).ba * 2. - 1.;
  vec2 r2 = texture2D(uNoise, vW.zx * .71 - uTime * vec2(.11, .16)).ba * 2. - 1.;
  vec2 rip = (r1 + r2) * .055 * wet / (1. + dist * .035);
  vec3 N = normalize(N0 + vec3(bump.x + rip.x, 0., bump.y + rip.y));

  /* paint */
  float corner = smoothstep(.0045, .0075, abs(vB.x));
  float kz = corner * edgeStep(.1, edge) * (1. - edgeStep(1.55, edge));
  float blk = edgeStep(.5, abs(fract(s / 3.2) - .5) * 2.);
  alb = mix(alb, mix(vec3(.62), vec3(.5, .07, .05), blk) * (.6 + .4 * stone), kz);
  rough = mix(rough, .4, kz * .6 * (1. - dirt));
  float paint = band(edge, 1.75, .07) * (1. - .5 * as2.g);
  alb = mix(alb, vec3(.55), paint * .9 * (1. - dirt * .75));
  alb *= 1. - .55 * band(mod(s, 24.) - 12., 0., .03);

  float ss = s > uLen * .5 ? s - uLen : s;
  if (abs(ss) < 4.) {
    vec2 c = floor(vec2(d, ss) / .8);
    float zone = edgeStep(0., ss) * (1. - edgeStep(1.6, ss)) * step(ad, uHW - .2);
    alb = mix(alb, vec3(mod(c.x + c.y, 2.) * .7 + .015), zone);
  }
  if (ss < 0. && ss > -110.) {
    for (int k = 0; k < ${MAX_CARS}; k++) {
      if (float(k) >= uGridN) break;
      vec2 g = vec2(d - (mod(float(k), 2.) < .5 ? 3.1 : -3.1), ss + 9. + float(k) * 8.5 - 3.4);
      float br = band(g.y, 0., .08) * step(abs(g.x), 1.35) + band(abs(g.x), 1.3, .06) * step(g.y, 0.) * step(-1.6, g.y);
      alb = mix(alb, vec3(.75), min(br, 1.) * .9);
    }
  }

  /* light on the surface */
  float pool = lampPool(s, d, uHW) * (1. - inTun);
  vec3 lit = uLamp * (pool * 1.15 + inTun * 0.7) + uSkyLow * .36 + vec3(.058);
  lit += sideCol * .3 * exp(-edge * .55);
  vec2 hq = vW.xz - uHead.xy;
  float hf = dot(hq, uHead.zw), hl = hq.x * uHead.w - hq.y * uHead.z;
  float beam = smoothstep(1.5, 7., hf) * exp(-hl * hl / (1.3 + hf * hf * .028)) / (1. + hf * .04) * smoothstep(95., 30., hf);
  lit += vec3(.86, .93, 1.) * beam * uHeadOn * 1.7 * (1. - uDay * .7);
  lit += vec3(2.7, 2.75, 2.85) * uDay * (1. - inTun * .75) * (.55 + .45 * max(uSunDir.y, .2));

  float ao = 1.;
  vec3 glow = vec3(0.);
  for (int i = 0; i < ${MAX_CARS}; i++) {
    vec2 q = vW.xz - uCar[i].xy;
    if (dot(q, q) > 110. || abs(vW.y - uCarInfo[i].x) > 3.) continue;
    vec2 l = vec2(q.x * uCar[i].w - q.y * uCar[i].z, q.x * uCar[i].z + q.y * uCar[i].w);
    vec2 b = abs(l) - vec2(.72, 2.3);
    float bd = length(max(b, 0.)) + min(max(b.x, b.y), 0.);
    ao *= mix(.05, 1., smoothstep(-.5, .8, bd));
    glow += uCarCol[i] * uCarInfo[i].z * exp(-max(bd, 0.) * 1.5);
    vec2 rl = (l - vec2(0., -3.4)) * vec2(.5, .3);
    glow += vec3(1., .04, .02) * uCarInfo[i].y * exp(-dot(rl, rl) * 1.4);
  }

  /* light set into the road */
  vec3 em = vec3(0.);
  float run = runner(s, 118., 92.);
  float tick = floor(uTime * 15.);
  float zig = (texture2D(uNoise, vec2(s * .045, tick * .137)).r - .5) * 1.7 + (texture2D(uNoise, vec2(s * .21, tick * .311)).g - .5) * .6;
  em += sideCol * band(edge, .5, .05) * (.3 + run * .8) * (1. - kz);
  em += vec3(0.);
  em += mix(sideCol, vec3(1.), .55) * (band(edge, 1.15 + zig, .035) * 1. + .04 * exp(-abs(edge - 1.15 - zig) * 3.)) * run;
  em += uLamp * band(d, 0., .035) * step(mod(s, 12.), 1.6) * .3;

  for (int i = 0; i < 10; i++) {
    if (i >= uLaneN) break;
    vec4 q = uLanes[i];
    if (s < q.x || s > q.y || abs(d - q.z) > 2.2) continue;
    float u = (d - q.z) / 1.8;
    float fade = smoothstep(q.x, q.x + 7., s) * smoothstep(q.y, q.y - 7., s);
    float e = 0.;
    for (int j = 0; j < 3; j++) {
      float fj = float(j);
      float o = (texture2D(uNoise, vec2(s * .028 + fj * .31, uTime * 1.1 + fj * .47)).r - .5) * 2.8
              + (texture2D(uNoise, vec2(s * .17 + fj * .7, uTime * 2.7)).g - .5) * .9;
      e += .03 / (abs(u - o) + .025);
    }
    float ch = smoothstep(.55, .6, fract((s + abs(u) * 1.7 - uTime * 24.) / 6.)) * step(abs(u), 1.);
    vec3 lc = mix(uColA, vec3(.75, .93, 1.), .4);
    em += fade * (lc * min(e, 2.2) * .35 * step(abs(u), 1.) + lc * band(abs(u), 1., .03) * .6 + uColA * ch * .08);
  }

  if (uGuide > 0.) {
    float q = d - vB.y;
    float f = fract((s + abs(q) * 1.1) / 5.);
    float ch = smoothstep(.5, .55, f) * (1. - smoothstep(.88, .93, f)) * (1. - edgeStep(.6, abs(q)));
    float a = smoothstep(150., 60., dist) * smoothstep(5., 12., dist);
    vec3 gc = mix(vec3(.1, .9, .5), vec3(1., .1, .04), smoothstep(-3., 7., uSpeed - vB.z));
    em += gc * ch * a * uGuide * .35;
  }

  /* wet reflection */
  float ndv = max(dot(N, V), 0.);
  float fres = .035 + .965 * pow(1. - ndv, 5.);
  vec3 refl;
  if (uReflOn > .5) {
    vec4 rp = uReflMat * vec4(vW, 1.);
    vec2 uv = rp.xy / rp.w + (bump * .5 + rip) * vec2(.07, .16);
    float lod = rough * 6.5, st = rough * .055 + .001;
    refl = textureLod(uRefl, uv, lod).rgb * .34
         + textureLod(uRefl, uv + vec2(0., st), lod).rgb * .22 + textureLod(uRefl, uv - vec2(0., st), lod).rgb * .22
         + textureLod(uRefl, uv + vec2(0., st * 2.2), lod).rgb * .11 + textureLod(uRefl, uv - vec2(0., st * 2.2), lod).rgb * .11;
  } else {
    vec3 R = reflect(-V, N);
    float rl = dot(R, L), ru = max(R.y, .015);
    float sg = rl >= 0. ? 1. : -1.;
    float tw = max((sg * uHW - d) / (abs(rl) < .002 ? .002 * sg : rl), 0.);
    float sp = .07 + rough * tw * .2;
    float hh = ru * tw;
    refl = (rl > 0. ? uColA : uColB) * exp(-pow((hh - ${WALL_H.toFixed(2)}) / sp, 2.)) * 2. * min(1., .16 / sp + .08);
    refl += mix(uSkyLow * .8 + uHaze * .22, uSkyHigh, smoothstep(0., .45, R.y));
    float tl = ${LAMP_H.toFixed(1)} / ru;
    float hs = s + dot(R, T) * tl, hd = d + rl * tl;
    float ls = 0.;
    for (int i = 0; i < 2; i++) {
      float sd = i == 0 ? 1. : -1.;
      vec2 q = vec2(mod(hs - (i == 0 ? 0. : ${LAMP_GAP / 2}.) + ${LAMP_GAP / 2}., ${LAMP_GAP}.) - ${LAMP_GAP / 2}., hd - sd * (uHW - ${LAMP_IN.toFixed(1)}));
      float w = 1.1 + rough * tl * .35;
      ls += exp(-dot(q, q) / (w * w)) / (w * .9);
    }
    refl += uLamp * ls * 1.2 * (1. - inTun);
  }

  vec3 solid = alb * lit * ao + refl * fres * mix(.62, 1.05, pud) * mix(.35, 1., ao) * (1. - kz * .6);
  vec3 light = (em * mix(.2, 1., ao) + glow * (alb * 4.5 + .015)) * (1. - .86 * uDay);
  gl_FragColor = vec4(fogged(solid, light, dist, vW.y), 1.);
}`;

/* ------------------------------------------------------------- track furniture */

const SIDE_VERT = /* glsl */ `
attribute vec4 aA, aB;
varying vec4 vA, vB;
varying vec3 vW, vN;
void main() {
  vA = aA; vB = aB; vN = normal; vW = position;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.);
}`;

const SIDE_FRAG = /* glsl */ `
${GLSL}
varying vec4 vA, vB;
varying vec3 vW, vN;
uniform float uHW, uLit;
uniform vec3 uBg[16], uFg[16];

float logo(vec2 q, float cell, vec2 dx, vec2 dy) {
  if (q.x < 0. || q.x > 1. || q.y < 0. || q.y > 1.) return 0.;
  vec2 o = vec2(mod(cell, 2.), 7. - floor(cell / 2.));
  return textureGrad(uBrands, (o + q) / vec2(2., 8.), dx / vec2(2., 8.), dy / vec2(2., 8.)).a;
}

void main() {
  int part = int(vA.w + .5);
  vec3 toCam = cameraPosition - vW;
  float dist = length(toCam);
  vec3 V = toCam / dist;
  vec3 N = normalize(vN);
  if (dot(N, V) < 0.) N = -N;
  float fres = pow(1. - max(dot(N, V), 0.), 4.);
  vec3 solid = vec3(0.), em = vec3(0.);
  vec3 amb = uSkyLow * (.52 + .42 * N.y) + vec3(.028, .03, .038);
  amb += vec3(1.35, 1.4, 1.5) * uDay * (.42 + .58 * max(dot(N, uSunDir), 0.));
  amb += uDusk * (vec3(.8, .52, .34) * (.45 + .55 * max(dot(N, uSunDir), 0.)) * 2.2 + vec3(.22, .18, .28));

  if (part <= ${PART.shell}) {
    float s = vA.x, d = vA.y, v = vA.z, side = sign(d), k = vB.x;
    vec3 sideCol = d > 0. ? uColA : uColB;
    vec3 lit = amb + uLamp * (lampPool(s, side * uHW, uHW) * 1.4 * (1. - vB.y) + vB.y * 0.8);
    float run = runner(s, 118., 92.);

    if (part == ${PART.board}) {
      float seam = band(mod(s, 4.2) - 2.1, 0., .02);
      solid = vec3(.055, .06, .07) * (1. - seam * .7) * lit;
      float bv = (v - .13) / .78;
      float inb = edgeStep(0., bv) * (1. - edgeStep(1., bv));
      float bi = min(floor(hash12(vec2(floor(s / 25.2), side * 3. + 11.)) * 12.), 11.);
      float su = side > 0. ? s : -s;
      vec2 q = vec2((mod(su, 4.2) - .4) / 3.4, (bv - .06) / .88);
      vec2 dx = vec2(dFdx(su) / 3.4, dFdx(bv) / .88), dy = vec2(dFdy(su) / 3.4, dFdy(bv) / .88);
      vec3 led = mix(uBg[int(bi)] * .5, uFg[int(bi)] * 1.25, logo(q, bi, dx, dy));
      float outer = smoothstep(.0055, .0085, -side * k);
      float x = (s + abs(bv - .5) * 1.4 - uTime * 10.) / 3.6;
      float fw = fwidth(x) + 1e-4;
      float tri = abs(fract(x) - .5) * 2.;
      led = mix(led, sideCol * mix(smoothstep(.5 - fw * 2., .5 + fw * 2., tri), .5, smoothstep(.2, .5, fw)) * .7, outer);
      vec2 px = vec2(s, v * ${WALL_H.toFixed(1)}) * 26.;
      float grid = mix(.72 + .5 * smoothstep(.5, .2, length(fract(px) - .5)), 1., smoothstep(.25, .6, max(fwidth(px.x), fwidth(px.y))));
      em = led * inb * grid * .38;
      em += sideCol * .1 * (1. - inb);
    } else if (part == ${PART.tube}) {
      float hot = 1. - abs(v - .5) * 1.1;
      float flick = .85 + .15 * texture2D(uNoise, vec2(s * .02, uTime * .8)).r;
      em = mix(sideCol, vec3(1.), .22 * hot + run * .5) * (.35 * hot * flick + run * 1.0);
    } else if (part == ${PART.deck}) {
      solid = vec3(.05, .054, .062) * lit * (1. - .5 * band(mod(s, 12.) - 6., 0., .06)) + uSkyLow * fres * .3;
      em = sideCol * band(v, .5, .035) * .7 * step(abs(N.y), .75);
    } else if (part == ${PART.chevron}) {
      float x = (s + abs(v - .5) * 3.4 - uTime * 13.) / 6.4;
      float fw = fwidth(x) + 1e-4;
      float tri = abs(fract(x) - .5) * 2.;
      float on = mix(smoothstep(.45 - fw * 2., .45 + fw * 2., tri), .55, smoothstep(.25, .6, fw));
      vec2 px = vec2(s, v * 1.5) * 16.;
      float grid = mix(.7 + .55 * smoothstep(.5, .2, length(fract(px) - .5)), 1., smoothstep(.25, .6, max(fwidth(px.x), fwidth(px.y))));
      solid = vec3(.02) * lit;
      em = (sideCol * on * .45 + sideCol * .03) * grid;
    } else if (part == ${PART.tunnel}) {
      float rib = band(mod(s, 9.) - 4.5, 0., .1);
      float pan = band(mod(s, 3.) - 1.5, 0., .02) + band(mod(v, 1.6) - .8, 0., .015);
      vec3 rc = mix(uColB, uColA, smoothstep(-3., 3., d));
      float near = exp(-abs(mod(s, 9.) - 4.5) * .8);
      solid = vec3(.05, .055, .065) * (1. - min(pan, 1.) * .6) * (uLamp * .5 + amb) + rc * near * .07;
      em = rc * rib * (0.7 + run * 1.2) + uLamp * band(abs(d), 2.6, .12) * step(mod(s, 9.), 6.8) * 1.1;
    } else {
      solid = vec3(.035, .038, .045) * amb + uSkyLow * fres * .25;
    }
  } else if (part == ${PART.crowd}) {
    /* people in rows: shoulders, head, some phones and light sticks */
    float v = vA.z;
    vec2 g = vec2(vA.x / .54, v / .92);
    float row = floor(g.y);
    g.x += hash11(row) * 3.;
    vec2 id = vec2(floor(g.x), row);
    float h = hash12(id), h2 = hash12(id + 31.7), h3 = hash12(id + 67.1);
    vec2 q = (fract(g) - vec2(.5 + (h - .5) * .24, 0.)) * vec2(.54, .92);
    float lod = smoothstep(.22, .6, max(fwidth(g.x), fwidth(g.y)));
    float soft = .02 + fwidth(g.x) * .25;
    vec2 bx = abs(q - vec2(0., .2 + h2 * .05)) - vec2(.1, .13);
    float torso = smoothstep(soft, -soft, length(max(bx, 0.)) - .09);
    float head = smoothstep(soft, -soft, length(q - vec2((h2 - .5) * .06, .53 + h2 * .06)) - .1);
    float seat = step(.1, h3);
    vec3 cloth = mix(vec3(.05, .055, .07) + h * .12, mix(uColA, uColB, step(.5, h2)) * .5 + .06, step(.7, h));
    vec3 skin = mix(vec3(.2, .13, .09), vec3(.5, .36, .28), h2);
    float shade = .55 + .45 * texture2D(uNoise, vec2(vA.x * .021, v * .06)).g;
    vec3 person = mix(cloth * torso, skin, head) * seat;
    vec3 c = mix(person + vec3(.012), vec3(.075, .075, .085) + (uColA + uColB) * .018, lod);
    solid = c * shade * (uLamp * .42 + amb) * smoothstep(-4., 9., v);
    float t = floor(uTime * 4. + h * 9.);
    em = vec3(1., .97, .92) * step(.9985, hash12(id + t * 13.7)) * mix(head, .12, lod) * 3.;
    vec2 st = q - vec2(sin(uTime * 2.6 + h * 6.3) * .13, .76);
    em += mix(uColA, uColB, step(.5, h)) * step(.88, h3) * mix(smoothstep(.05, .02, length(st * vec2(1., .45))) * 1.5, .02, lod);
  } else if (part == ${PART.roof}) {
    solid = vec3(.04, .043, .05) * amb + uSkyLow * fres * .3;
    em = uColA * band(vA.z, 0., .12) * 1.2;
  } else if (part == ${PART.lamp}) {
    em = uLamp * (1.5 * smoothstep(-.1, -.7, N.y) + .2);
  } else if (part == ${PART.trim}) {
    em = (vA.z < .5 ? uColA : vA.z < 1.5 ? uColB : uLamp) * .8;
  } else if (part == ${PART.sign}) {
    float cell = vA.z;
    float a = logo(vA.xy, cell, dFdx(vA.xy), dFdy(vA.xy));
    vec3 bg = uBg[int(cell + .5)], fg = uFg[int(cell + .5)];
    float scan = .92 + .08 * sin(vA.y * 60. - uTime * 6.);
    em = mix(bg * .45, fg * .85, a) * scan * vB.x;
  } else if (part == ${PART.startLight}) {
    float r = length(vA.xy - .5);
    float green = step(5.5, uLit);
    float on = green > .5 ? 1. : step(vA.z + .5, uLit);
    solid = vec3(.02);
    vec3 lcol = green > .5 ? vec3(.08, 2.5, .28) : vec3(2.4, .06, .03);
    em = mix(vec3(.05, .004, .004), lcol, on) * smoothstep(.5, .42, r);
  } else {
    vec3 L = normalize(vec3(.2, 1., .1));
    solid = vec3(.06, .065, .075) * (amb + uLamp * (.25 + .5 * max(dot(N, L), 0.))) + uSkyLow * fres * .4;
  }
  if (part != ${PART.sign} && part != ${PART.startLight}) em *= (1. - .86 * uDay);
  if (part == ${PART.board}) em *= (1. - .3 * uDay);
  gl_FragColor = vec4(fogged(solid, em, dist, vW.y), 1.);
}`;

/* ----------------------------------------------------------------------- build */

export interface GateTip { a: THREE.Vector3; b: THREE.Vector3; s: number }

export interface RoadUniforms {
  uMud: { value: number };
  uIce: { value: number };
  uRefl: { value: THREE.Texture | null };
  uReflMat: { value: THREE.Matrix4 };
  uReflOn: { value: number };
  uWet: { value: number };
  uGuide: { value: number };
  uSpeed: { value: number };
  uHead: { value: THREE.Vector4 };
  uHeadOn: { value: number };
  uCar: { value: THREE.Vector4[] };
  uCarInfo: { value: THREE.Vector4[] };
  uCarCol: { value: THREE.Color[] };
  uGridN: { value: number };
}

export interface TrackView {
  road: THREE.Mesh;
  side: THREE.Mesh;
  uniforms: RoadUniforms;
  /** Start lights showing, 0 to 5. */
  lit: { value: number };
  tips: GateTip[];
  dispose(): void;
}

function roadGeometry(t: Track) {
  const hw = t.hw;
  const cols = [-hw, -hw + 1.6, -hw * 0.62, -hw * 0.3, 0, hw * 0.3, hw * 0.62, hw - 1.6, hw];
  const m = cols.length, n = t.n;
  const pos = new Float32Array((n + 1) * m * 3), nor = new Float32Array(pos.length), tan = new Float32Array(pos.length);
  const a = new Float32Array((n + 1) * m * 4), b = new Float32Array(a.length);
  const T = new THREE.Vector3(), L = new THREE.Vector3(), U = new THREE.Vector3();
  let q = 0;
  for (let r = 0; r <= n; r++) {
    const i = r % n;
    T.set(t.tx[i], t.slope[i], t.tz[i]).normalize();
    L.set(t.tz[i], -Math.tan(t.bank[i]), -t.tx[i]);
    U.crossVectors(T, L).normalize();
    const tunnel = t.inTunnel(i * t.ds) ? 1 : 0;
    for (const d of cols) {
      pos.set([t.x[i] + L.x * d, t.y[i] + L.y * d, t.z[i] + L.z * d], q * 3);
      nor.set([U.x, U.y, U.z], q * 3);
      tan.set([T.x, T.y, T.z], q * 3);
      a.set([r * t.ds, d, 0, 0], q * 4);
      b.set([t.k[i], t.line[i], t.vref[i], tunnel], q * 4);
      q++;
    }
  }
  const idx = new Uint32Array(n * (m - 1) * 6);
  let w = 0;
  for (let r = 0; r < n; r++) {
    for (let j = 0; j < m - 1; j++) {
      const p = r * m + j;
      idx.set([p, p + m, p + 1, p + 1, p + m, p + m + 1], w);
      w += 6;
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('aT', new THREE.BufferAttribute(tan, 3));
  g.setAttribute('aA', new THREE.BufferAttribute(a, 4));
  g.setAttribute('aB', new THREE.BufferAttribute(b, 4));
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}

/** True when another stretch of road passes over this one. */
export function hasDeckAbove(t: Track, i: number) {
  for (let j = 0; j < t.n; j += 3) {
    const dy = t.y[j] - t.y[i];
    if (dy > 6 && Math.hypot(t.x[j] - t.x[i], t.z[j] - t.z[i]) < t.hw + 12) return true;
  }
  return false;
}

export function buildTrackView(t: Track, shared: Shared, asphalt: THREE.Texture, gridN: number): TrackView {
  const uniforms: RoadUniforms = {
    uMud: { value: t.def.mud ? 1 : 0 }, uIce: { value: t.def.biome === 'winter' ? 1 : 0 },
    uRefl: { value: null }, uReflMat: { value: new THREE.Matrix4() }, uReflOn: { value: 0 },
    uWet: { value: 0.22 }, uGuide: { value: 0 }, uSpeed: { value: 0 },
    uHead: { value: new THREE.Vector4(0, 0, 0, 1) }, uHeadOn: { value: 1 },
    uCar: { value: Array.from({ length: MAX_CARS }, () => new THREE.Vector4(1e5, 1e5, 0, 1)) },
    uCarInfo: { value: Array.from({ length: MAX_CARS }, () => new THREE.Vector4()) },
    uCarCol: { value: Array.from({ length: MAX_CARS }, () => new THREE.Color()) },
    uGridN: { value: gridN },
  };
  const lanes = Array.from({ length: 10 }, (_, i) => {
    const c = t.charge[i];
    return c ? new THREE.Vector4(c.s0, c.s1, c.d, 0) : new THREE.Vector4(-1, -1, 0, 0);
  });
  const roadMat = new THREE.ShaderMaterial({
    vertexShader: ROAD_VERT, fragmentShader: ROAD_FRAG,
    uniforms: withShared(shared, {
      ...uniforms, uAsphalt: { value: asphalt }, uHW: { value: t.hw }, uLen: { value: t.length },
      uLanes: { value: lanes }, uLaneN: { value: Math.min(10, t.charge.length) },
    } as Record<string, THREE.IUniform>),
  });
  const road = new THREE.Mesh(roadGeometry(t), roadMat);
  road.matrixAutoUpdate = false;

  const b = new Builder();
  const hw = t.hw, H = WALL_H;
  const pt = (d: number, h: number, nd: number, nh: number, v: number, part: number): Pt => ({ d, h, nd, nh, v, part });

  /* walls and the deck underneath */
  for (const s of [1, -1]) {
    b.sweep(t, 0, t.n, 1, [
      pt(s * hw, 0, -s, 0, 0, PART.board), pt(s * hw, H - 0.04, -s, 0, 1, PART.board),
      pt(s * hw, H - 0.04, -s, 0.3, 0, PART.tube), pt(s * (hw + 0.07), H + 0.09, -s * 0.6, 1, 0.5, PART.tube),
      pt(s * (hw + 0.2), H + 0.09, s * 0.4, 1, 1, PART.tube),
      pt(s * (hw + 0.2), H + 0.09, s, 0.3, 0, PART.deck), pt(s * (hw + 0.36), -0.3, s, 0.1, 1, PART.deck),
    ]);
    b.sweep(t, 0, t.n, 1, [
      pt(s * (hw + 0.36), -0.3, 0, 1, 0, PART.deck), pt(s * (hw + 2), -0.55, s * 0.3, 1, 0.2, PART.deck),
      pt(s * (hw + 2.1), -1.0, s, 0, 0.5, PART.deck), pt(s * (hw + 1.6), -1.5, s, -0.6, 0.9, PART.deck),
      pt(0, -2.3, 0, -1, 1, PART.deck),
    ]);
    /* tall arrow boards on the outside of tight corners */
    const outer = (i: number) => -s * t.k[mod(i, t.n)] > 0.0085 && !t.inTunnel(mod(i, t.n) * t.ds);
    for (let i = 0; i < t.n; i++) {
      if (!outer(i) || outer(i - 1)) continue;
      let j = i;
      while (outer(j) && j - i < t.n) j++;
      const from = i - 14, len = j - i + 14;
      if (len * t.ds < 30) continue;
      b.sweep(t, from, len, 1, [
        pt(s * (hw + 0.45), H + 0.35, -s, 0, 0, PART.chevron), pt(s * (hw + 0.6), H + 1.85, -s, 0.1, 1, PART.chevron),
      ]);
    }
  }

  const pose = makePose();
  const frame = (s: number) => {
    t.poseAt(s, pose);
    return new THREE.Matrix4().makeBasis(
      new THREE.Vector3(pose.nx, 0, pose.nz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(pose.tx, 0, pose.tz),
    ).setPosition(pose.x, pose.y, pose.z);
  };
  const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const idx = (s: number) => Math.floor(mod(s, t.length) / t.ds) % t.n;

  /* street lights */
  const lamps = Math.floor(t.length / (LAMP_GAP / 2));
  for (let q = 0; q < lamps; q++) {
    const s = q * (LAMP_GAP / 2), side = q % 2 === 0 ? 1 : -1;
    const i = idx(s);
    const f = s / t.length;
    if (t.def.tunnels.some(([a, c]) => f > a - 0.004 && f < c + 0.004) || hasDeckAbove(t, i)) continue;
    const m = frame(s);
    const y0 = -side * hw * Math.tan(t.bank[i]);
    const x = side * (hw + 0.9), tip = side * (hw - LAMP_IN);
    b.bar(m, v3(x, y0 - 0.6, 0), v3(x, y0 + LAMP_H - 1, 0), 0.22, 0.3, PART.metal);
    b.bar(m, v3(x, y0 + LAMP_H - 1, 0), v3(x - side * 1.1, LAMP_H + 0.12, 0), 0.16, 0.26, PART.metal);
    b.bar(m, v3(x - side * 1.1, LAMP_H + 0.12, 0), v3(tip - side * 1.2, LAMP_H + 0.12, 0), 0.12, 0.34, PART.metal);
    b.bar(m, v3(tip + side * 1.3, LAMP_H, 0), v3(tip - side * 1.2, LAMP_H, 0), 0.05, 0.26, PART.lamp);
    b.bar(m, v3(x - side * 0.14, y0 + 1.5, 0), v3(x - side * 0.14, y0 + LAMP_H - 1.4, 0), 0.05, 0.05, PART.trim, side > 0 ? 0 : 1);
  }

  /* sign facing oncoming cars (front) and the way back (rear) */
  const sign = (m: THREE.Matrix4, x: number, y: number, z: number, h: number, cell: number, back = false, power = 1) => {
    const w = h * 4, e = back ? 1 : -1;
    // Seen by a driver looking along +z, screen right is -x.
    const l = x + (w / 2) * (back ? -1 : 1), r = x - (w / 2) * (back ? -1 : 1);
    const c = [v3(l, y - h / 2, z), v3(r, y - h / 2, z), v3(r, y + h / 2, z), v3(l, y + h / 2, z)].map(p => p.applyMatrix4(m));
    b.quad(c, v3(0, 0, e).transformDirection(m), [[0, 0], [1, 0], [1, 1], [0, 1]], cell, PART.sign, [power, 0, 0, 0]);
  };

  /* start gantry */
  {
    const m = frame(3);
    const w = hw + 1.5;
    for (const s of [1, -1]) {
      b.bar(m, v3(s * w, -0.8, 0), v3(s * w, 9.4, 0), 0.7, 1.1, PART.metal);
      b.bar(m, v3(s * (w - 0.38), 1.6, -0.45), v3(s * (w - 0.38), 9, -0.45), 0.07, 0.07, PART.trim, s > 0 ? 0 : 1);
    }
    b.bar(m, v3(w, 8.1, 0), v3(-w, 8.1, 0), 2.3, 0.9, PART.metal);
    b.bar(m, v3(w, 9.35, -0.4), v3(-w, 9.35, -0.4), 0.08, 0.12, PART.trim, 2);
    b.bar(m, v3(w, 6.86, -0.4), v3(-w, 6.86, -0.4), 0.08, 0.12, PART.trim, 0);
    sign(m, 3.3, 8.1, -0.48, 1.6, CELL_TITLE, false, 1.5);
    sign(m, -3.3, 8.1, -0.48, 1.6, CELL_GP, false, 1.5);
    sign(m, hw - 1.4, 8.1, -0.48, 0.95, 0);
    sign(m, -hw + 1.4, 8.1, -0.48, 0.95, 4);
    sign(m, 0, 8.1, 0.48, 1.7, 1, true);
    for (let i = 0; i < 5; i++) {
      const x = 3.4 - i * 1.7;
      b.bar(m, v3(x, 5.15, -0.1), v3(x, 6.95, -0.1), 0.72, 0.4, PART.metal);
      for (let r = 0; r < 2; r++) {
        const y = 5.6 + r * 0.72, k = 0.31;
        const c = [v3(x + k, y - k, -0.32), v3(x - k, y - k, -0.32), v3(x - k, y + k, -0.32), v3(x + k, y + k, -0.32)].map(p => p.applyMatrix4(m));
        b.quad(c, v3(0, 0, -1).transformDirection(m), [[0, 0], [1, 0], [1, 1], [0, 1]], i, PART.startLight);
      }
    }
  }

  /* storm gates: leaning pylons with arcs between the tips */
  const tips: GateTip[] = [];
  let g = 2;
  for (const run of t.straights) {
    if (run.len < 85) continue;
    const spots = run.len > 400 ? [0.62, 0.86] : [0.5];
    for (const f of spots) {
      const s = mod(run.s + run.len * f, t.length), i = idx(s);
      const fromStart = Math.min(s, t.length - s);
      if (fromStart < 60 || t.inTunnel(s) || t.inTunnel(s + 25) || t.inTunnel(s - 25) || hasDeckAbove(t, i)) continue;
      const m = frame(s), w = hw + 1.1;
      for (const e of [1, -1]) {
        b.bar(m, v3(e * w, -0.8, 0), v3(e * (w + 1.9), 11.6, 1.2), 0.75, 1.5, PART.metal);
        b.bar(m, v3(e * (w - 0.36), 1.5, -0.6), v3(e * (w + 1.4), 11.2, 0.45), 0.09, 0.09, PART.trim, e > 0 ? 0 : 1);
        b.bar(m, v3(e * (w + 1.9), 11.6, 1.2), v3(e * (w + 1.5), 13, 1.2), 0.24, 0.24, PART.trim, 2);
      }
      b.bar(m, v3(w + 1.2, 9.1, 0.7), v3(-w - 1.2, 9.1, 0.7), 1.7, 0.7, PART.metal);
      const brand = (g * 5 + t.def.id * 3) % BRANDS.length;
      g++;
      sign(m, 0, 9.1, 0.32, 1.5, brand, false, 1.25);
      sign(m, hw - 1.6, 9.1, 0.32, 0.9, brand);
      sign(m, -hw + 1.6, 9.1, 0.32, 0.9, brand);
      b.bar(m, v3(w + 1.2, 8.2, 0.34), v3(-w - 1.2, 8.2, 0.34), 0.07, 0.07, PART.trim, g % 2);
      tips.push({ a: v3(w + 1.5, 13, 1.2).applyMatrix4(m), b: v3(-w - 1.5, 13, 1.2).applyMatrix4(m), s });
    }
  }

  /* covered sections */
  for (const [a, c] of t.def.tunnels) {
    const from = Math.floor(a * t.n), len = Math.floor((c - a) * t.n);
    const inner: [number, number][] = [
      [hw + 0.42, 1.1], [hw + 0.8, 4.2], [hw - 1.6, 7.2], [3.4, 8.3], [0, 8.4], [-3.4, 8.3], [-hw + 1.6, 7.2], [-hw - 0.8, 4.2], [-hw - 0.42, 1.1],
    ];
    let run = 0;
    b.sweep(t, from, len, 1, inner.map(([d, h], j) => {
      if (j) run += Math.hypot(d - inner[j - 1][0], h - inner[j - 1][1]);
      return pt(d, h, -d * 0.12, 4 - h, run, PART.tunnel);
    }));
    b.sweep(t, from, len, 1, inner.map(([d, h]) => pt(d * 1.09, h * 1.08 + 0.2, d * 0.2, h - 3, 0, PART.shell)));
    for (const e of [a, c]) {
      const m = frame(e * t.length);
      for (let j = 0; j < inner.length - 1; j++) {
        const [x0, y0] = inner[j], [x1, y1] = inner[j + 1];
        b.bar(m, v3(x0 * 1.04, y0 * 1.04, 0), v3(x1 * 1.04, y1 * 1.04, 0), 0.7, 0.9, PART.metal);
        b.bar(m, v3(x0, y0, e === a ? -0.5 : 0.5), v3(x1, y1, e === a ? -0.5 : 0.5), 0.12, 0.12, PART.trim, j < 4 ? 0 : 1);
      }
    }
  }

  /* grandstands along the start straight */
  for (const s of [1, -1]) {
    const from = Math.round(-105 / t.ds), len = Math.round(195 / t.ds);
    b.sweep(t, from, len, 1, [
      pt(s * (hw + 5), 1.2, -s, 1.6, 0, PART.crowd), pt(s * (hw + 24), 13.5, -s, 1.6, 22.6, PART.crowd),
      pt(s * (hw + 24), 13.5, -s, 0, 4, PART.shell), pt(s * (hw + 24.4), 20, -s, 0, 4, PART.shell),
      pt(s * (hw + 6), 19.2, 0, -1, 0, PART.roof), pt(s * (hw + 26), 20.6, 0, -1, 9, PART.roof),
      pt(s * (hw + 4.6), 1.2, -s, 0, 0, PART.shell), pt(s * (hw + 4.6), -14, -s, 0, 0, PART.shell),
    ]);
  }

  /* pillars down to the city */
  for (let s = 12; s < t.length; s += 42) {
    const i = idx(s);
    let clear = true;
    for (let j = 0; j < t.n && clear; j += 2) {
      if (t.y[i] - t.y[j] > 5 && Math.hypot(t.x[j] - t.x[i], t.z[j] - t.z[i]) < hw + 5) clear = false;
    }
    if (!clear) continue;
    const m = frame(s);
    b.bar(m, v3(0, -t.y[i], 0), v3(0, -2, 0), 2.6, 3.4, PART.metal);
    b.bar(m, v3(hw * 0.7, -1.7, 0), v3(-hw * 0.7, -1.7, 0), 1, 3.8, PART.metal);
  }

  /* storm spire */
  if (t.def.spire) {
    const [mx, z, r] = t.def.spire;
    const rings: [number, number, number, number][] = [];
    const levels = 11;
    for (let i = 0; i < levels; i++) {
      const f0 = i / levels, f1 = (i + 0.82) / levels;
      const rad = (f: number) => r * (0.32 + 0.68 * Math.pow(1 - f, 1.7)) * (1 - f * 0.55);
      rings.push([rad(f0), f0 * 300, PART.metal, 0], [rad(f1), f1 * 300, PART.metal, 0]);
      rings.push([rad(f1) + 0.5, f1 * 300, PART.trim, i % 2], [rad(f1) + 0.5, f1 * 300 + 0.9, PART.trim, i % 2]);
    }
    rings.push([3.2, 300, PART.metal, 0], [0.4, 352, PART.metal, 0]);
    b.lathe(-mx, 0, z, rings, 28);
  }

  const bg = Array.from({ length: 16 }, (_, i) => new THREE.Color(BRANDS[i]?.bg ?? '#05070c'));
  const fg = Array.from({ length: 16 }, (_, i) => new THREE.Color(BRANDS[i]?.fg ?? '#ffffff'));
  const lit = { value: 0 };
  const sideMat = new THREE.ShaderMaterial({
    vertexShader: SIDE_VERT, fragmentShader: SIDE_FRAG, side: THREE.DoubleSide,
    uniforms: withShared(shared, { uHW: { value: hw }, uLit: lit, uBg: { value: bg }, uFg: { value: fg } }),
  });
  const side = new THREE.Mesh(b.build(), sideMat);
  side.matrixAutoUpdate = false;

  return {
    road, side, uniforms, lit, tips,
    dispose() {
      road.geometry.dispose();
      side.geometry.dispose();
      roadMat.dispose();
      sideMat.dispose();
    },
  };
}
