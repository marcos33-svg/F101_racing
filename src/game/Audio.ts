import { clamp, damp } from './math';

export interface EngineState {
  rpm: number; throttle: number; accel: number; speed: number;
  boosting: boolean; scrape: number; charging: boolean; tunnel: boolean;
}
export interface RivalState { rpm: number; dist: number; pan: number; closing: number }

const midi = (n: number) => 440 * Math.pow(2, (n - 69) / 12);
const bus = (ctx: AudioContext, destination: AudioNode, volume: number) => {
  const node = ctx.createGain();
  node.gain.value = volume;
  node.connect(destination);
  return node;
};

function filter(ctx: AudioContext, type: BiquadFilterType, hz: number, q = 0.65, gain = 0) {
  const node = ctx.createBiquadFilter();
  node.type = type;
  node.frequency.value = hz;
  node.Q.value = q;
  node.gain.value = gain;
  return node;
}

/** One two-revolution cycle. The sixth harmonic is the V6 firing order. */
function motorWave(ctx: AudioContext) {
  const levels = [0, .73, 1, .42, .33, .13, .63, .12, .18, .11, .09, .04, .26, .05, .07, .035, .06, .024, .10];
  const re = new Float32Array(levels.length), im = new Float32Array(levels.length);
  levels.forEach((a, i) => {
    const phase = i * i * 0.61;
    re[i] = a * Math.sin(phase);
    im[i] = a * Math.cos(phase);
  });
  return ctx.createPeriodicWave(re, im);
}

class Motor {
  private exhaust: OscillatorNode;
  private intake: OscillatorNode;
  private filter: BiquadFilterNode;
  private level: GainNode;
  private pan?: StereoPannerNode;

  constructor(ctx: AudioContext, dest: AudioNode, wave: PeriodicWave, rival = false) {
    this.pan = rival && ctx.createStereoPanner ? ctx.createStereoPanner() : undefined;
    this.pan?.connect(dest);
    this.level = bus(ctx, this.pan ?? dest, 0);
    this.filter = filter(ctx, 'lowpass', 500);
    this.filter.connect(this.level);
    this.exhaust = ctx.createOscillator();
    this.exhaust.setPeriodicWave(wave);
    this.exhaust.frequency.value = 36;
    this.exhaust.connect(this.filter);
    this.intake = ctx.createOscillator();
    this.intake.type = 'triangle';
    this.intake.frequency.value = 72;
    this.intake.detune.value = -9;
    this.intake.connect(bus(ctx, this.filter, .22));
    this.exhaust.start();
    this.intake.start();
  }

  set(t: number, rpm: number, cutoff: number, gain: number, pan = 0) {
    const cycle = clamp(rpm / 120, 32, 120);
    this.exhaust.frequency.setTargetAtTime(cycle, t, .034);
    this.intake.frequency.setTargetAtTime(2 * cycle, t, .05);
    this.filter.frequency.setTargetAtTime(cutoff, t, .061);
    this.level.gain.setTargetAtTime(gain, t, .048);
    this.pan?.pan.setTargetAtTime(pan, t, .075);
  }
}

