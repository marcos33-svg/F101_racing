export type CarKind = 'local' | 'bot' | 'remote';

export interface Controls {
  /** 1 = full left, -1 = full right. */
  steer: number;
  throttle: number;
  brake: number;
  boost: boolean;
  /** True when steer comes from a thumb pad or stick, so it needs less smoothing. */
  analog: boolean;
}
export const noControls = (): Controls => ({ steer: 0, throttle: 0, brake: 0, boost: false, analog: false });

export interface CarInit {
  id: string;
  kind: CarKind;
  name: string;
  code: string;
  team: number;
  number: number;
  /** Bots only: this driver's speed relative to the rest of the pack. */
  pace?: number;
}

export interface BotBrain {
  pace: number;
  react: number;
  think: number;
  bias: number;
  offset: number;
  passing: Car | null;
  passSide: number;
  follow: Car | null;
  boostFor: number;
  wobble: number;
}

/** Latest state received for a car that another device is driving. */
export interface NetTarget {
  at: number;
  progress: number;
  d: number;
  vd: number;
  rel: number;
  vf: number;
}

export class Car {
  readonly id: string;
  readonly kind: CarKind;
  readonly name: string;
  readonly code: string;
  readonly team: number;
  readonly number: number;

  x = 0; y = 0; z = 0;
  th = 0;
  /** Forward and sideways (left) speed in the car's own frame. */
  vf = 0; vl = 0;
  om = 0;
  steer = 0; throttle = 0; brake = 0;
  boosting = false;
  energy = 45;
  gear = 1; rpm = 4200; shift = 0;

  i = 0; s = 0; d = 0;
  /** Sideways speed relative to the road, used by bots and remote cars. */
  vd = 0;
  /** Heading relative to the road. */
  rel = 0;
  /** Metres since the start line, laps included. Negative on the grid. */
  progress = 0;
  lapsDone = 0;
  lapStart = 0; lastLap = 0; bestLap = 0;
  finished = false; finishTime = 0;
  gone = false;
  rank = 1;

  slip = 0;
  charging = false;
  kerb = 0;
  /** Seconds since launch, used for the opening boost. */
  launch = 0;
  heat = 0;
  sinceHit = 99;
  ax = 0; ay = 0;
  slope = 0; bank = 0;
  score = 0;

  bot: BotBrain | null = null;
  net: NetTarget | null = null;

  constructor(c: CarInit) {
    this.id = c.id;
    this.kind = c.kind;
    this.name = c.name;
    this.code = c.code;
    this.team = c.team;
    this.number = c.number;
  }

  get kmh() { return Math.abs(this.vf) * 3.6; }
}
