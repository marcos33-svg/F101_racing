import { DIFFICULTY, type Difficulty, type DifficultyDef, type LevelDef } from '../levels';
import { approach, clamp, damp, makeRng, mod, wrapAngle, type Rng } from '../math';
import { Car, noControls, type CarInit, type Controls } from './Car';
import { contactPatch, velocity, wallPatch, type Contact } from './contact';
import { GEARS, PHYS, brakeForce, engineAccel, latGrip } from './physics';
import { makePose, type Track } from './Track';


export type RaceEvent =
  | { type: 'light'; n: number }
  | { type: 'go' }
  | { type: 'launch' }
  | { type: 'lap'; car: Car; time: number; best: boolean; final: boolean }
  | { type: 'finish'; car: Car }
  | ({ type: 'wall' | 'scrape'; car: Car; side: number } & Contact)
  | ({ type: 'contact'; a: Car; b: Car } & Contact)
  | { type: 'gear'; car: Car; up: boolean }
  | { type: 'boost'; car: Car }
  | { type: 'charge'; car: Car }
  | { type: 'points'; label: string; points: number };

export interface RaceOptions {
  level: LevelDef;
  track: Track;
  /** In grid order. */
  cars: CarInit[];
  laps: number;
  difficulty: Difficulty;
  seed: number;
  /** This device drives the bots. */
  host: boolean;
  online: boolean;
  intro: number;
}

const STEP = 1 / 120;
export const MAX_MULT = 4;

export class Race {
  readonly level: LevelDef;
  readonly track: Track;
  readonly laps: number;
  readonly diff: DifficultyDef;
  readonly host: boolean;
  readonly online: boolean;
  readonly cars: Car[];
  readonly local: Car | null;
  order: Car[];
  events: RaceEvent[] = [];

  /** Seconds since lights out. Negative while the grid waits. */
  clock: number;
  readonly lightsAt: number[];
  lit = 0;
  started = false;
  /** Hand the local car to the autopilot (used after the flag). */
  auto = false;
  autoPace = 0.86;

  score = 0;
  mult = 1;
  stats = { overtakes: 0, near: 0, hits: 0, top: 0, cleanLaps: 0 };
  wrongWay = 0;

  private rnd: Rng;
  private clean = 0;
  private lapHits = 0;
  private pointCarry = 0;
  private ahead = new Map<string, { ahead: boolean; cool: number; near: number }>();
  private prevThrottle = false;
  private lastFx = new Map<string, number>();
  private fxReady(key: string, gap: number) {
    const t = this.lastFx.get(key) ?? -99;
    if (this.clock - t < gap) return false;
    this.lastFx.set(key, this.clock);
    return true;
  }
  private pose = makePose();
  private proj = { s: 0, d: 0, i: 0 };

  constructor(o: RaceOptions) {
    this.level = o.level;
    this.track = o.track;
    this.laps = o.laps;
    this.diff = DIFFICULTY[o.difficulty];
    this.host = o.host;
    this.online = o.online;
    this.rnd = makeRng(o.seed);
    const hold = 0.9 + this.rnd() * 1.1;
    this.lightsAt = [0, 1, 2, 3, 4].map(i => -(hold + (4 - i) * 0.85));
    this.clock = this.lightsAt[0] - 0.6 - o.intro;
    this.cars = o.cars.map((init, slot) => {
      const c = new Car(init);
      const g = this.track.gridSlot(slot);
      c.s = g.s;
      c.d = g.d;
      c.progress = g.s - this.track.length;
      c.i = Math.floor(g.s / this.track.ds) % this.track.n;
      c.rank = slot + 1;
      if (init.kind === 'bot') {
        c.bot = {
          pace: init.pace ?? 1,
          react: 0.12 + this.rnd() * 0.32,
          think: this.rnd() * 0.2,
          bias: (this.rnd() - 0.5) * 1.6,
          offset: c.d,
          passing: null, passSide: 1, follow: null,
          boostFor: 0,
          wobble: this.rnd() * 10,
        };
        c.energy = 30 + this.rnd() * 40;
      }
      this.place(c);
      return c;
    });
    this.local = this.cars.find(c => c.kind === 'local') ?? null;
    this.order = [...this.cars];
    for (const c of this.cars) if (c !== this.local) this.ahead.set(c.id, { ahead: true, cool: 0, near: 0 });
  }

