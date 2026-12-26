import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import bay from '../../assets/pit-bay.jpg';
import { buildEnv } from './env';
import { Reflection } from './Reflection';
import { clamp } from '../math';

const UP = new THREE.Vector3(0, 1, 0);
const ORIGIN = new THREE.Vector3();

const fragment = /* glsl */ `
varying vec2 vUv;
varying vec3 ray;
uniform vec3 uEye;
uniform mat4 uMirror;
uniform vec2 uYaw, uCrop;
uniform sampler2D uFloor, uCar, uReflection;
uniform float uReflect, uHeight;

float softBox(vec2 p, vec2 b, float blur) {
  vec2 v = max(abs(p) - b, 0.);
  return exp(-dot(v, v) / (blur * blur));
}
vec3 film(vec3 c) {
  vec3 x = max(vec3(0.), c * .76 - .002);
  return clamp(x * (2.2 * x + .12) / (x * (2.13 * x + .75) + .21), 0., 1.);
}
void main() {
  vec2 uv = (vUv - vec2(.5, uHeight)) * uCrop + vec2(.5, .387);
  uv.y = max(uv.y, vUv.y * .4);
  vec3 bg = texture2D(uFloor, uv).rgb;
  bg *= .82 - .34 * smoothstep(.74, 1., vUv.y) - .55 * (1. - smoothstep(0., .36, vUv.y));
  if (ray.y < -.001) {
    vec3 p = uEye - ray * (uEye.y / ray.y);
    vec2 q = vec2(p.x * uYaw.y - p.z * uYaw.x, dot(p.xz, uYaw));
    vec2 axle = vec2(abs(q.x) - (q.y > 0. ? .845 : .798), q.y - (q.y > 0. ? 1.85 : -1.75));
    vec2 wing = q - vec2(0., 2.54);
    float ambient = .72 * softBox(q, vec2(.64, 2.05), .84);
    float chassis = .91 * softBox(q + vec2(0., .25), vec2(.57, 1.22), .43);
    float contact = max(.96 * softBox(axle, vec2(.14, .105), .085), .87 * softBox(axle, vec2(.135,.14), .32));
    contact = max(contact, .78 * softBox(wing, vec2(.89,.19), .24));
    contact = max(contact, .68 * softBox(q, vec2(.18, 2.42), .42));
    float shade = (1. - ambient) * (1. - max(chassis, contact));
    if (uReflect > .5 && abs(q.x) < 6. && abs(q.y) < 8.) {
      vec4 r = uMirror * vec4(p, 1.);
      vec2 rc = r.xy / r.w;
      float spread = smoothstep(.0, 2.8, max(abs(q.x) - .7, abs(q.y) - 2.2)) * .017;
      float lod = 1.6 + spread * 109.;
      vec4 mirror = .48 * textureLod(uReflection, rc, lod)
        + .26 * textureLod(uReflection, rc + vec2(0., spread), lod)
        + .26 * textureLod(uReflection, rc - vec2(0., spread), lod);
      bg = bg * (1. - .48 * mirror.a) + .094 * film(mirror.rgb);
    }
    bg *= shade;
  }
  vec4 surface = texture2D(uCar, vUv);
  vec3 body = film(surface.rgb / max(.03, surface.a));
  gl_FragColor = vec4(mix(bg, body, surface.a), 1.);
  #include <colorspace_fragment>
}`;

export class Showroom {
  readonly scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(35, 1, .1, 50);
  private mirror = new Reflection();
  readonly probe: THREE.CubeTexture;
  private frame = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  private backdrop = new THREE.Texture();
  private uniforms = {
    uCar: { value: this.frame.texture },
    uFloor: { value: this.backdrop },
    uEye: { value: this.camera.position },
    uMirror: { value: this.mirror.matrix },
    uReflection: { value: this.mirror.target.texture },
    uReflect: { value: 1 },
    uHeight: { value: .52 },
    uCrop: { value: new THREE.Vector2() },
    uYaw: { value: new THREE.Vector2() },
    uUnproject: { value: new THREE.Matrix4() },
  };
  private composite = new FullScreenQuad(new THREE.ShaderMaterial({
    uniforms: this.uniforms,
    vertexShader: `varying vec2 vUv; varying vec3 ray;
      uniform mat4 uUnproject; uniform vec3 uEye;
      void main() {
        vUv = uv;
        vec4 w = uUnproject * vec4(position.xy, 0., 1.);
        ray = w.xyz / w.w - uEye;
        gl_Position = vec4(position.xy, 0., 1.);
      }`,
    fragmentShader: fragment, depthTest: false, depthWrite: false,
  }));