export class GameAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private fx!: GainNode;
  private world!: GainNode;
  private band!: GainNode;
  private noise!: AudioBuffer;
  private engine!: Motor;
  private rivals: Motor[] = [];
  private loops: Record<string, { gain: GainNode; filter: BiquadFilterNode }> = {};
  private volume = .7;
  private muted = false;
  private music = true;
  private racing = false;
  private beat = 0;
  private nextBeat = 0;
  private heat = 0;
  private load = 0;
  private lastUpdate = 0;
  private lastHit = -1;
  private lastBoost = -1;
  private lastGear = -1;
  private sleepTimer = 0;
  private readonly beatLength = 60 / 120;

  onChange: () => void = () => {};
  get isMuted() { return this.muted || this.volume === 0; }
  get currentVolume() { return this.volume; }

  unlock() {
    clearTimeout(this.sleepTimer);
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume();
      this.setVolume(this.volume);
      return;
    }
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    // Lift bass without amplifying subsonics. Roll off the harsh presence band
    // before compression so a crash can't produce a piercing volume spike.
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -15;
    comp.knee.value = 14;
    comp.ratio.value = 3.5;
    comp.attack.value = .006;
    comp.release.value = .21;
    this.master = bus(ctx, ctx.destination, this.muted ? 0 : this.volume * .6);
    comp.connect(this.master);
    const mix = filter(ctx, 'highpass', 30);
    mix.connect(filter(ctx, 'lowshelf', 158, .7, 2.2))
      .connect(filter(ctx, 'highshelf', 1250, .7, -5.5))
      .connect(filter(ctx, 'lowpass', 3600)).connect(comp);
    this.fx = bus(ctx, mix, 0);
    this.world = bus(ctx, mix, 0);
    this.band = bus(ctx, mix, 0);

    const wave = motorWave(ctx);
    this.engine = new Motor(ctx, this.world, wave);
    for (let i = 0; i < 3; i++) this.rivals.push(new Motor(ctx, this.world, wave, true));

    this.noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const loop = (name: string, type: BiquadFilterType, hz: number) => {
      const s = ctx.createBufferSource();
      s.buffer = this.noise;
      s.loop = true;
      const f = filter(ctx, type, hz);
      const gain = bus(ctx, this.world, 0);
      s.connect(f).connect(gain);
      s.start(0, Math.random() * 1.5);
      this.loops[name] = { gain, filter: f };
    };
    loop('intake', 'lowpass', 300);
    loop('wind', 'bandpass', 340);
    loop('scrape', 'bandpass', 390);
    loop('jet', 'lowpass', 480);
    loop('charge', 'bandpass', 380);
    if (this.racing) this.setRacing(true);
    if (ctx.state === 'suspended') void ctx.resume();
  }

  setVolume(v: number) {
    this.volume = clamp(v, 0, 1);
    if (this.ctx) this.master.gain.setTargetAtTime(this.isMuted ? 0 : this.volume * .6, this.ctx.currentTime, .025);
    this.onChange();
  }
  setMusic(on: boolean) {
    this.music = on;
    if (this.ctx) this.band.gain.setTargetAtTime(on && this.racing ? .19 : 0, this.ctx.currentTime, .06);
  }
  toggleMute() {
    this.muted = !this.isMuted;
    this.setVolume(this.volume || .45);
    return this.muted;
  }
  setRacing(on: boolean) {
    this.racing = on;
    this.heat = this.load = this.beat = 0;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.nextBeat = t + .12;
    this.lastUpdate = t;
    this.lastHit = this.lastBoost = this.lastGear = -1;
    this.world.gain.cancelScheduledValues(t);
    this.world.gain.setTargetAtTime(on ? .52 : 0, t, on ? .22 : .035);
    this.fx.gain.setTargetAtTime(on ? .61 : 0, t, .025);
    this.setMusic(this.music);
  }
  hush() { this.setRacing(false); }
  suspend(on: boolean) {
    if (!this.ctx) return;
    clearTimeout(this.sleepTimer);
    if (on) {
      this.master.gain.setTargetAtTime(0, this.ctx.currentTime, .008);
      this.sleepTimer = window.setTimeout(() => void this.ctx?.suspend(), 60);
    } else this.unlock();
  }

  update(e: EngineState | null, rivals: RivalState[]) {
    const ctx = this.ctx;
    if (!this.racing || !e || !ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime, dt = clamp(t - this.lastUpdate, 0, .12);
    this.lastUpdate = t;
    this.load = damp(this.load, clamp(.68 * e.throttle + .32 * e.accel / 11, 0, 1), 10, dt);
    const speed = clamp(e.speed / 95, 0, 1.15);
    const open = this.load, rpm = e.rpm * (1 + .0025 * Math.sin(t * 36) + .0016 * Math.sin(t * 53));
    this.engine.set(t, rpm, 470 + 720 * open + .028 * rpm, .13 + .14 * open + (e.tunnel ? .018 : 0));
    const loop = (name: string, target: number, hz: number) => {
      const l = this.loops[name];
      l.gain.gain.setTargetAtTime(target, t, .065);
      l.filter.frequency.setTargetAtTime(hz, t, .09);
    };
    loop('intake', .08 + .17 * open, 260 + open * 490);
    loop('wind', speed * speed * .13, 220 + speed * 300);
    loop('scrape', .25 * e.scrape, 285 + speed * 250);
    loop('jet', e.boosting ? .28 : 0, 365 + speed * 325);
    loop('charge', e.charging ? .075 : 0, 330 + speed * 175);
    this.heat = speed;
    this.rivals.forEach((v, i) => {
      const r = rivals[i];
      if (!r) return v.set(t, 4200, 360, 0);
      const near = 1 / (1 + (r.dist * r.dist) / 160);
      const pitch = 1 + clamp(r.closing / 343, -.14, .14);
      v.set(t, r.rpm * pitch, 390 + near * 620, .105 * near, clamp(r.pan, -.75, .75));
    });
    if (this.music) this.sequence(ctx);
    else this.nextBeat = t + .05;
  }

  /** Short attack and a smooth tail, including on gear changes. */
  private envelope(t: number, gain: number, dur: number, attack: number, dest: AudioNode) {
    const node = bus(this.ctx!, dest, 0);
    node.gain.setValueAtTime(0, t);
    node.gain.linearRampToValueAtTime(gain, t + attack);
    node.gain.exponentialRampToValueAtTime(.0001, t + dur);
    node.gain.linearRampToValueAtTime(0, t + dur + .01);
    return node;
  }

  private tone(f0: number, f1: number, dur: number, gain: number, delay = 0, dest: AudioNode = this.fx, triangle = false) {
    const ctx = this.ctx;
    if (!ctx || !this.racing) return;
    const t = ctx.currentTime + delay, o = ctx.createOscillator();
    o.type = triangle ? 'triangle' : 'sine';
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    o.connect(this.envelope(t, gain, dur, .012, dest));
    o.start(t);
    o.stop(t + dur + .02);
  }

  private air(f0: number, f1: number, dur: number, gain: number, attack = .012, dest: AudioNode = this.fx, delay = 0) {
    const ctx = this.ctx;
    if (!ctx || !this.racing) return;
    const t = ctx.currentTime + delay, s = ctx.createBufferSource();
    s.buffer = this.noise;
    const f = filter(ctx, 'lowpass', f0, .72);
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    s.connect(f).connect(this.envelope(t, gain, dur, attack, dest));
    s.start(t, Math.random() * .7, dur + .02);
  }

  light() { this.tone(220, 218, .24, .2); this.tone(440, 438, .17, .055); }
  go() { this.tone(330, 440, .48, .21); this.tone(165, 220, .5, .19); }

  gear(up: boolean) {
    const t = this.ctx?.currentTime ?? 0;
    if (t - this.lastGear < .11) return;
    this.lastGear = t;
    this.air(up ? 540 : 400, 195, .16, .18);
    this.tone(up ? 112 : 98, up ? 66 : 149, .14, .105);
  }
  boost() {
    const t = this.ctx?.currentTime ?? 0;
    if (t - this.lastBoost < .34) return;
    this.lastBoost = t;
    this.air(260, 1180, .82, .42, .092);
    this.tone(69, 154, .55, .18, .02);
  }

  impact(speed: number, wall: boolean, pan: number) {
    const ctx = this.ctx;
    if (!ctx || !this.racing || ctx.currentTime - this.lastHit < .115) return;
    this.lastHit = ctx.currentTime;
    const k = clamp(speed / 18, .07, 1) ** .72;
    this.world.gain.setTargetAtTime(.52 - .18 * k, ctx.currentTime, .016);
    this.world.gain.setTargetAtTime(.52, ctx.currentTime + .075, .09);
    const out = ctx.createStereoPanner?.();
    if (out) {
      out.pan.value = clamp(pan, -.62, .62);
      out.connect(this.fx);
    }
    // Barrier: short damped knock. Bodywork: lower thump and a second panel flex.
    this.tone(wall ? 118 : 99, wall ? 58 : 49, .29 + .18 * k, k * .61, 0, out);
    this.air(wall ? 1130 : 760, 145, .18 + .23 * k, .52 * k, .009, out);
    this.tone(wall ? 198 : 163, 92, .15 + k * .08, .15 * k, .016, out, true);
    if (!wall && k > .35) this.air(590, 160, .19, k * .24, .015, out, .057);
  }
  good() { this.tone(294, 330, .15, .09); this.tone(440, 440, .22, .08, .075); }
  lap() { [55, 59, 62, 67].forEach((n, i) => this.tone(midi(n), midi(n), .31, .1, i * .09)); }

  private sequence(ctx: AudioContext) {
    const step = this.beatLength / 4;
    if (this.nextBeat < ctx.currentTime) this.nextBeat = ctx.currentTime + .012;
    while (this.nextBeat < ctx.currentTime + .13) {
      const n = this.beat, at = this.nextBeat - ctx.currentTime;
      const s = n % 16, bar = Math.floor(n / 16);
      const root = [40, 40, 36, 38, 40, 40, 43, 35][bar];
      const chord = [[0, 3, 7, 10], [0, 3, 7, 12], [0, 4, 7, 11], [0, 4, 7, 9]][bar % 4];
      if (s % 4 === 0) this.tone(112, 42, .27, .41, at, this.band);
      if (s === 4 || s === 12) this.air(1360, 440, .19, .18, .011, this.band, at);
      if (s % 4 === 2) this.air(2460, 880, .11, .115, .01, this.band, at);
      if (s % 4 === 2 || s === 11 || s === 15) {
        const f = midi(root + (s === 11 ? 7 : 0));
        this.tone(f, f, .32, .24, at, this.band, true);
      }
      if (s === 0) for (const i of chord.slice(0, 3)) {
        this.tone(midi(root + 12 + i), midi(root + 12 + i), 1.9, .09, at, this.band, true);
      }
      if (s === 0 || s === 6 || s === 12 || (s === 3 && this.heat > .58)) {
        const f = midi(root + 24 + chord[(n + bar) % 4]);
        this.tone(f, f, .47, .06, at, this.band);
      }
      this.beat = (n + 1) % 128;
      this.nextBeat += step;
    }
  }

  dispose() {
    clearTimeout(this.sleepTimer);
    void this.ctx?.close();
    this.ctx = null;
  }
}