  /** Jump straight to the start lights. */
  skipIntro() {
    if (this.clock < this.lightsAt[0] - 0.6) this.clock = this.lightsAt[0] - 0.6;
  }

  /** Splits the frame into equal steps, so cars move smoothly at any refresh rate. */
  advance(dt: number, ctl: Controls) {
    if (dt <= 0) return;
    const n = Math.max(1, Math.ceil(dt / STEP - 1e-6));
    for (let i = 0; i < n; i++) this.step(dt / n, ctl);
  }

  /** Offline only: play the remaining cars to the flag so the results show real times. */
  settle() {
    let guard = 120 * 90;
    const idle = noControls();
    while (guard-- > 0 && this.cars.some(c => !c.finished && !c.gone)) this.step(STEP, idle);
    this.events.length = 0;
  }

  /** World position from s, d and rel. */
  private place(c: Car) {
    const p = this.track.poseAt(c.s, this.pose);
    c.x = p.x + p.nx * c.d;
    c.z = p.z + p.nz * c.d;
    c.y = p.y - c.d * Math.tan(p.bank);
    c.th = p.th + c.rel;
    c.slope = p.slope;
    c.bank = p.bank;
    c.i = Math.floor(mod(c.s, this.track.length) / this.track.ds) % this.track.n;
  }

  step(dt: number, ctl: Controls) {
    this.clock += dt;
    if (!this.started) {
      while (this.lit < 5 && this.clock >= this.lightsAt[this.lit]) {
        this.lit++;
        this.events.push({ type: 'light', n: this.lit });
      }
      if (this.clock >= 0) {
        this.started = true;
        this.events.push({ type: 'go' });
        for (const c of this.cars) c.lapStart = 0;
      }
    }
    const press = ctl.throttle > 0.4 || ctl.boost;
    if (press && !this.prevThrottle && this.local && this.clock > -0.12 && this.clock < 0.35) {
      this.local.launch = 1.6;
      this.local.energy = Math.min(100, this.local.energy + 20);
      this.award('Perfect launch', 500);
      this.events.push({ type: 'launch' });
    }
    this.prevThrottle = press;

    for (const c of this.cars) {
      if (c.gone) continue;
      c.slip = damp(c.slip, this.findSlip(c), 5, dt);
      if (c.kind === 'local') {
        if (this.started) {
          const auto = this.auto || c.finished;
          this.stepLocal(c, auto ? this.drive(c, this.autoPace) : this.help(c, ctl), dt);
        } else {
          c.throttle = damp(c.throttle, ctl.throttle, 12, dt);
          c.rpm = damp(c.rpm, 4200 + c.throttle * 6200 + Math.sin(this.clock * 40) * 260 * c.throttle, 9, dt);
        }
      } else if (c.bot && this.host) {
        if (this.clock > c.bot.react) this.stepBot(c, dt);
        else c.rpm = 5200 + Math.sin(this.clock * 9 + c.number) * 900;
      } else {
        this.stepRemote(c, dt);
      }
      this.common(c, dt);
    }
    if (this.started) this.collide();
    this.rank();
    if (this.local && this.started && !this.local.finished) this.scoreLocal(this.local, dt);
  }

  /* ------------------------------------------------------------------ player */

  /** Easier modes nudge the wheel towards the road and lift for corners. */
  private help(c: Car, ctl: Controls): Controls {
    const h = this.diff.steerHelp, b = this.diff.brakeHelp;
    if (!h && !b) return ctl;
    const out = { ...ctl };
    const v = Math.max(c.vf, 1), t = this.track;
    if (h > 0 && v > 6) {
      const grip = latGrip(v, this.level.grip);
      const feed = (t.kAt(c.s + v * 0.12) * v * v) / grip;
      const drift = c.rel + c.vl / v;
      const ahead = c.d + Math.sin(drift) * v * 0.55;
      const edge = t.hw - 2.4;
      const push = -Math.sign(ahead) * clamp((Math.abs(ahead) - edge) / 3.5, 0, 1);
      const straighten = clamp(-drift * 2.2, -0.35, 0.35);
      const share = 1 - Math.abs(ctl.steer) * 0.55;
      out.steer = clamp(ctl.steer + h * (feed * 0.62 * share + push * 0.8 + straighten * share), -1, 1);
    }
    if (b > 0) {
      const vr = Math.min(t.vrefAt(c.s + v * 0.12), t.vrefAt(c.s + v * 0.28)) * 0.97;
      if (v > vr * 1.03) {
        out.throttle = 0;
        out.brake = Math.max(ctl.brake, clamp((v / vr - 1.03) * 7, 0, 0.9) * b);
      }
    }
    return out;
  }