  constructor(private renderer: THREE.WebGLRenderer, image: HTMLImageElement) {
    this.backdrop.image = image;
    this.backdrop.colorSpace = THREE.SRGBColorSpace;
    this.backdrop.needsUpdate = true;
    this.probe = buildEnv();
  }

  static async background() {
    const image = new Image();
    image.src = bay;
    await image.decode();
    return image;
  }

  resize(w: number, h: number, samples: number, reflect: boolean) {
    this.camera.aspect = w / h;
    this.uniforms.uCrop.value.set(Math.min(1, w / h * .64), Math.min(.87, h / w * 1.57));
    if (this.frame.samples !== samples) {
      this.frame.dispose();
      this.frame.samples = samples;
    }
    this.frame.setSize(w, h);
    this.uniforms.uReflect.value = Number(reflect);
    this.mirror.setSize(w * .36, h * .36);
  }

  // Fit the actual silhouette instead of a bounding sphere. The nose and rear
  // wing stay inside the free space between controls at any aspect or yaw.
  private fit(yaw: number, bounds: DOMRect) {
    const cam = this.camera, { clientWidth: w, clientHeight: h } = this.renderer.domElement;
    if (!w || !h || !bounds.width || !bounds.height) return;
    cam.zoom = 1;
    cam.clearViewOffset();
    cam.position.set(0, 2.11 + clamp(1 - w / h, 0, .75) * 1.6, 7.95);
    cam.lookAt(0, .48, 0);
    cam.updateMatrixWorld();
    this.uniforms.uYaw.value.set(Math.sin(yaw), Math.cos(yaw));
    // Frame the widest, side-on silhouette at a fixed angle. Re-fitting every
    // rotated pose made the car pulse in size against the still camera.
    const sn = Math.sin(-Math.PI / 2), cs = Math.cos(-Math.PI / 2);
    const v = new THREE.Vector3();
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    const test = (x: number, y: number, z: number) => {
      v.set(x * cs + z * sn, y, z * cs - x * sn).project(cam);
      x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x);
      y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y);
    };
    for (const s of [-1, 1]) {
      test(s, .04, 2.78); test(s, .04, 2.12); test(s, .31, 2.32);
      test(s * .525, 1, -2.77); test(s * .52, .4, -2.77);
      test(s * .13, 1.07, -.47);
      for (const z of [-1.75, 1.85]) {
        test(s, .72, z); test(s, 0, z);
        test(s, .36, z + .36); test(s, .36, z - .36);
      }
    }
    test(0, .1, 2.96);
    // Symmetric extents keep the car centred at every angle.
    const midX = (x0 + x1) / 2, midY = (y0 + y1) / 2;
    const halfX = Math.max(midX - x0, x1 - midX) * 1.04;
    const halfY = Math.max(midY - y0, y1 - midY) * 1.04;
    cam.zoom = Math.min(2.2, bounds.width / w / halfX, bounds.height / h / halfY);
    const dx = midX * cam.zoom / 2 + .5 - (bounds.x + bounds.width / 2) / w;
    const dy = -midY * cam.zoom / 2 + .5 - (bounds.y + bounds.height / 2) / h;
    this.uniforms.uHeight.value = Math.max(.52, 1 - (bounds.y + bounds.height / 2) / h);
    cam.setViewOffset(w, h, dx * w, dy * h, w, h);
    this.uniforms.uUnproject.value.multiplyMatrices(cam.matrixWorld, cam.projectionMatrixInverse);
  }

  render(yaw: number, bounds: DOMRect) {
    const r = this.renderer;
    this.fit(yaw, bounds);
    r.setClearColor(0, 0);
    if (this.uniforms.uReflect.value) this.mirror.render(r, this.scene, this.camera, ORIGIN, UP);
    r.setRenderTarget(this.frame);
    r.render(this.scene, this.camera);
    r.setRenderTarget(null);
    this.composite.render(r);
    r.setClearColor(0, 1);
  }

  dispose() {
    this.backdrop.dispose();
    this.probe.dispose();
    this.mirror.target.dispose();
    this.frame.dispose();
    this.composite.material.dispose();
    this.composite.dispose();
  }
}