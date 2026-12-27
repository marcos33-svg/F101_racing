import * as THREE from 'three';
import { GLSL, withShared, type Shared } from '../render/shared';

const SKY_FRAG = /* glsl */ `
${GLSL}
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  float y = max(d.y, 0.);
  vec2 uv = d.xz / (y + .17);
  float n1 = texture2D(uNoise, uv * .043 + uTime * .0016).r;
  float n2 = texture2D(uNoise, uv * .105 - uTime * .0029).g;
  float n3 = texture2D(uNoise, uv * .29 + uTime * .0041).r;
  float cl = n1 * .48 + n2 * .32 + n3 * .2;
  float dens = smoothstep(.36, .66, cl);
  vec3 low = mix(uSkyLow, vec3(.5, .17, .07), uDusk), high = mix(uSkyHigh, vec3(.1, .07, .2), uDusk);
  vec3 c = mix(low, high, pow(smoothstep(0., .6, y), .55)) * (mix(.4, .55, uDusk) + mix(1.3, 1.8, uDusk) * dens);
  c += uHaze * dens * (.1 + .14 * n3) * exp(-y * 1.5);
  c += uHaze * .13 * exp(-y * 6.) * (.45 + .8 * n1);
  c += mix(uWarm, vec3(1., .5, .18), .5) * dens * uDusk * exp(-y * 2.2) * .8;
  float sun = max(dot(d, uSunDir), 0.);
  c += vec3(1., .42, .13) * (pow(sun, 900.) * 5. + pow(sun, 24.) * .7 + pow(sun, 4.) * .3) * uDusk;
  c = mix(c, fogTint(0.), exp(-y * 16.));
  if (uDay > 0.) {
    vec3 daySky = mix(vec3(.46, .85, 1.38), vec3(.14, .46, 1.38), pow(smoothstep(0., .85, y), .62));
    daySky = mix(daySky, vec3(1.5, 1.6, 1.75), smoothstep(.52, .9, dens) * .7);
    float dsun = max(dot(d, uSunDir), 0.);
    daySky += vec3(3., 2.8, 2.4) * (pow(dsun, 650.) * 3. + pow(dsun, 30.) * .16);
    daySky = mix(daySky, uFogColor * 1.32, exp(-y * 24.));
    c = mix(c, daySky, uDay);
  }
  gl_FragColor = vec4(c, 1.);
}`;

export function buildSky(shared: Shared) {
  const geo = new THREE.SphereGeometry(1, 40, 20);
  const mat = new THREE.ShaderMaterial({
    vertexShader: `varying vec3 vDir;
      void main() {
        vDir = position;
        vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.);
        gl_Position = p.xyww;
      }`,
    fragmentShader: SKY_FRAG,
    uniforms: withShared(shared),
    side: THREE.BackSide,
    depthWrite: false,
  });
  mat.depthFunc = THREE.LessEqualDepth;
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  return mesh;
}