  /** Follow the racing line. Drives the player's car after the flag. */
  drive(c: Car, pace: number): Controls {
    const t = this.track, v = Math.max(c.vf, 2);
    const look = 7 + v * 0.3;
    const p = t.poseAt(c.s + look, this.pose);
    const d = t.lineAt(c.s + look);
    const dx = p.x + p.nx * d - c.x, dz = p.z + p.nz * d - c.z;
    const ang = wrapAngle(Math.atan2(dx, dz) - c.th);
    const k = (2 * Math.sin(ang)) / Math.max(4, Math.hypot(dx, dz));
    const om = Math.min(v / PHYS.minRadius, (latGrip(v, this.level.grip) * 1.06) / v);
    const vt = Math.min(t.vrefAt(c.s + v * 0.1), t.vrefAt(c.s + v * 0.24)) * pace;
    return {
      steer: clamp((k * v) / om, -1, 1),
      throttle: v < vt ? 1 : 0,
      brake: v > vt * 1.02 ? clamp((v - vt) * 0.3, 0, 1) : 0,
      boost: false,
      analog: true,
    };
  }

  private stepLocal(c: Car, ctl: Controls, dt: number) {
    const g = this.level.grip;
    const v = c.vf, av = Math.abs(v);
    const release = ctl.steer === 0 || Math.sign(ctl.steer) !== Math.sign(c.steer);
    c.steer = approach(c.steer, ctl.steer, (ctl.analog ? 16 : release ? 11 : 6.8) * dt);
    c.throttle = approach(c.throttle, ctl.throttle, 9 * dt);
    c.brake = approach(c.brake, ctl.brake, 12 * dt);

    const canBoost = ctl.boost && c.energy > (c.boosting ? 0.5 : 6) && av > 5;
    if (canBoost && !c.boosting) this.events.push({ type: 'boost', car: c });
    c.boosting = canBoost;
    if (c.boosting) c.energy = Math.max(0, c.energy - 27 * dt);

    let a = 0;
    if (c.shift <= 0) {
      const power = c.boosting ? PHYS.boostPower : 1;
      a += engineAccel(av, power) * Math.max(c.throttle, c.boosting ? 1 : 0) * (c.launch > 0 ? 1.25 : 1);
    }
    a -= PHYS.drag * (c.boosting ? PHYS.boostDrag : 1) * (1 - 0.32 * c.slip) * v * av;
    a -= PHYS.roll * Math.sign(v) * Math.min(1, av);
    if (c.brake > 0.02) {
      if (v > 0.6) {
        a -= brakeForce(v) * c.brake * g;
        c.energy = Math.min(100, c.energy + 5 * c.brake * dt);
      } else a -= v > -7 ? 7 * c.brake : 0;
    }

    const use = Math.sqrt(1 - 0.35 * c.brake * c.brake);
    const latMax = latGrip(av, g) * use * (c.kerb ? 0.96 : 1);
    const omMax = Math.min(av / PHYS.minRadius, (latMax * 1.07) / Math.max(av, 4));
    // Small stability aid: if the car is already yawing harder than the tyres allow,
    // unwind the steering instead of letting it swap ends. Full control is kept.
    let cmd = c.steer;
    if (av > 12 && Math.abs(c.om) > omMax * 1.02 && c.om * cmd > 0) {
      cmd *= Math.max(0.25, omMax / Math.abs(c.om));
    }
    c.om += (cmd * omMax * (v < 0 ? -1 : 1) - c.om) * (1 - Math.exp(-dt * (av > 40 ? 9 : 13)));
    c.om = clamp(c.om, -omMax * 1.3, omMax * 1.3);
    const al = clamp(-c.vl * PHYS.slipK, -latMax, latMax);
    c.ax = a;
    c.ay = al;
    // Tyres scrub speed in a bend, and much more in a slide.
    a -= (Math.abs(c.om * v) * 0.035 + Math.min(Math.abs(c.vl), 14) * 0.5) * Math.sign(v);
    c.vf += (a + c.om * c.vl) * dt;
    c.vl += (al - c.om * c.vf) * dt;
    if (Math.abs(c.vf) < 0.05 && c.throttle < 0.05) c.vf = 0;

    c.x += (Math.sin(c.th) * c.vf + Math.cos(c.th) * c.vl) * dt;
    c.z += (Math.cos(c.th) * c.vf - Math.sin(c.th) * c.vl) * dt;
    c.th = wrapAngle(c.th + c.om * dt);
    this.locate(c);
    this.walls(c, dt);
    this.shiftGears(c, dt);

    const wrong = Math.abs(c.rel) > 1.9 && c.vf > 4;
    this.wrongWay = wrong ? this.wrongWay + dt : 0;
  }

