import * as THREE from 'three';
import { clamp, smoothstep } from '../math';
import type { Theme } from '../levels';

const half = THREE.DataUtils.toHalfFloat;
const SIZE = 128;

// Render softbox highlights directly into each roughness level instead of
// convolving a new HDR scene on the GPU whenever a circuit is opened.
function strip(distance: number, width: number, blur: number) {
  const w = width + blur;
  const a = Math.min(Math.abs(distance) / w, 3);
  return width / w * Math.exp(-a * a * a * a);
}

function faces(size: number, rough: number, theme?: Theme, day = false) {
  const lamp = new THREE.Color(theme?.lamp ?? '#e3eeff');
  const trim = new THREE.Color(theme?.a ?? '#ffad3b');
  const fill = new THREE.Color(theme?.winWarm ?? '#ffeeda');
  const gloss = 1 - smoothstep(.24, .85, rough);
  const blur = rough * rough * .86;
  const col = new THREE.Color();
  const d = new THREE.Vector3();
  return Array.from({ length: 6 }, (_, face) => {
    const data = new Uint16Array(size * size * 4);
    let i = 0;
    for (let v = 0; v < size; v++) for (let u = 0; u < size; u++) {
      const s = (2 * u + 1) / size - 1, t = (2 * v + 1) / size - 1;
      switch (face) {
        case 0: d.set(1, -t, -s); break;
        case 1: d.set(-1, -t, s); break;
        case 2: d.set(s, 1, t); break;
        case 3: d.set(s, -1, -t); break;
        case 4: d.set(s, -t, 1); break;
        default: d.set(-s, -t, -1);
      }
      const { x, y, z } = d.normalize();
      const sky = smoothstep(-.3, .85, y);
      const ambient = day ? (.42 + .55 * sky) : theme ? .039 + .136 * sky : .063 + .46 * sky;
      const room = .016 + .14 * sky + .12 * strip(y + .12, .085, blur);
      const panels = strip(Math.abs(x) - .44, .1, blur) * smoothstep(.58, .75, y);
      const rim = strip(y - .46 - x * .17, .047, blur) * smoothstep(-1, .3, -z);
      const key = strip(y - .26 + .1 * z, .038, blur) * smoothstep(-.3, .2, z);
      const edge = strip(y + .055, .014, blur);
      const strength = gloss * (day ? .5 : theme ? .34 : 1);
      col.setScalar((1 - gloss) * ambient + gloss * room);
      const white = strength * (panels * 5 + rim * 6.4);
      const warm = strength * key * 4.8, accent = strength * edge * 2.6;
      data[i++] = half(col.r + lamp.r * white + fill.r * warm + trim.r * accent);
      data[i++] = half(col.g + lamp.g * white + fill.g * warm + trim.g * accent);
      data[i++] = half(col.b * 1.11 + lamp.b * white + fill.b * warm + trim.b * accent);
      data[i++] = 0x3c00;
    }
    return new THREE.DataTexture(data, size, size, THREE.RGBAFormat, THREE.HalfFloatType);
  });
}

export function buildEnv(theme?: Theme, day = false) {
  const map = new THREE.CubeTexture(faces(SIZE, 0, theme, day));
  map.type = THREE.HalfFloatType;
  map.isPMREMTexture = true;
  map.generateMipmaps = false;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  const levels = Math.log2(SIZE);
  map.mipmaps = Array.from({ length: levels }, (_, i) => {
    const r = 1 - Math.sqrt(1 - clamp((i + 1) / (levels - 1), 0, 1));
    return new THREE.CubeTexture(faces(SIZE >> (i + 1), r, theme, day));
  });
  map.needsUpdate = true;
  return map;
}