import * as THREE from 'three';
import { resolveCarSpec, type CarCustom } from '../brands';
import { clamp, damp } from '../math';
import { brandCell, detailTexture, namePlateTexture, numberTexture } from '../render/textures';
import { LAMP_GAP, LAMP_H, LAMP_IN, WALL_H, type Shared } from '../render/shared';
import { AXLE, FLAP_HINGE, buildBody, buildDecals, buildWheel, flapDecal, type BodyShape, type Decals, type WheelShape } from './shape';
import { paintLivery } from './livery';

/** Where the car is on the road, so its paint can mirror the lamps and wall lights it passes. */
interface RoadLight {
  uTrkO: { value: THREE.Vector3 };
  uTrkT: { value: THREE.Vector3 };
  /** distance, offset, half width, daylight (0 in a tunnel) */
  uTrkS: { value: THREE.Vector4 };
}

const LIGHT_GLSL = /* glsl */ `
varying vec3 vNvW, vNvN;
uniform vec3 uTrkO, uTrkT, uLamp, uColA, uColB;
uniform vec4 uTrkS;
vec3 roadLight(vec3 alb, float rough, float metal, float coat) {
  if (uTrkS.w < 0.) return vec3(0.);
  vec3 N = normalize(vNvN), V = normalize(cameraPosition - vNvW);
  if (dot(N, V) < 0.) N = -N;
  vec3 T = uTrkT, L = vec3(T.z, 0., -T.x);
  vec3 rel = vNvW - uTrkO;
  float h = rel.y, s = uTrkS.x + dot(rel, T), d = uTrkS.y + dot(rel, L), hw = uTrkS.z;
  vec3 R = reflect(-V, N);
  float ru = R.y, rl = dot(R, L), rt = dot(R, T);
  vec3 dif = vec3(0.), spec = vec3(0.);
  for (int i = 0; i < 2; i++) {
    float side = i == 0 ? 1. : -1., off = i == 0 ? 0. : ${LAMP_GAP / 2}.;
    float ds = mod(s - off + ${LAMP_GAP / 2}., ${LAMP_GAP}.) - ${LAMP_GAP / 2}., lx = side * (hw - ${LAMP_IN.toFixed(1)});
    vec3 to = -T * ds + L * (lx - d) + vec3(0., ${LAMP_H.toFixed(1)} - h, 0.);
    float r2 = dot(to, to);
    dif += uLamp * max(dot(N, to) / sqrt(r2), 0.) * (${(LAMP_H * LAMP_H).toFixed(1)} / r2);
    if (ru > .03) {
      float t = (${LAMP_H.toFixed(1)} - h) / ru;
      vec2 q = vec2(mod(s + rt * t - off + ${LAMP_GAP / 2}., ${LAMP_GAP}.) - ${LAMP_GAP / 2}., d + rl * t - lx);
      float w = .3 + rough * t * .42, bx = max(abs(q.y) - 1.5, 0.);
      spec += uLamp * exp(-(bx * bx + q.x * q.x) / (w * w)) * 4. * min(1., .5 / w + .06) * step(t, 90.);
    }
  }
  if (abs(rl) > .04) {
    float sg = rl > 0. ? 1. : -1., t = max((sg * hw - d) / rl, 0.), hh = h + ru * t;
    float w = .06 + rough * t * .22;
    vec3 c = rl > 0. ? uColA : uColB;
    float dh = (hh - ${WALL_H.toFixed(2)}) / w;
    spec += c * exp(-dh * dh) * 2.8 * min(1., .16 / w + .05);
    spec += c * .22 * smoothstep(-.1, .25, hh) * smoothstep(1.3, 1., hh);
  }
  vec3 side = mix(uColB, uColA, .5 + .5 * dot(N, L));
  dif = dif * 1.5 * uTrkS.w + uLamp * (1. - uTrkS.w) * (.35 + .5 * max(N.y, 0.)) + side * .16 * (1. - abs(N.y) * .7);
  float f = pow(1. - max(dot(N, V), 0.), 5.);
  float k = coat * (.055 + .945 * f) + (1. - coat) * (.035 + .4 * f) * (1. - rough * .6);
  return (alb * (1. - metal * .7) * dif + spec * (vec3(k) + alb * metal * .5 * (1. - rough))) * mix(.3, .42, uTrkS.w);
}`;