  /** Refresh s, d and progress from the world position. */
  private locate(c: Car) {
    const t = this.track;
    const old = c.s;
    t.project(c.x, c.z, c.i, this.proj);
    c.progress += t.delta(old, this.proj.s);
    c.s = this.proj.s;
    c.d = this.proj.d;
    c.i = this.proj.i;
    const p = t.poseAt(c.s, this.pose);
    c.y = p.y - c.d * Math.tan(p.bank);
    c.rel = wrapAngle(c.th - p.th);
    c.slope = p.slope;
    c.bank = p.bank;
  }

  private walls(c: Car, dt: number) {
    const t = this.track;
    if (Math.abs(c.d) < t.hw - 3.3) return;
    const edge = wallPatch(c, t.kAt(c.s), t.hw);
    if (edge.depth <= 0) return;
    const { side, depth } = edge;
    const p = t.poseAt(c.s, this.pose);
    c.x -= p.nx * side * depth;
    c.z -= p.nz * side * depth;
    c.d -= side * depth;
    c.y = p.y - c.d * Math.tan(p.bank);
    const sn = Math.sin(c.rel), cs = Math.cos(c.rel);
    const vn = (c.bot ? c.vd : c.vf * sn + c.vl * cs) * side;
    let vt = c.bot ? c.vf : c.vf * cs - c.vl * sn;
    if (vn <= 0) return;

    const strike = vn > 1.4 && this.fxReady('w' + c.id, .24);
    if (strike || (Math.abs(vt) > 6 && this.fxReady('s' + c.id, .085))) {
      const at = t.poseAt(edge.s, this.pose);
      this.events.push({
        type: strike ? 'wall' : 'scrape', car: c, impact: vn, side,
        x: at.x + at.nx * side * (t.hw - .04), z: at.z + at.nz * side * (t.hw - .04),
        y: at.y - t.hw * side * Math.tan(at.bank) + .23,
        nx: at.nx * side, nz: at.nz * side, vx: vt * at.tx, vz: vt * at.tz,
      });
      if (strike) this.onHit(c, vn);
    }

    // Lose the normal component against the barrier. Sliding friction costs a
    // little speed along it, not a fixed percentage of the car's entire speed.
    const friction = Math.min(.13 * vn, Math.abs(vt) * .105) + dt * Math.min(3, Math.abs(vt) * .05);
    vt = approach(vt, 0, friction);
    const rebound = -side * Math.min(2.1, vn * clamp(vn * .012, 0, .075));
    if (c.bot) {
      c.vf = vt;
      c.vd = rebound;
      return;
    }
    // A clipped front wing turns the nose away; rear-wheel contact acts in the
    // opposite direction. Settle against the wall gradually, without snapping.
    const alignment = Math.atan2(sn * Math.sign(cs || 1), Math.abs(cs));
    c.om = damp(c.om, -alignment * 2.4, 18, dt) - side * clamp(edge.along * vn * .013, -.48, .48);
    c.om = clamp(c.om, -1.65, 1.65);
    const turn = clamp(alignment * 4.4, -1.6, 1.6) * dt;
    c.th = wrapAngle(c.th - turn);
    c.rel = wrapAngle(c.rel - turn);
    const s2 = Math.sin(c.rel), c2 = Math.cos(c.rel);
    c.vf = vt * c2 + rebound * s2;
    c.vl = -vt * s2 + rebound * c2;
  }

