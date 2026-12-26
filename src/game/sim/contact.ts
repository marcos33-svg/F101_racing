import type { Car } from './Car';

// Top-down outline [left, forward] in metres. Flat flanks stop the wheels of
// passing cars from catching on each other like the old three-circle proxy.
const hull = [
  [.65, 2.88], [.98, 2.66], [.98, -1.93], [.5, -2.7],
  [-.5, -2.7], [-.98, -1.93], [-.98, 2.66], [-.65, 2.88],
];
const faces = hull.map(([x, z], i) => {
  const [x2, z2] = hull[(i + 1) % hull.length];
  const dx = x2 - x, dz = z2 - z, len = Math.hypot(dx, dz);
  return { x, z, nx: -dz / len, nz: dx / len, len };
});

export interface Contact {
  x: number; y: number; z: number;
  /** Unit normal from the first car into the other surface. */
  nx: number; nz: number;
  vx: number; vz: number;
  impact: number;
}

/** Both sides of a contact must use world velocities. Bots store road-frame
 * velocities, while the player's tyres move in the rotating chassis frame. */
export function velocity(c: Car) {
  const local = c.kind === 'local';
  const angle = local ? c.th : c.th - c.rel;
  const sn = Math.sin(angle), cs = Math.cos(angle);
  const forward = c.vf;
  const lateral = local ? c.vl : c.vd;
  return { x: sn * forward + cs * lateral, z: cs * forward - sn * lateral };
}

/** Minimum translation along a face normal (separating axis test). Use the
 * midpoint of the touching edge, so a square rear-end hit produces no spin. */
export function contactPatch(a: Car, b: Car) {
  const ds = Math.sin(b.th - a.th), dc = Math.cos(b.th - a.th);
  let depth = Infinity, nx = 0, nz = 0, x = 0, z = 0;
  for (const side of [1, -1]) {
    const ref = side > 0 ? a : b, other = side > 0 ? b : a;
    const sn = Math.sin(ref.th), cs = Math.cos(ref.th);
    const dx = other.x - ref.x, dz = other.z - ref.z;
    const cx = dx * cs - dz * sn, cz = dx * sn + dz * cs;
    for (const f of faces) {
      const ox = cx - f.x, oz = cz - f.z;
      const base = ox * f.nx + oz * f.nz;
      const ux = f.nx * dc - f.nz * ds * side, uz = f.nz * dc + f.nx * ds * side;
      let min = Infinity, from = 0, to = 0;
      for (const [lx, lz] of hull) {
        const d = lx * ux + lz * uz;
        if (d < min - .012) {
          min = d;
          from = to = lx * uz - lz * ux;
        } else if (d <= min + .012) {
          const along = lx * uz - lz * ux;
          from = Math.min(from, along);
          to = Math.max(to, along);
          min = Math.min(min, d);
        }
      }
      const overlap = -(base + min);
      if (overlap <= 0) return null;
      if (overlap >= depth) continue;
      const at = ox * f.nz - oz * f.nx;
      const along = (Math.max(0, at + from) + Math.min(f.len, at + to)) * .5;
      const rx = f.x + f.nz * along - f.nx * overlap * .5;
      const rz = f.z - f.nx * along - f.nz * overlap * .5;
      depth = overlap;
      x = ref.x + rx * cs + rz * sn;
      z = ref.z + rz * cs - rx * sn;
      nx = side * (f.nx * cs + f.nz * sn);
      nz = side * (f.nz * cs - f.nx * sn);
    }
  }
  return { depth, x, z, nx, nz };
}

/** Project the nose, rear wing and wheels onto the banked road's boundary.
 * The curvature term accounts for the barrier turning away under the nose. */
export function wallPatch(c: Car, curvature: number, hw: number) {
  const side = Math.sign(c.d), sn = Math.sin(c.rel), cs = Math.cos(c.rel);
  const lengthScale = 1 / Math.max(.5, 1 - curvature * c.d);
  let reach = -Infinity, along = 0;
  for (const [x, z] of hull) {
    const tangent = z * cs - x * sn;
    const normal = (x * cs + z * sn - .5 * curvature * tangent * tangent * lengthScale) * side;
    if (normal > reach) {
      reach = normal;
      along = tangent;
    }
  }
  return { side, along, depth: Math.abs(c.d) + reach + .025 - hw, s: c.s + along * lengthScale };
}