const bodyVertex = /* glsl */ `
varying vec3 vNvW, vNvN, vPigment;
varying vec2 vUv;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.);
  vNvW = w.xyz;
  vNvN = (vec4(normalMatrix * normal, 0.) * viewMatrix).xyz;
  vUv = uv;
  vPigment = color;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

// One common layered paint shader for all of the cars. Sample the filtered
// environment once for the substrate and again for the thin lacquer layer.
const bodyFragment = /* glsl */ `
${LIGHT_GLSL}
varying vec3 vPigment;
varying vec2 vUv;
uniform samplerCube uProbe;
uniform sampler2D uDecal;
uniform vec3 uTint, uSkyLow, uSunDir, uFogColor;
uniform vec4 uFinish;
uniform float uDusk, uFogDensity, uDay;

vec3 radiance(vec3 d, float rough) {
  return textureLod(uProbe, d, rough * (2. - rough) * 6.).rgb;
}

void main() {
  vec4 texel = texture2D(uDecal, vUv);
  vec3 paint = texel.rgb * vPigment * uTint;
  vec3 n = normalize(vNvN);
  vec3 eye = cameraPosition - vNvW;
  vec3 v = normalize(eye);
  vec3 r = reflect(-v, n);
  float rough = uFinish.x, metal = uFinish.y, clear = uFinish.z, gain = uFinish.w;
  float edge = pow(1. - clamp(dot(n, v), 0., 1.), 5.);
  bool studio = uTrkS.w < 0.;
  vec3 key = studio ? vec3(-.49,.77,.41) : uSunDir;
  vec3 sky = studio ? vec3(.93,.96,1.) : mix(vec3(.29,.32,.44) + uSkyLow, vec3(.89,.61,.47), uDusk);
  vec3 direct = sky * (.14 + .26 * max(n.y,0.) + .47 * max(dot(key, n), 0.));
  direct += vec3(.24,.28,.35) * max(dot(n, vec3(.36,.5,-.78)), 0.);
  vec3 diffuse = (direct + radiance(n, 1.) * gain) * paint * (1. - metal * .69);
  vec3 f0 = mix(vec3(.036), paint, metal);
  vec3 specular = mix(f0, vec3(.93), edge) * radiance(r, rough) * (1. - .65 * rough) * gain;
  // The printed sidepod has a satin seal: fewer mirror highlights across
  // the illustration, without making the rest of the bodywork look flat.
  vec3 light = (diffuse + specular) * (1. - clear * (.04 + .35 * edge));
  if (clear > 0.) {
    light += radiance(r, .105) * clear * (.062 + .76 * edge) * gain;
  }
  if (!studio) light = light * (1. + 1.35 * uDay) + roadLight(paint, rough * (1. - .72 * clear), metal, clear) * (1. - .8 * uDay);

  vec3 point = vNvW - uTrkO;
  float side = abs(dot(point, vec3(uTrkT.z, 0., -uTrkT.x)));
  float z = dot(point, uTrkT);
  float under = (1. - smoothstep(.08,.25,point.y)) * (1. - smoothstep(1.15,1.88,abs(z)));
  float wheel = max(0., 1. - abs(abs(z) - 1.8) * 1.65) * smoothstep(.28,.58,side) * (1. - smoothstep(.64,.77,side));
  if (rough > .7 && rough < .8) {
    float shoulder = pow(max(0., dot(n,vec3(-.19,.82,.53))), 9.);
    light += (studio ? .017 : .014) + .046 * shoulder + .02 * max(0.,n.y);
  }
  light *= mix(.37, 1., smoothstep(.01,.4,point.y)) * (1. - .62 * under) * (1. - wheel * .6);
  if (!studio) light = mix(light, uFogColor, 1. - exp(-uFogDensity * uFogDensity * dot(eye, eye)));
  gl_FragColor = vec4(light, texel.a);
}`;

export interface CarAssets {
  hero: BodyShape;
  field: BodyShape;
  wheels: Record<'hero' | 'field', { front: WheelShape; rear: WheelShape }>;
  decals: Decals;
  flapDecal: THREE.BufferGeometry;
  brands: THREE.Texture;
  tyre: THREE.Texture;
  carbon: THREE.Texture;
  slick: THREE.Texture;
  hub: THREE.Texture;
  shared: Shared;
  white: THREE.Texture;
  env: { value: THREE.CubeTexture | null };
  aniso: number;
}

export function buildCarAssets(shared: Shared, brands: THREE.Texture, tyre: THREE.Texture, aniso: number): CarAssets {
  const set = (q: number) => ({ front: buildWheel(AXLE.frontW, q), rear: buildWheel(AXLE.rearW, q) });
  const white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  white.needsUpdate = true;
  return {
    white, env: { value: null },
    hero: buildBody(1), field: buildBody(0.5),
    wheels: { hero: set(1), field: set(0.45) },
    decals: buildDecals(), flapDecal: flapDecal(),
    brands, tyre, shared, aniso,
    carbon: detailTexture('carbon', aniso), slick: detailTexture('slick', aniso), hub: detailTexture('hub', aniso),
  };
}

interface Wheel { steer: THREE.Group; spin: THREE.Group; front: boolean }

/** What the model needs to know each frame. */
export interface CarView {
  x: number; y: number; z: number; th: number; slope: number; bank: number; rel: number;
  vf: number; steer: number; ax: number; ay: number; brake: number; boosting: boolean; heat: number; rpm: number; gear: number;
  s: number; d: number;
}

const X = new THREE.Vector3(), Y = new THREE.Vector3(), Z = new THREE.Vector3(), M = new THREE.Matrix4();
const T3 = new THREE.Vector3(), L3 = new THREE.Vector3();

export class CarModel {
  readonly group = new THREE.Group();
  readonly glow: THREE.Color;
  /** Rear wing tips in world space, for light trails. */
  readonly tips = [new THREE.Vector3(), new THREE.Vector3()];
  private body = new THREE.Group();
  private wheels: Wheel[] = [];
  private flap = new THREE.Group();
  private head = new THREE.Group();
  private wheel = new THREE.Group();
  private light: RoadLight = {
    uTrkO: { value: new THREE.Vector3() }, uTrkT: { value: new THREE.Vector3(0, 0, 1) }, uTrkS: { value: new THREE.Vector4(0, 0, 11, 1) },
  };
  private tail = new THREE.MeshBasicMaterial({ color: 0xff0000 });
  private ring: THREE.MeshBasicMaterial;
  private disc = new THREE.MeshBasicMaterial({ color: 0 });
  private flame: THREE.Mesh;
  private flameFor = 0;
  private trash: { dispose(): void }[] = [];
  private pitch = 0;
  private roll = 0;
  private spin = 0;
  private open = 0;
  private time = Math.random() * 10;
  private fine: THREE.Object3D[] = [];
  private screen: THREE.MeshBasicMaterial;
  private dashboard?: THREE.CanvasTexture;
  private lastDisplay = '';
  private kick = { time: 1, lateral: 0, longitudinal: 0 };

  constructor(a: CarAssets, spec: number | CarCustom, number: number, kind: 'hero' | 'field', fallbackName = '') {
    const resolved = resolveCarSpec(spec, number, fallbackName);
    const { team } = resolved;
    number = resolved.number;
    this.glow = new THREE.Color(team.glow);
    const shape = a[kind], keep = <T extends { dispose(): void }>(x: T) => (this.trash.push(x), x);
    const { uLamp, uColA, uColB, uSkyLow, uSunDir, uDusk, uFogColor, uFogDensity, uDay } = a.shared;
    const finish = (tex: THREE.Texture, color: string, rough: number, metal: number, coat: number, env: number, decal = false) =>
      keep(new THREE.ShaderMaterial({
        uniforms: {
          ...this.light, uLamp, uColA, uColB, uSkyLow, uSunDir, uDusk, uFogColor, uFogDensity, uDay,
          uProbe: a.env, uTint: { value: new THREE.Color(color) }, uDecal: { value: tex },
          uFinish: { value: new THREE.Vector4(rough, metal, coat, env) },
        },
        vertexColors: true, vertexShader: bodyVertex, fragmentShader: bodyFragment,
        transparent: decal, depthWrite: !decal, polygonOffset: decal, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      }));
    const solid = (color: string, rough: number, metal = .1) => finish(a.white, color, rough, metal, 0, .64);
    const paint = finish(keep(paintLivery(team, kind === 'hero' ? 2048 : 1024, a.aniso)), '#ffffff', .275, .36, .7, .83);
    const carbon = finish(a.carbon, '#ffffff', .44, .25, .32, .44);
    const dark = solid('#060709', .86);
    const metal = solid('#999fa9', .29, .87);
    const rubber = finish(a.slick, '#eaecf0', .73, .05, 0, .4);
    const hub = finish(a.hub, '#ffffff', .38, .65, .22, .75);
    const visor = finish(a.white, '#151b22', .14, .79, .8, .86);
    const map = { paint, carbon, dark, metal, visor };

    this.group.add(this.body);
    for (const k of Object.keys(shape.parts) as (keyof typeof map)[]) {
      const geo = shape.parts[k];
      if (geo) this.body.add(new THREE.Mesh(geo, map[k]));
    }

    /* sponsors */
    const sticker = (tex: THREE.Texture, color: string) => finish(tex, color, .46, .07, .14, .61, true);
    const ink = sticker(a.brands, '#ffffff');
    const src = a.decals.geometry;
    const decals = keep(src.clone());
    const uv = Float32Array.from(src.attributes.uv.array as Float32Array);
    const inks = new THREE.BufferAttribute(new Float32Array(src.attributes.position.count * 3), 3);
    const pigment = new THREE.Color();
    for (const p of a.decals.patches) {
      const [u0, v0, u1, v1] = brandCell(team.sponsors[p.slot]);
      pigment.set(team.ink);
      for (let i = p.from; i < p.from + p.count; i++) {
        inks.setXYZ(i, pigment.r, pigment.g, pigment.b);
        uv[i * 2] = u0 + (u1 - u0) * uv[i * 2];
        uv[i * 2 + 1] = v0 + (v1 - v0) * uv[i * 2 + 1];
      }
    }
    decals.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    decals.setAttribute('color', inks);
    const stickers = new THREE.Mesh(decals, ink);
    stickers.renderOrder = 1;
    this.body.add(stickers);
    const num = new THREE.Mesh(a.decals.numbers, sticker(keep(numberTexture(number, '#ffffff', a.aniso)), team.ink));
    num.renderOrder = 1;
    this.body.add(num);
    this.fine.push(num);
    if (resolved.carName) {
      const plateMat = sticker(keep(namePlateTexture(resolved.carName, number, team.accent, a.aniso)), '#ffffff');
      const plates = new THREE.Mesh(a.decals.namePlates, plateMat);
      plates.renderOrder = 2;
      this.body.add(plates);
      this.fine.push(plates);
    }

    /* rear flap */
    this.flap.position.set(...FLAP_HINGE);
    this.flap.add(new THREE.Mesh(shape.flap, paint));
    const fd = keep(a.flapDecal.clone());
    {
      const [u0, v0, u1, v1] = brandCell(team.sponsors[3]);
      const f = fd.attributes.uv;
      for (let i = 0; i < f.count; i++) f.setXY(i, u0 + (u1 - u0) * f.getX(i), v0 + (v1 - v0) * f.getY(i));
    }
    // Lit panel, so the sponsor stays readable from the chase camera.
    const flapLogo = new THREE.Mesh(fd, keep(new THREE.MeshBasicMaterial({
      map: a.brands,
      color: new THREE.Color(.65, .67, .7), transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    })));
    flapLogo.renderOrder = 1;
    this.flap.add(flapLogo);
    this.body.add(this.flap);

    /* driver */
    this.head.position.set(0, .782, -.055);
    this.head.add(new THREE.Mesh(shape.helmet, paint), new THREE.Mesh(shape.helmetBand, paint), new THREE.Mesh(shape.visor, visor));
    this.body.add(this.head);
    this.wheel.position.set(0, .66, .42);
    this.wheel.rotation.x = 0.42;
    const grip = keep(new THREE.BoxGeometry(.281, .158, .036));
    this.screen = keep(new THREE.MeshBasicMaterial({ color: 0x506573 }));
    const face = keep(new THREE.PlaneGeometry(.123,.072));
    if (kind === 'hero') {
      const lcd = document.createElement('canvas');
      lcd.width = 256; lcd.height = 144;
      this.dashboard = keep(new THREE.CanvasTexture(lcd));
      this.dashboard.colorSpace = THREE.SRGBColorSpace;
      this.dashboard.generateMipmaps = false;
      this.dashboard.minFilter = THREE.LinearFilter;
    }
    const plateMesh = new THREE.Mesh(face, this.dashboard ? keep(new THREE.MeshBasicMaterial({ map: this.dashboard })) : this.screen);
    plateMesh.position.set(0, .012, -.019);
    plateMesh.rotation.y = Math.PI;
    const hand = keep(new THREE.SphereGeometry(0.045, 10, 8));
    const cuff = keep(new THREE.CylinderGeometry(0.038, 0.045, 0.09, 10));
    const gloveTrim = solid(team.accent, .6);
    for (const s of [1, -1]) {
      const h = new THREE.Mesh(hand, dark);
      h.position.set(s * 0.132, 0, -0.01);
      h.scale.set(0.8, 1.25, 1.1);
      this.wheel.add(h);
      const t = new THREE.Mesh(hand, gloveTrim);
      t.position.set(s * 0.132, 0.028, -0.012);
      t.scale.set(0.55, 0.5, 0.7);
      this.wheel.add(t);
      const arm = new THREE.Mesh(cuff, dark);
      arm.position.set(s * 0.132, -0.1, 0.055);
      arm.rotation.x = 1.05;
      this.wheel.add(arm);
    }
    const rimPart = new THREE.Group();
    rimPart.add(new THREE.Mesh(grip, carbon), plateMesh);
    if (kind === 'hero') {
      const button = keep(new THREE.CylinderGeometry(.009, .011, .008, 12).rotateX(Math.PI / 2));
      const led = keep(new THREE.BoxGeometry(.009, .006, .004));
      for (let i = 0; i < 12; i++) {
        const lamp = new THREE.Mesh(led, i < 6 ? this.screen : i > 9 ? metal : gloveTrim);
        lamp.position.set((i - 5.5) * .012, .063, -.019);
        rimPart.add(lamp);
      }
      for (const side of [1,-1]) for (let i = 0; i < 3; i++) {
        const dial = new THREE.Mesh(button, i === 1 ? metal : gloveTrim);
        dial.position.set(side * .088, .04 - i * .03, -.021);
        rimPart.add(dial);
      }
    }
    this.wheel.add(rimPart);
    this.body.add(this.wheel);
    this.fine.push(this.wheel);

    /* Rear lights */
    keep(this.tail);
    const lamp = keep(new THREE.BoxGeometry(0.075, 0.1, 0.012));
    const l0 = new THREE.Mesh(lamp, this.tail);
    l0.position.set(0, 0.335, -2.657);
    this.body.add(l0);
    const strip = keep(new THREE.BoxGeometry(0.016, 0.3, 0.012));
    for (const s of [1, -1]) {
      const l = new THREE.Mesh(strip, this.tail);
      l.position.set(s * 0.5, 0.76, -2.766);
      l.rotation.x = 0.03;
      this.body.add(l);
    }
    this.flame = new THREE.Mesh(
      keep(new THREE.ConeGeometry(0.05, 0.55, 10, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.27)),
      keep(new THREE.MeshBasicMaterial({ color: new THREE.Color(.85, .42, .19), opacity: .8, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide })),
    );
    this.flame.position.set(0, 0.435, -2.68);
    this.flame.visible = false;
    this.body.add(this.flame);

    /* wheels */
    this.ring = keep(new THREE.MeshBasicMaterial({ color: this.glow.clone() }));
    keep(this.disc);
    const wallMat = finish(a.tyre, '#ffffff', .7, .09, 0, .65, true);
    const nutMat = solid(team.accent, .31, .58);
    for (const [z, x, front] of [[AXLE.front, AXLE.frontX, true], [AXLE.front, -AXLE.frontX, true], [AXLE.rear, AXLE.rearX, false], [AXLE.rear, -AXLE.rearX, false]] as [number, number, boolean][]) {
      const w = a.wheels[kind][front ? 'front' : 'rear'];
      const steer = new THREE.Group(), side = new THREE.Group(), spin = new THREE.Group();
      steer.position.set(x, AXLE.radius, z);
      if (x < 0) side.rotation.y = Math.PI;
      const cover = new THREE.Mesh(w.cover, hub);
      const wall = new THREE.Mesh(w.wall, wallMat);
      wall.renderOrder = 1;
      spin.add(new THREE.Mesh(w.tyre, rubber), new THREE.Mesh(w.rim, carbon), cover, wall, new THREE.Mesh(w.nut, nutMat));
      side.add(spin, new THREE.Mesh(w.ring, this.ring), new THREE.Mesh(w.disc, this.disc));
      steer.add(side);
      this.group.add(steer);
      this.wheels.push({ steer, spin, front });
    }
    this.group.matrixAutoUpdate = false;
  }

  /** Show or hide the driver's own helmet (hidden from on-board cameras). */
  set onboard(v: boolean) { this.head.visible = !v; }

  shiftFlame() { this.flameFor = 0.07 + Math.random() * 0.05; }

  reset() {
    this.flameFor = this.open = this.pitch = this.roll = this.spin = 0;
    this.kick.time = 1;
    this.onboard = false;
    this.lastDisplay = '';
  }

  private telemetry(car: CarView) {
    if (!this.dashboard || (this.head.visible && this.lastDisplay)) return;
    const speed = Math.round(Math.abs(car.vf) * 3.6);
    const gear = car.vf < -.5 ? 'R' : speed < 1 ? 'N' : String(car.gear);
    const key = `${speed}/${gear}`;
    if (key === this.lastDisplay) return;
    this.lastDisplay = key;
    const g = (this.dashboard.image as HTMLCanvasElement).getContext('2d')!;
    g.fillStyle = '#101623'; g.fillRect(0, 0, 256, 144);
    g.fillStyle = '#ffbb28'; g.fillRect(0, 0, 256, 7);
    g.fillStyle = '#303d4a'; g.fillRect(97, 20, 4, 110);
    g.textAlign = 'center';
    g.fillStyle = '#edf5fc'; g.font = '700 106px Saira'; g.fillText(gear, 49, 113);
    g.font = '700 70px Saira'; g.fillText(String(speed), 178, 85);
    g.font = '600 34px Saira'; g.fillStyle = '#ffbe30'; g.fillText('KM/H', 178, 124);
    this.dashboard.needsUpdate = true;
  }

  deflect(lateral: number, longitudinal: number) {
    this.kick.time = 0;
    this.kick.lateral = lateral;
    this.kick.longitudinal = longitudinal;
  }

  update(dt: number, c: CarView, hw: number, tunnel: boolean, far: number, studio = false) {
    this.time += dt;
    /* sit on the road: up from slope and bank, forward from heading */
    const tr = c.th - c.rel;
    T3.set(Math.sin(tr), c.slope, Math.cos(tr)).normalize();
    L3.set(Math.cos(tr), -Math.tan(c.bank), -Math.sin(tr));
    Y.crossVectors(T3, L3).normalize();
    Z.copy(T3).multiplyScalar(Math.cos(c.rel)).addScaledVector(L3, Math.sin(c.rel)).normalize();
    X.crossVectors(Y, Z).normalize();
    Z.crossVectors(X, Y);
    M.makeBasis(X, Y, Z).setPosition(c.x, c.y + (studio ? .002 : .012), c.z);
    this.group.matrix.copy(M);
    this.group.matrixWorldNeedsUpdate = true;

    const v = Math.abs(c.vf);
    this.pitch = damp(this.pitch, clamp(-c.ax * 0.0007, -0.012, 0.022), 9, dt);
    this.roll = damp(this.roll, clamp(c.ay * 0.0006, -0.028, 0.028), 8, dt);
    const buzz = Math.min(1, v / 70) * 0.0022;
    this.body.position.y = Math.sin(this.time * 61) * buzz + Math.sin(this.time * 97) * buzz * 0.6 - Math.min(1, v / 80) * 0.012;
    const kick = this.kick;
    kick.time += dt;
    const response = kick.time > .5 ? 0 : Math.sin(kick.time * 38) * Math.exp(-kick.time * 13);
    this.body.rotation.set(this.pitch + .021 * kick.longitudinal * response + Math.sin(this.time * 43) * buzz * .3,
      0, this.roll - .044 * kick.lateral * response);

    this.spin = (this.spin + (c.vf / AXLE.radius) * dt) % (Math.PI * 2);
    for (const w of this.wheels) {
      const mirrored = w.steer.position.x < 0;
      w.spin.rotation.x = mirrored ? -this.spin : this.spin;
      if (w.front) w.steer.rotation.y = c.steer * 0.3;
    }
    this.wheel.rotation.z = -c.steer * 1.7;
    this.head.rotation.set(clamp(-c.ax * 0.004, -0.06, 0.16), c.steer * 0.22, clamp(-c.ay * 0.004, -0.2, 0.2));

    this.open = damp(this.open, c.boosting ? 1 : 0, 14, dt);
    this.flap.rotation.x = this.open * 0.62;

    const b = c.brake > .1 ? 1.65 : .34;
    this.tail.color.setRGB(b, b * 0.03, b * 0.02);
    const g = (studio ? .58 : .22) + this.open * .48;
    this.ring.color.copy(this.glow).multiplyScalar(g);
    const h = c.heat * c.heat;
    this.disc.color.setRGB(.02 + h * .75, .01 + h * .10, h * .025);
    this.screen.color.setRGB(c.rpm > 11400 ? .44 : .035, .12, .19);
    this.telemetry(c);

    this.flameFor -= dt;
    this.flame.visible = !studio && (this.flameFor > 0 || c.boosting);
    if (this.flame.visible) {
      const k = c.boosting ? .73 : .45;
      this.flame.scale.set(k * (0.7 + Math.random() * 0.5), k * (0.7 + Math.random() * 0.5), k * (0.5 + Math.random() * 0.9));
    }
    for (const o of this.fine) o.visible = far < 45;

    this.light.uTrkO.value.set(c.x, c.y, c.z);
    this.light.uTrkT.value.set(Math.sin(tr), 0, Math.cos(tr));
    this.light.uTrkS.value.set(c.s, c.d, hw, studio ? -1 : tunnel ? 0 : 1);

    this.tips[0].set(0.5, 0.94, -2.74).applyMatrix4(M);
    this.tips[1].set(-0.5, 0.94, -2.74).applyMatrix4(M);
  }

  dispose() {
    this.trash.forEach(t => t.dispose());
    this.group.removeFromParent();
  }
}