  private shiftGears(c: Car, dt: number) {
    const v = Math.abs(c.vf);
    c.shift = Math.max(0, c.shift - dt);
    if (c.gear < 8 && v > GEARS[c.gear] * 0.985) {
      c.gear++;
      c.shift = c.kind === 'local' ? 0.035 : 0;
      this.events.push({ type: 'gear', car: c, up: true });
    } else if (c.gear > 1 && v < GEARS[c.gear - 1] * 0.84) {
      c.gear--;
      this.events.push({ type: 'gear', car: c, up: false });
    }
    const lo = GEARS[c.gear - 1] * 0.62, hi = GEARS[c.gear];
    const f = clamp((v - lo) / (hi - lo), 0, 1);
    c.rpm = damp(c.rpm, 4600 + f * 7400 + (c.gear === 1 ? c.throttle * 900 : 0), 22, dt);
  }

  /* -------------------------------------------------------------------- bots */

  private stepBot(c: Car, dt: number) {
    const b = c.bot!, t = this.track, D = this.diff;
    const v = c.vf;
    let elastic = 1;
    if (this.local && D.elastic) {
      elastic = 1 - clamp((c.progress - this.local.progress) / 170, -1, 1) * D.elastic;
    }
    const skill = b.pace * (1 + this.level.pace) * elastic * (c.finished ? 0.8 : 1);
    b.think -= dt;
    if (b.think <= 0) {
      b.think = 0.1 + this.rnd() * 0.1;
      this.plan(c);
    }

    let want = Math.min(t.vrefAt(c.s + v * 0.07 + 2), t.vrefAt(c.s + v * 0.2 + 4)) * D.corner * skill;
    if (b.follow) {
      const o = b.follow;
      const gap = t.delta(c.s, o.s) - 5.8;
      if (gap > -3 && Math.abs(o.d - c.d) < 2.15) want = Math.min(want, Math.max(4, o.vf + gap * 1.4));
    }
    b.boostFor = Math.max(0, b.boostFor - dt);
    c.boosting = b.boostFor > 0 && c.energy > 1;
    if (c.boosting) c.energy = Math.max(0, c.energy - 27 * dt);
    else c.energy = Math.min(100, c.energy + 2.5 * dt);

    const top = D.top * skill * (c.boosting ? 1.13 : 1) * (1 + 0.06 * c.slip);
    const cap = Math.min(want, top);
    let a: number;
    const err = cap - v;
    if (err >= 0) {
      const power = D.power * (c.boosting ? PHYS.boostPower : 1);
      const demand = clamp(0.22 + err * 0.85, 0, 1);
      a = demand * engineAccel(v, power) - PHYS.drag * (1 - 0.32 * c.slip) * v * v;
      a = Math.min(a, err * 6 + 0.4);
      c.throttle = demand;
      c.brake = 0;
    } else {
      a = -Math.min(brakeForce(v) * 0.86 * this.level.grip, (v - cap) * 7);
      c.throttle = 0;
      c.brake = clamp(-a / 25, 0, 1);
    }
    c.ax = a;
    c.vf = Math.max(0, v + a * dt);

    b.wobble += dt;
    const line = t.lineAt(c.s + v * 0.24);
    const lim = t.hw - 1.35;
    let goal = clamp(b.passing ? b.offset : line * 0.94 + b.bias + Math.sin(b.wobble * 0.7) * 0.25, -lim, lim);
    // Keep a car's width of clear air on either side. This is what stops the pack
    // from grinding along side by side and juddering against the collision solver.
    for (const o of this.cars) {
      if (o === c || o.gone || Math.abs(o.y - c.y) > 4) continue;
      const ds = t.delta(c.s, o.s);
      if (Math.abs(ds) > 6.5) continue;
      const dd = c.d - o.d;
      if (Math.abs(dd) >= 3.05) continue;
      const away = Math.abs(dd) < 0.05 ? (c.id < o.id ? 1 : -1) : Math.sign(dd);
      goal += away * (3.15 - Math.abs(dd)) * (1 - Math.abs(ds) / 6.5);
    }
    goal = clamp(goal, -lim, lim);
    const vmax = Math.min(7, 1.2 + v * 0.085);
    const vdT = clamp((goal - c.d) * 1.9, -vmax, vmax);
    const before = c.vd;
    c.vd = approach(c.vd, vdT, (7 + v * 0.12) * dt);
    c.d += c.vd * dt;
    const k = t.kAt(c.s);
    const ds = (c.vf / Math.max(0.4, 1 - k * c.d)) * dt;
    c.s = mod(c.s + ds, t.length);
    c.progress += ds;
    c.ay = k * v * v + (c.vd - before) / dt;
    const old = c.rel;
    c.rel = damp(c.rel, Math.atan2(c.vd, Math.max(v, 6)), 12, dt);
    c.om = clamp(k * v + (c.rel - old) / dt, -1.8, 1.8);
    c.steer = damp(c.steer, clamp((k * v * v) / latGrip(v, 1) + (vdT - c.vd) * 0.12, -1, 1), 10, dt);
    this.place(c);
    this.walls(c, dt);
    this.shiftGears(c, dt);
  }

