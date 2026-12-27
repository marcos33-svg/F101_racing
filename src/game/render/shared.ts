import * as THREE from 'three';
import type { Theme } from '../levels';

export type Quality = 'low' | 'medium' | 'high' | 'ultra';

/** Uniforms used by every custom material, updated once per frame. */
export function createShared(noise: THREE.Texture, brands: THREE.Texture) {
  return {
    uTime: { value: 0 },
    uFogColor: { value: new THREE.Color() },
    uFogDensity: { value: 0.0017 },
    uColA: { value: new THREE.Color() },
    uColB: { value: new THREE.Color() },
    uSkyLow: { value: new THREE.Color() },
    uSkyHigh: { value: new THREE.Color() },
    uHaze: { value: new THREE.Color() },
    uLamp: { value: new THREE.Color() },
    uDusk: { value: 0 },
    uDay: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, -1, 0) },
    uWarm: { value: new THREE.Color() },
    uCool: { value: new THREE.Color() },
    uNoise: { value: noise },
    uBrands: { value: brands },
  };
}
export type Shared = ReturnType<typeof createShared>;

export function applyTheme(s: Shared, t: Theme, dusk = 0, sunDir?: [number, number, number]) {
  s.uFogColor.value.set(t.fog);
  s.uColA.value.set(t.a);
  s.uColB.value.set(t.b);
  s.uSkyLow.value.set(t.skyLow);
  s.uSkyHigh.value.set(t.skyHigh);
  s.uHaze.value.set(t.haze);
  s.uLamp.value.set(t.lamp);
  s.uDusk.value = dusk;
  s.uSunDir.value.set(...(sunDir ?? [-.5, 1, .2] as const)).normalize();
  s.uWarm.value.set(t.winWarm);
  s.uCool.value.set(t.winCool);
}

/** Distance between street lights on one side of the road. */
export const LAMP_GAP = 36;
export const LAMP_H = 8.4;
/** How far in from the wall the lamp hangs. */
export const LAMP_IN = 2.2;
export const WALL_H = 1.2;

export const GLSL = /* glsl */ `
precision highp float;
uniform float uTime, uFogDensity;
uniform vec3 uFogColor, uColA, uColB, uSkyLow, uSkyHigh, uHaze, uLamp, uWarm, uCool;
uniform float uDusk, uDay;
uniform vec3 uSunDir;
uniform sampler2D uNoise, uBrands;
const float PI = 3.14159265;

float hash11(float p) { p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
float hash12(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }

/* A band of half-width w around c. Stays at least a pixel wide and dims instead of shimmering. */
float band(float x, float c, float w) {
  float fw = fwidth(x) + 1e-5;
  float hw = max(w, fw * .8);
  return smoothstep(hw + fw * .6, hw - fw * .6, abs(x - c)) * (w / hw);
}
float edgeStep(float e, float x) { float fw = fwidth(x) + 1e-5; return smoothstep(e - fw * .7, e + fw * .7, x); }

float fogAmount(float dist) { float q = dist * uFogDensity; return 1. - exp(-q * q); }
vec3 fogTint(float h) {
  return uFogColor + uHaze * .1 * exp(-max(h, 0.) * .022);
}
/* Solid colour fades fully, light sources punch through a little. */
vec3 fogged(vec3 solid, vec3 light, float dist, float h) {
  float f = fogAmount(dist);
  return mix(solid, fogTint(h), f) + light * (1. - f * .82);
}

/* Street lights and wall strips as seen by a point beside the road. x = distance along, y = offset. */
float lampPool(float s, float d, float hw) {
  float a = 0.;
  for (int i = 0; i < 2; i++) {
    float side = i == 0 ? 1. : -1.;
    float ds = mod(s - (i == 0 ? 0. : ${LAMP_GAP / 2}.) + ${LAMP_GAP / 2}., ${LAMP_GAP}.) - ${LAMP_GAP / 2}.;
    float dl = d - side * (hw - ${LAMP_IN.toFixed(1)});
    float r2 = ds * ds * .8 + dl * dl + ${(LAMP_H * LAMP_H).toFixed(1)};
    float q = ${(LAMP_H * LAMP_H).toFixed(1)} / r2;
    a += q * q;
  }
  return a;
}
/* Comet that runs along the light strips. */
float runner(float s, float speed, float gap) {
  float p = fract((s - uTime * speed) / gap);
  return pow(p, 22.);
}
`;

export const FOG_OUT = /* glsl */ `
  #include <colorspace_fragment>
`;

/** Uniform bundle for a ShaderMaterial: shared values by reference plus its own. */
export const withShared = <T extends Record<string, THREE.IUniform>>(s: Shared, own?: T) =>
  ({ ...s, ...(own ?? {}) }) as Shared & T;
