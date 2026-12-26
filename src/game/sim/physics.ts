import { clamp } from '../math';

/** Car handling, in metres and seconds. Tuned to roughly match a modern single-seater. */
export const PHYS = {
  lowAccel: 15.5,
  power: 930,
  drag: 0.00118,
  roll: 0.35,
  boostPower: 1.34,
  boostDrag: 0.85,
  brake0: 17,
  brakeV: 0.004,
  lat0: 17.5,
  latV: 0.0042,
  slipK: 12,
  minRadius: 9,
  halfWidth: 1.0,
  halfLength: 2.7,
};

/** Speed at the top of each gear, m/s. */
export const GEARS = [0, 25, 36, 47, 58, 68, 78, 88, 108];

export const latGrip = (v: number, g: number) => (PHYS.lat0 + PHYS.latV * v * v) * g;
export const brakeForce = (v: number) => PHYS.brake0 + PHYS.brakeV * v * v;
export const engineAccel = (v: number, power = 1) =>
  Math.min(PHYS.lowAccel, (PHYS.power * power) / Math.max(v, 1));

/** Highest speed a bend of curvature k can be taken at. */
export const cornerSpeed = (k: number, g: number) => {
  const a = Math.abs(k) - PHYS.latV * g;
  if (a <= 1e-5) return 112;
  return clamp(Math.sqrt((PHYS.lat0 * g) / a), 12, 112);
};