  /** Look ahead for traffic, then pick a side to pass on or sit behind. */
  private plan(c: Car) {
    const b = c.bot!, t = this.track, D = this.diff;
    let block: Car | null = null, near = Infinity;
    const reach = 9 + c.vf * 0.5;
    for (const o of this.cars) {
      if (o === c || o.gone) continue;
      const ds = t.delta(c.s, o.s);
      if (ds > -2 && ds < reach && ds < near && Math.abs(o.d - c.d) < 2.8 && o.vf < c.vf + 3 && Math.abs(o.y - c.y) < 5) {
        near = ds;
        block = o;
      }
    }
    b.follow = block;
    if (this.clock < 1.1) { b.passing = null; b.offset = c.d; return; }
    if (block) {
      const lim = t.hw - 1.35;
      if (b.passing !== block) {
        const line = t.lineAt(c.s + c.vf * 0.6);
        const left = lim - block.d, right = block.d + lim;
        let side = c.d - block.d + (line - block.d) * 0.4 >= 0 ? 1 : -1;
        if ((side > 0 ? left : right) < 2.5) side = -side;
        b.passSide = side;
        b.passing = block;
      }
      const goal = block.d + b.passSide * 3.15;
      if (Math.abs(goal) > lim + 0.15) {
        b.passing = null;
      } else b.offset = clamp(goal, -lim, lim);
    } else if (b.passing) {
      const ds = t.delta(c.s, b.passing.s);
      if (ds < -6 || ds > reach + 6) b.passing = null;
    }
    const onStraight = t.vrefAt(c.s + 70) > c.vf + 8;
    if (D.boost > 0 && b.boostFor <= 0 && c.energy > 35 && onStraight && this.clock > 2.5) {
      if (this.rnd() < D.boost * (block ? 0.28 : 0.05)) {
        b.boostFor = 0.8 + this.rnd() * 1.6;
        this.events.push({ type: 'boost', car: c });
      }
    }
  }

  /* ----------------------------------------------------------------- network */

  private stepRemote(c: Car, dt: number) {
    const n = c.net;
    const k = this.track.kAt(c.s);
    if (n) {
      const age = Math.min(this.clock - n.at, 0.6);
      const expect = n.progress + (n.vf / Math.max(0.4, 1 - k * n.d)) * age;
      const old = c.progress;
      c.vf = damp(c.vf, n.vf, 10, dt);
      c.progress += (c.vf / Math.max(0.4, 1 - k * c.d)) * dt;
      const err = expect - c.progress;
      c.progress += Math.abs(err) > 25 ? err : err * Math.min(1, 6 * dt);
      const lim = this.track.hw - 1;
      c.d = damp(c.d, clamp(n.d + n.vd * age, -lim, lim), 9, dt);
      c.vd = n.vd;
      c.rel += wrapAngle(n.rel - c.rel) * (1 - Math.exp(-9 * dt));
      c.s = mod(c.s + (c.progress - old), this.track.length);
      c.ay = k * c.vf * c.vf;
    }
    this.place(c);
    this.shiftGears(c, dt);
  }

  /* ------------------------------------------------------------------ shared */

  private common(c: Car, dt: number) {
    const t = this.track;
    c.sinceHit += dt;
    c.launch = Math.max(0, c.launch - dt);
    c.heat = clamp(c.heat + (c.brake * Math.min(1, Math.abs(c.vf) / 40) * 1.9 - 0.42) * dt, 0, 1);
    c.kerb = Math.abs(t.k[c.i]) > 0.006 && Math.abs(c.d) > t.hw - 2.3 ? 1 : 0;

    const was = c.charging;
    c.charging = false;
    for (const lane of t.charge) {
      if (c.s >= lane.s0 && c.s <= lane.s1 && Math.abs(c.d - lane.d) < 2.1) {
        c.charging = true;
        c.energy = Math.min(100, c.energy + 38 * dt);
      }
    }
    if (c.charging && !was) this.events.push({ type: 'charge', car: c });

    if (!this.started || c.finished || c.kind === 'remote' || (c.bot && !this.host)) return;
    const done = Math.floor(c.progress / t.length);
    if (done > c.lapsDone) {
      c.lapsDone = done;
      const time = this.clock - c.lapStart;
      c.lapStart = this.clock;
      c.lastLap = time;
      const best = !c.bestLap || time < c.bestLap;
      if (best) c.bestLap = time;
      if (done >= this.laps) {
        c.finished = true;
        c.finishTime = this.clock;
        this.rank();
        this.events.push({ type: 'finish', car: c });
      }
      this.events.push({ type: 'lap', car: c, time, best, final: done === this.laps - 1 });
    }
  }

  private findSlip(c: Car) {
    let best = 0;
    for (const o of this.cars) {
      if (o === c || o.gone) continue;
      const ds = this.track.delta(c.s, o.s);
      if (ds > 4 && ds < 34 && Math.abs(o.d - c.d) < 1.8 && c.vf > 30) best = Math.max(best, 1 - (ds - 4) / 38);
    }
    return best;
  }

  private onHit(c: Car, impact: number) {
    c.sinceHit = 0;
    if (c !== this.local || c.finished) return;
    if (impact > 2.5) {
      this.stats.hits++;
      this.lapHits++;
      this.mult = 1;
      this.clean = 0;
    }
  }

  private push(c: Car, dx: number, dz: number, jx: number, jz: number, yaw: number) {
    if (c.kind === 'local') {
      c.x += dx;
      c.z += dz;
      const sn = Math.sin(c.th), cs = Math.cos(c.th);
      c.vf += jx * sn + jz * cs;
      c.vl += jx * cs - jz * sn;
      c.om += clamp(yaw, -.4, .4);
      this.locate(c);
      this.walls(c, 0);
    } else if (c.bot && this.host) {
      const p = this.track.poseAt(c.s, this.pose);
      c.d += dx * p.nx + dz * p.nz;
      const along = dx * p.tx + dz * p.tz;
      c.s = mod(c.s + along, this.track.length);
      c.progress += along;
      c.vf = Math.max(0, c.vf + jx * p.tx + jz * p.tz);
      c.vd = clamp(c.vd + jx * p.nx + jz * p.nz, -9, 9);
      this.place(c);
      this.walls(c, 0);
    }
  }

  private collide() {
    const cars = this.cars, n = cars.length;
    for (let i = 0; i < n; i++) {
      const a = cars[i];
      if (a.gone || a.finished) continue;
      for (let j = i + 1; j < n; j++) {
        const b = cars[j];
        if (b.gone || b.finished) continue;
        const dx = b.x - a.x, dz = b.z - a.z;
        if (dx * dx + dz * dz > 36 || Math.abs(a.y - b.y) > 1.5) continue;
        const moveA = a.kind === 'local' || (!!a.bot && this.host), moveB = b.kind === 'local' || (!!b.bot && this.host);
        if (!moveA && !moveB) continue;
        const patch = contactPatch(a, b);
        if (!patch) continue;
        const { nx, nz, x, z, depth } = patch;
        const av = velocity(a), bv = velocity(b);
        const vx = av.x - bv.x, vz = av.z - bv.z;
        const armA = (z - a.z) * nx - (x - a.x) * nz;
        const armB = (z - b.z) * nx - (x - b.x) * nz;
        const vr = vx * nx + vz * nz + a.om * armA - b.om * armB;
        const corr = clamp((depth - .008) * .78, 0, .22) / (Number(moveA) + Number(moveB));
        if (vr <= 0 && !corr) continue;
        // Equal mass cars, little restitution and limited tyre-to-tyre friction.
        // Only update the locally simulated side of a multiplayer collision.
        const inertia = .075;
        const invMass = 2 + inertia * (armA * armA + armB * armB);
        const impulse = clamp(vr * (vr > 2 ? 1.09 : 1) / invMass, 0, 32);
        const drag = clamp((vx * nz - vz * nx) * .42, -impulse * .13, impulse * .13);
        const jx = nx * impulse + nz * drag, jz = nz * impulse - nx * drag;
        if (moveA) this.push(a, -nx * corr, -nz * corr, -jx, -jz, -armA * impulse * inertia);
        if (moveB) this.push(b, nx * corr, nz * corr, jx, jz, armB * impulse * inertia);
        if (vr > 1.25 && this.fxReady(`${a.id}/${b.id}`, .28)) {
          this.events.push({ type: 'contact', a, b, impact: vr, x, y: (a.y + b.y) / 2 + .31, z,
            nx, nz, vx: (av.x + bv.x) / 2, vz: (av.z + bv.z) / 2 });
          this.onHit(a, vr);
          this.onHit(b, vr);
        } else if (a === this.local || b === this.local) {
          a.sinceHit = Math.min(a.sinceHit, 0.5);
          b.sinceHit = Math.min(b.sinceHit, 0.5);
        }
      }
    }
  }

  private rank() {
    this.order.sort((a, b) => {
      if (a.gone !== b.gone) return a.gone ? 1 : -1;
      if (a.finished && b.finished) return a.finishTime - b.finishTime;
      if (a.finished !== b.finished) return a.finished ? -1 : 1;
      return b.progress - a.progress;
    });
    this.order.forEach((c, i) => (c.rank = i + 1));
  }


  /* ----------------------------------------------------------------- scoring */

  award(label: string, base: number) {
    const points = Math.round((base * this.mult) / 10) * 10;
    this.score += points;
    this.events.push({ type: 'points', label, points });
  }

  private scoreLocal(c: Car, dt: number) {
    this.stats.top = Math.max(this.stats.top, c.vf);
    this.clean += dt;
    if (this.clean > 7 && this.mult < MAX_MULT) {
      this.clean = 0;
      this.mult += 0.5;
    }
    this.pointCarry += Math.max(0, c.vf) * dt * 0.7 * this.mult * (1 + (c.boosting ? 0.6 : 0) + c.slip * 0.5);
    const whole = Math.floor(this.pointCarry);
    this.score += whole;
    this.pointCarry -= whole;

    const lap = this.events.find(e => e.type === 'lap' && e.car === c);
    if (lap && lap.type === 'lap') {
      if (this.lapHits === 0) {
        this.stats.cleanLaps++;
        this.award('Clean lap', 1000);
      }
      if (lap.best && c.lapsDone > 1) this.award('Your best lap', 600);
      this.lapHits = 0;
    }

    for (const o of this.cars) {
      const m = this.ahead.get(o.id);
      if (!m || o.gone) continue;
      m.cool = Math.max(0, m.cool - dt);
      m.near = Math.max(0, m.near - dt);
      const gap = o.progress - c.progress;
      if (m.ahead && gap < -3.5) {
        m.ahead = false;
        if (this.clock > 1.5 && m.cool <= 0 && !o.finished) {
          this.stats.overtakes++;
          this.award('Overtake', 500);
          m.cool = 8;
        }
      } else if (!m.ahead && gap > 3.5) m.ahead = true;
      const side = Math.abs(o.d - c.d);
      if (Math.abs(gap) < 2.6 && side > 2 && side < 2.9 && Math.abs(c.vf - o.vf) > 5 && c.sinceHit > 1 && m.near <= 0) {
        m.near = 5;
        this.stats.near++;
        this.award('Close pass', 200);
      }
    }
  }

  /** Points for the final position, scaled by difficulty and circuit. */
  finishBonus(rank: number) {
    const table = [10000, 7500, 5500, 4000, 3000, 2200, 1600, 1100, 700, 400];
    return Math.round((table[rank - 1] ?? 200) * this.diff.scoreMul * (1 + this.level.id * 0.15));
  }

  /** Put the local car back on the racing line, pointing the right way. */
  reset() {
    const c = this.local;
    if (!c || c.finished || !this.started) return;
    c.rel = 0;
    c.d = this.track.lineAt(c.s);
    c.vf = 14;
    c.vl = c.om = c.steer = 0;
    this.place(c);
    this.wrongWay = 0;
    this.mult = 1;
  }
}
