import * as THREE from 'three';
import { GameAudio, type RivalState } from './Audio';
import { DRIVERS, TEAMS, resolveCarSpec, resolveTeam, teamOf, type CarCustom } from './brands';
import { CarModel, buildCarAssets, type CarAssets } from './car/CarModel';
import { loadFonts } from './fonts';
import { Fx } from './fx/Fx';
import { Input, type Action } from './Input';
import { DIFFICULTY, DAY_THEME, LEVELS, type Difficulty, type TimeMode } from './levels';
import { clamp, damp, lerp, makeRng, mod, smoothstep, wrapAngle } from './math';
import { FLAG, type AnyRoom, type CarState, type StartInfo } from './Net';
import { buildEnv } from './render/env';
import { Post } from './render/Post';
import { Reflection } from './render/Reflection';
import { Showroom } from './render/Showroom';
import { applyTheme, createShared, type Quality, type Shared } from './render/shared';
import { asphaltTexture, brandAtlas, noiseTexture, posterAtlas, tyreTexture } from './render/textures';
import { Car, noControls, type CarInit, type Controls } from './sim/Car';
import type { Contact } from './sim/contact';
import { Race, type RaceEvent } from './sim/Race';
import { Track, makePose } from './sim/Track';
import { load, save, type Best, type Save } from './store';
import { buildCity, type City } from './world/city';
import { MAX_CARS, buildTrackView, type TrackView } from './world/road';
import { buildSky } from './world/sky';

interface Preset { ratio: number; samples: number; mirror: number; mist: number }
const PRESET: Record<Quality, Preset> = {
  low: { ratio: 0.85, samples: 0, mirror: 0, mist: 24 },
  medium: { ratio: 1.15, samples: 2, mirror: 0, mist: 55 },
  high: { ratio: 1.5, samples: 2, mirror: 0.35, mist: 90 },
  ultra: { ratio: 2, samples: 4, mirror: 0.5, mist: 130 },
};

export interface OrderRow { id: string; code: string; colour: string; gap: number; local: boolean; finished: boolean; gone: boolean }
export interface Hud {
  clock: number; lit: number; started: boolean;
  speed: number; gear: number; rpm: number; energy: number; boosting: boolean; charging: boolean; slip: number;
  rank: number; total: number; lap: number; laps: number; lapTime: number; lastLap: number; bestLap: number;
  score: number; mult: number; wrongWay: boolean; finished: boolean;
  order: OrderRow[];
  dots: { x: number; z: number; colour: string; local: boolean }[];
}
export interface Popup { id: number; label: string; points?: number; tone: 'good' | 'bad' | 'info' }
export interface ResultRow {
  id: string; rank: number; name: string; code: string; team: number; colour: string; avatar?: string;
  time: number; best: number; local: boolean; status: 'done' | 'racing' | 'left';
}
export interface Results {
  level: number; laps: number; difficulty: Difficulty; online: boolean;
  rows: ResultRow[];
  rank: number; bestLap: number; record: boolean;
}

interface World { id: number; track: Track; view: TrackView; city: City; env: THREE.CubeTexture; time: TimeMode }
interface Actor { car: Car; model: CarModel; colour: THREE.Color; hex: string; avatar?: string }
type Mode = 'garage' | 'tour' | 'race';

export const CAMERAS = ['Chase', 'Far', 'T-Cam', 'Cockpit', 'Nose'];
const V = () => new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);
const WHITE = new THREE.Color(0.85, 0.93, 1);

export class Game {
  readonly input = new Input();
  readonly audio = new GameAudio();
  readonly save: Save = load();
  readonly hud: Hud = {
    clock: 0, lit: 0, started: false, speed: 0, gear: 1, rpm: 0, energy: 0, boosting: false, charging: false, slip: 0,
    rank: 1, total: 1, lap: 1, laps: 1, lapTime: 0, lastLap: 0, bestLap: 0, score: 0, mult: 1, wrongWay: false, finished: false,
    order: [], dots: [],
  };
  onPopup: (p: Popup) => void = () => {};
  onFinish: (r: Results) => void = () => {};
  onPause: () => void = () => {};
  onSave: () => void = () => {};
  paused = false;
  race: Race | null = null;

  private canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(55, 1, 0.3, 2600);
  private post: Post;
  private mirror = new Reflection();
  private shared!: Shared;
  private asphalt!: THREE.Texture;
  private posters!: THREE.Texture;
  private assets!: CarAssets;
  private fx!: Fx;
  private garage?: Showroom;
  private stage: HTMLElement | null = null;
  private dirty = true;
  private viewport = '';
  private disposed = false;
  private world: World | null = null;
  private timeMode: TimeMode = 'default';
  private actors: Actor[] = [];
  private hero: { model: CarModel; key: string; glowHex: string } | null = null;
  private show = new Car({ id: 'show', kind: 'local', name: '', code: '', team: 0, number: 1 });
  private mode: Mode = 'garage';
  private room: AnyRoom | null = null;
  private orbit = { yaw: -.94, targetYaw: -.94 };
  private offDrag: () => void = () => {};

  private raf = 0;
  private last = 0;
  private time = 0;
  private scale = 1;
  private auto: Quality;
  private frames = 0;
  private mirrorOn = true;
  private frameTime = 0;
  private goodWindows = 0;
  private portrait = false;

  private cam = { yaw: 0, fov: 55, shake: 0, roll: 0, fresh: true, tour: 0 };
  private recoil = { time: 1, side: 0, forward: 0 };
  private scrapeFor = 0;
  private scrapeLevel = 0;
  private boostFeel = 0;
  private nextFirework = 0;
  private fireworks = 0;
  private finishedAt = -1;
  private reported = false;
  private popId = 1;
  private orderIn = 0;
  private sendIn = 0;
  private fade = 0;
  private seed = 1;
  private pose = makePose();
  private tmp = V();
  private tmp2 = V();
  private look = V();
  private point = V();
  private normal = V();
  private observer: ResizeObserver;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.setPixelRatio(1);
    this.post = new Post(this.renderer);
    const phone = matchMedia('(pointer: coarse)').matches;
    this.auto = phone ? 'medium' : 'high';
    this.audio.setVolume(this.save.volume);
    this.audio.setMusic(this.save.music);
    this.syncControls();
    this.input.onAction = a => this.action(a);
    this.observer = new ResizeObserver(() => this.resize());
    this.observer.observe(canvas);
    this.bindOrbitDrag();
  }

  syncControls() {
    this.input.autoGas = this.save.autoGas;
    this.input.gyro.enabled = this.save.controlMode === 'gyro';
    this.input.gyro.sens = this.save.gyroSens;
  }

  private bindOrbitDrag() {
    let dragging = false, lastX = 0;
    const down = (e: PointerEvent) => {
      if (this.mode !== 'garage' || this.race) return;
      if (e.target !== this.canvas) return;
      dragging = true;
      lastX = e.clientX;
      this.canvas.setPointerCapture?.(e.pointerId);
      this.canvas.classList.add('rotating');
    };
    const move = (e: PointerEvent) => {
      if (!dragging) return;
      const dx = e.clientX - lastX;
      lastX = e.clientX;
      this.orbit.targetYaw += dx * (this.portrait ? .013 : .0075);
      this.dirty = true;
    };
    const up = () => { dragging = false; this.canvas.classList.remove('rotating'); };
    this.canvas.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    this.offDrag = () => {
      this.canvas.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }

  setShowcaseView(preset: 'home' | 'side' | 'front' | 'rear') {
    const map = { home: this.portrait ? -.66 : -.94, side: -Math.PI / 2, front: 0, rear: -Math.PI };
    this.orbit.targetYaw = map[preset];
    this.dirty = true;
  }

  setShowcaseFrame(element: HTMLElement | null) {
    if (this.stage) this.observer.unobserve(this.stage);
    this.stage = element;
    if (element) this.observer.observe(element);
    if (element) this.resize();
    this.dirty = true;
  }

  private showCar(dt: number) {
    if (!this.garage || !this.hero) return;
    const difference = wrapAngle(this.orbit.targetYaw - this.orbit.yaw);
    if (!this.dirty && Math.abs(difference) < .0001) return;
    this.dirty = false;
    this.assets.env.value = this.garage.probe;
    this.orbit.yaw = this.save.calm || Math.abs(difference) < .0005 ? this.orbit.targetYaw
      : this.orbit.yaw + difference * (1 - Math.exp(-dt * 13));
    this.show.th = this.orbit.yaw;
    this.hero.model.update(dt, this.show, 0, false, 0, true);
    const { clientWidth: w, clientHeight: h } = this.canvas;
    const bounds = this.stage?.getBoundingClientRect() ?? new DOMRect(w * .075, h * .185, w * .85, h * .54);
    this.garage.render(this.orbit.yaw, bounds);
  }

  get quality(): Quality { return this.save.quality === 'auto' ? this.auto : this.save.quality; }

  /** Load everything that is shared between circuits. */
  async boot(onStep: (f: number) => void) {
    const breathe = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
    onStep(0.06);
    const [image] = await Promise.all([Showroom.background(), loadFonts()]);
    if (this.disposed) return;
    onStep(0.22);
    await breathe();
    if (this.disposed) return;
    const aniso = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const brands = brandAtlas(aniso);
    this.shared = createShared(noiseTexture(aniso), brands);
    applyTheme(this.shared, LEVELS[0].theme);
    onStep(0.42);
    await breathe();
    if (this.disposed) return;
    this.assets = buildCarAssets(this.shared, brands, tyreTexture(aniso), aniso);
    const p = PRESET[this.quality];
    this.fx = new Fx(this.shared, 720, p.mist);
    this.scene.add(buildSky(this.shared), this.fx.lines.mesh, this.fx.mist, this.fx.dust);
    onStep(0.67);
    await breathe();
    if (this.disposed) return;
    this.garage = new Showroom(this.renderer, image);
    this.resize();
    this.setShowcaseView('home');
    this.orbit.yaw = this.orbit.targetYaw;
    this.setLivery();
    onStep(.91);
    await breathe();
    if (this.disposed) return;
    onStep(1);
    await breathe();
    if (this.disposed) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    this.offDrag();
    this.observer.disconnect();
    this.input.dispose();
    this.audio.dispose();
    this.room?.close();
    this.clearActors();
    this.hero?.model.dispose();
    this.garage?.dispose();
    this.dropWorld();
    if (this.assets) {
      const a = this.assets;
      for (const detail of ['hero', 'field'] as const) {
        const { parts, flap, helmet, helmetBand, visor } = a[detail];
        for (const geo of [...Object.values(parts), flap, helmet, helmetBand, visor]) geo?.dispose();
        for (const wheel of Object.values(a.wheels[detail])) Object.values(wheel).forEach(g => g.dispose());
      }
      for (const decal of [a.decals.geometry, a.decals.namePlates, a.decals.numbers, a.flapDecal]) decal.dispose();
      for (const tex of [a.brands, a.carbon, a.white, a.tyre, a.slick, a.hub, a.shared.uNoise.value, this.asphalt, this.posters]) tex?.dispose();
    }
    this.post.dispose();
    this.mirror.target.dispose();
    this.renderer.dispose();
  }

  persist() {
    save(this.save);
    this.onSave();
  }

  /* -------------------------------------------------------------------- set-up */

  private dropWorld() {
    if (!this.world) return;
    const w = this.world;
    this.scene.remove(w.view.road, w.view.side, w.city.group);
    w.view.dispose();
    w.city.dispose();
    w.env.dispose();
    this.world = null;
  }

  get level() { return this.world?.id ?? 0; }

  setLevel(id: number, grid = 6, time: TimeMode = this.timeMode) {
    if (this.world?.id === id && this.world.time === time) {
      this.world.view.uniforms.uGridN.value = grid;
      this.timeMode = time;
      return;
    }
    this.timeMode = time;
    this.dropWorld();
    this.asphalt ??= asphaltTexture(this.assets.aniso);
    this.posters ??= posterAtlas(this.auto === 'medium' ? 512 : 1024, this.assets.aniso);
    const def = LEVELS[id];
    const theme = time === 'day' ? DAY_THEME : def.theme;
    applyTheme(this.shared, theme, time === 'day' ? 0 : def.dusk, time === 'day' ? ([-.45, 1, .3] as [number, number, number]) : def.sunDir);
    this.shared.uDay.value = time === 'day' ? 1 : 0;
    this.shared.uFogDensity.value = time === 'day' ? 0.00075 : 0.0017;
    const track = new Track(def);
    const view = buildTrackView(track, this.shared, this.asphalt, grid);
    const city = buildCity(track, this.shared, this.posters, this.quality, time === 'day');
    const env = buildEnv(theme, time === 'day');
    if (this.assets) this.assets.env.value = env;
    this.scene.fog = new THREE.FogExp2(theme.fog, this.shared.uFogDensity.value);
    this.scene.add(view.road, view.side, city.group);
    this.world = { id, track, view, city, env, time };
    this.fx.reset();
    this.cam.fresh = true;
    this.fade = 0;
  }

  setLivery() {
    this.previewCustom(this.save.custom);
  }

  /** Live-update the hero car from a CarCustom spec (used in Customise studio and Home showcase). */
  previewCustom(custom: CarCustom) {
    if (!this.assets) return;
    const fallbackName = this.save.name || 'RACER';
    const key = JSON.stringify([custom, fallbackName]);
    if (this.hero && this.hero.key === key) {
      if (this.mode !== 'race' && this.actors.length === 0) this.useShowcase();
      return;
    }
    if (this.mode === 'garage') this.clearActors();
    this.hero?.model.dispose();
    const resolved = resolveCarSpec(custom, custom.number || 1, fallbackName);
    this.hero = {
      model: new CarModel(this.assets, custom, resolved.number, 'hero', fallbackName),
      key,
      glowHex: resolved.team.glow,
    };
    if (this.mode !== 'race') this.useShowcase();
  }

  private useShowcase() {
    this.clearActors();
    if (!this.hero) return;
    this.hero.model.onboard = false;
    this.hero.model.reset();
    this.garage?.scene.add(this.hero.model.group);
    this.dirty = true;
    this.actors = [{ car: this.show, model: this.hero.model, colour: this.hero.model.glow, hex: this.hero.glowHex }];
  }

  private clearActors() {
    for (const a of this.actors) {
      if (a.model === this.hero?.model) a.model.group.removeFromParent();
      else a.model.dispose();
    }
    this.actors = [];
  }

  /** Menu background: the car on the grid, or a flight around the circuit. */
  showcase(kind: 'garage' | 'tour') {
    if (this.mode === kind && !this.race) return;
    this.race = null;
    this.mode = kind;
    this.paused = false;
    this.input.racing = false;
    this.canvas.classList.remove('racing');
    this.input.reset();
    this.audio.setRacing(false);
    this.cam.fresh = true;
    this.fade = 0;
    this.fx.reset();
    if (this.hero) this.hero.model.onboard = false;
    this.useShowcase();
    this.resize();
  }

  /* ---------------------------------------------------------------------- race */

  raceBots(level: number, difficulty: Difficulty, laps?: number, time: TimeMode = 'default') {
    const def = LEVELS[level];
    const myCustom = this.save.custom;
    this.seed = Math.floor(Math.random() * 1e6);
    const r = makeRng(this.seed);
    const teams = TEAMS.map((_, i) => i).filter(i => i !== teamOf(myCustom.team)).sort(() => r() - 0.5);
    const drivers = [...DRIVERS].sort(() => r() - 0.5);
    const slots: { init: CarInit; custom?: CarCustom; avatar?: string }[] = Array.from({ length: def.rivals }, (_, i) => ({
      init: {
        id: `B${i}`, kind: 'bot', name: drivers[i].name, code: drivers[i].code, team: teams[i % teams.length], number: drivers[i].number,
        pace: 1.02 - (i / Math.max(1, def.rivals - 1)) * 0.05,
      },
      avatar: `preset:${(i + 1) % 8}`,
    }));
    const name = this.save.name || 'You';
    slots.push({
      init: { id: 'me', kind: 'local', name, code: codeOf(name), team: myCustom.team, number: myCustom.number || 1 },
      custom: myCustom,
      avatar: this.save.avatar,
    });
    this.begin(level, laps ?? def.laps, difficulty, slots, this.seed, true, null, time);
    this.paused = false;
  }

  /**
   * Builds a multiplayer match while downloading/constructing each player's temporary
   * customisation data in memory for this match only, driving the wheel loading progress.
   */
  async prepareFriendsMatch(m: StartInfo, room: AnyRoom, onProgress: (f: number) => void): Promise<void> {
    const pause = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
    onProgress(0.1);
    await pause(240);
    const slots = m.grid.map(g => ({
      init: {
        id: g.id,
        kind: (g.id === room.me ? 'local' : g.bot ? 'bot' : 'remote') as CarInit['kind'],
        name: g.name,
        code: g.code,
        team: g.team,
        number: g.number,
        pace: g.pace,
      },
      custom: g.custom,
      avatar: g.avatar,
    }));
    onProgress(0.32);
    this.setLevel(m.level, slots.length, m.timeMode ?? 'default');
    onProgress(0.56);
    await pause(300);
    this.paused = true;
    this.begin(m.level, m.laps || LEVELS[m.level].laps, m.difficulty, slots, m.seed, room.isHost, room, m.timeMode ?? 'default');
    onProgress(0.84);
    await pause(340);
    room.onCars = c => this.receive(c);
    room.onGo = () => { this.paused = false; this.last = performance.now(); };
    room.onLeft = (id, name) => {
      const c = this.race?.cars.find(x => x.id === id);
      if (!c || c.finished) return;
      c.gone = true;
      this.pop(`${name || c.name} left the race`, undefined, 'info');
    };
    onProgress(1);
    await pause(260);
    room.ready();
  }

  private begin(
    level: number,
    laps: number,
    difficulty: Difficulty,
    slots: { init: CarInit; custom?: CarCustom; avatar?: string }[],
    seed: number,
    host: boolean,
    room: AnyRoom | null,
    time: TimeMode = 'default',
  ) {
    const def = LEVELS[level];
    this.room = room;
    this.mode = 'race';
    this.frames = this.frameTime = this.goodWindows = 0;
    this.canvas.classList.add('racing');
    this.setLevel(level, slots.length, time);
    this.resize();
    this.clearActors();
    const world = this.world!;
    this.assets.env.value = world.env;
    world.view.uniforms.uGridN.value = slots.length;
    this.race = new Race({
      level: def,
      track: world.track,
      cars: slots.map(s => s.init),
      laps: Math.max(1, Math.min(6, laps)),
      difficulty,
      seed,
      host,
      online: !!room,
      intro: 4.6,
    });
    this.actors = this.race.cars.map((car, idx) => {
      const slot = slots[idx];
      let model: CarModel;
      let hex: string;
      if (car.kind === 'local') {
        this.previewCustom(slot.custom ?? this.save.custom);
        model = this.hero!.model;
        model.reset();
        hex = this.hero!.glowHex;
      } else if (slot.custom) {
        // Temporary customisation built in memory for this match only
        const resolved = resolveCarSpec(slot.custom, car.number, car.name);
        model = new CarModel(this.assets, slot.custom, resolved.number, 'field', car.name);
        hex = resolved.team.glow;
      } else {
        const last = car.name.split(' ').pop() || car.code;
        model = new CarModel(this.assets, car.team, car.number, 'field', last);
        hex = resolveTeam(car.team).glow;
      }
      this.scene.add(model.group);
      return { car, model, colour: model.glow, hex, avatar: slot.avatar };
    });
    this.fx.reset();
    this.finishedAt = -1;
    this.reported = false;
    this.fireworks = 0;
    this.recoil.time = 1;
    this.scrapeFor = this.cam.shake = this.boostFeel = this.cam.roll = 0;
    this.input.reset();
    this.cam.fresh = true;
    this.fade = 0;
    this.input.racing = true;
    this.syncControls();
    this.last = performance.now();
    this.audio.setRacing(true);
    this.updateHud(true);
  }

  quit() {
    if (this.room) {
      this.room.onCars = () => {};
      this.room.onLeft = () => {};
      this.room.onGo = () => {};
    }
    this.room = null;
    this.race = null;
    this.mode = 'tour';
    this.setShowcaseView('home');
    this.showcase('garage');
    this.setLivery();
  }

  setPaused(p: boolean) {
    if (!this.race) return;
    this.input.reset();
    if (this.race.online) return;
    this.paused = p;
    this.dirty = true;
    this.audio.suspend(p);
    this.last = performance.now();
  }

  private action(a: Action) {
    if (!this.race) {
      if (a === 'mute') this.audio.toggleMute();
      return;
    }
    if (a === 'pause') this.onPause();
    else if (a === 'camera') this.nextCamera();
    else if (a === 'reset') this.race.reset();
    else if (a === 'mute') this.audio.toggleMute();
    else if (!this.race.online && this.race.clock < this.race.lightsAt[0] - 1) this.race.skipIntro();
  }
  nextCamera() {
    this.dirty = true;
    this.save.camera = (this.save.camera + 1) % CAMERAS.length;
    this.cam.fresh = true;
    this.persist();
    this.pop(`${CAMERAS[this.save.camera]} camera`, undefined, 'info');
  }

  private pop(label: string, points: number | undefined, tone: Popup['tone']) {
    this.onPopup({ id: this.popId++, label, points, tone });
  }

  /* ------------------------------------------------------------------- network */

  private pack(c: Car): CarState {
    const r = (v: number, k: number) => Math.round(v * k) / k;
    const flags = (c.boosting ? FLAG.boost : 0) | (c.brake > 0.1 ? FLAG.brake : 0) | (c.gone ? FLAG.gone : 0);
    const vd = c.kind === 'local' ? c.vf * Math.sin(c.rel) + c.vl * Math.cos(c.rel) : c.vd;
    const vt = c.kind === 'local' ? c.vf * Math.cos(c.rel) - c.vl * Math.sin(c.rel) : c.vf;
    return [c.id, r(c.progress, 100), r(c.d, 100), r(vd, 100), r(c.rel, 1000), r(vt, 100), r(c.steer, 100), flags, Math.round(c.energy),
      c.kind === 'local' ? this.race!.score : c.score, c.lapsDone, r(c.finishTime, 1000), r(c.bestLap, 1000)];
  }
  private receive(list: CarState[]) {
    const race = this.race;
    if (!race) return;
    for (const [id, progress, d, vd, rel, vf, steer, flags, energy, score, laps, finish, best] of list) {
      const c = race.cars.find(x => x.id === id);
      if (!c || c.kind === 'local' || (c.bot && race.host)) continue;
      c.net = { at: race.clock, progress, d, vd, rel, vf };
      c.steer = steer;
      c.boosting = !!(flags & FLAG.boost);
      c.brake = flags & FLAG.brake ? 1 : 0;
      if (flags & FLAG.gone) c.gone = true;
      c.energy = energy;
      c.score = score;
      c.lapsDone = laps;
      c.bestLap = best;
      if (finish > 0 && !c.finished) {
        c.finished = true;
        c.finishTime = finish;
      }
    }
  }

  /* ---------------------------------------------------------------------- loop */

  private loop = (now: number) => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const real = (now - this.last) / 1000;
    this.last = now;
    if (real <= 0) return;
    this.tick(Math.min(real, 0.1));
    if (this.mode === 'race' && !this.paused) this.tune(real);
  };

  tick(dt: number) {
    if (this.mode === 'garage') return this.showCar(dt);
    if (!this.world) return;
    if (this.paused && !this.dirty) return;
    this.dirty = false;
    if (!this.paused) this.simulate(dt);
    this.present(this.paused ? 0 : dt);
  }

  simulate(dt: number, ctl: Controls = this.input.read()) {
    this.time += dt;
    this.shared.uTime.value = this.time;
    const race = this.race;
    if (!race) return;
    race.advance(dt, race.local?.finished ? noControls() : ctl);
    for (const e of race.events) this.handle(e);
    race.events.length = 0;

    if (this.room) {
      this.sendIn -= dt;
      if (this.sendIn <= 0) {
        this.sendIn = 1 / 22;
        this.room.cars(this.room.isHost ? race.cars.map(c => this.pack(c)) : race.local ? [this.pack(race.local)] : []);
      }
    }
    const me = race.local;
    if (me?.finished && this.finishedAt < 0) this.finishedAt = this.time;
    if (this.finishedAt >= 0 && !this.reported && this.time - this.finishedAt > 3.4) {
      this.reported = true;
      if (!race.online) {
        race.settle();
        this.fade = 0;
        this.cam.fresh = true;
      }
      this.onFinish(this.results(true));
    }
  }

  private handle(e: RaceEvent) {
    const race = this.race!, me = race.local;
    const near = (c: Car) => this.camera.position.distanceTo(this.tmp.set(c.x, c.y, c.z)) < 130;
    const model = (c: Car) => this.actors.find(a => a.car === c);
    switch (e.type) {
      case 'light':
        this.audio.light();
        break;
      case 'go':
        this.audio.go();
        this.cam.shake = 0.25;
        break;
      case 'launch':
        this.boostFeel = 1;
        this.audio.boost();
        break;
      case 'wall': {
        if (!near(e.car)) break;
        this.fx.impact(e);
        this.crash(e, e.car, 1, true);
        break;
      }
      case 'scrape': {
        if (e.car === me) {
          this.scrapeFor = .16;
          this.scrapeLevel = clamp(Math.hypot(e.vx, e.vz) / 80, .1, 1);
        }
        if (near(e.car)) this.fx.impact(e);
        break;
      }
      case 'contact': {
        if (!near(e.a)) break;
        this.fx.impact(e);
        this.crash(e, e.a, 1, false);
        this.crash(e, e.b, -1, false);
        break;
      }
      case 'gear':
        if (e.car === me) {
          this.audio.gear(e.up);
          if (e.up) this.cam.shake = Math.max(this.cam.shake, 0.08);
        }
        if (!e.up && near(e.car) && e.car.vf > 32) model(e.car)?.model.shiftFlame();
        break;
      case 'boost':
        if (e.car === me) {
          this.audio.boost();
          this.cam.shake = Math.max(this.cam.shake, 0.3);
        }
        break;
      case 'charge':
        if (e.car === me) this.audio.good();
        break;
      case 'lap':
        if (e.car !== me) break;
        if (!e.car.finished) {
          this.audio.lap();
          if (e.final) this.pop('Final lap', undefined, 'info');
        }
        break;
      case 'finish':
        if (e.car === me) {
          this.audio.hush();
          this.pop(me.rank === 1 ? 'You win' : `Finished P${me.rank}`, undefined, 'good');
          if (me.rank <= 3) this.fireworks = 14;
          this.cam.fresh = true;
          this.cam.tour = 0;
        }
        break;
      case 'points':
        break;
      default:
    }
  }

  private crash(e: Contact, car: Car, sign: number, wall: boolean) {
    const k = clamp(e.impact / (wall ? 19 : 23), .06, 1);
    const sn = Math.sin(car.th), cs = Math.cos(car.th);
    const side = (cs * e.nx - sn * e.nz) * sign;
    const forward = (sn * e.nx + cs * e.nz) * sign;
    this.actors.find(a => a.car === car)?.model.deflect(side * k, forward * k);
    if (car !== this.race?.local || car.finished) return;
    this.audio.impact(e.impact, wall, -side * .48);
    if (this.recoil.time > .115) {
      this.recoil = { time: 0, side: side * k, forward: forward * k };
      if (k > .28 && this.input.touch.inUse && !this.save.calm) navigator.vibrate?.(Math.round(9 + k * 19));
    }
  }

  /** Positions only: the table is ordered by who crossed the line first. */
  results(final = false): Results {
    const race = this.race!, me = race.local!;
    const actorOf = (c: Car) => this.actors.find(a => a.car === c);
    const out: Results = {
      level: race.level.id, laps: race.laps, difficulty: race.diff.id, online: race.online,
      rows: race.order.map(c => {
        const act = actorOf(c);
        return {
          id: c.id, rank: c.rank, name: c.name, code: c.code, team: c.team,
          colour: act?.hex ?? resolveTeam(c.team).glow,
          avatar: act?.avatar,
          time: c.finishTime, best: c.bestLap, local: c === me,
          status: c.gone ? 'left' : c.finished ? 'done' : 'racing',
        };
      }),
      rank: me.rank, bestLap: me.bestLap, record: false,
    };
    if (final && !race.online && me.bestLap > 0) {
      const key = String(race.level.id), old: Best | undefined = this.save.best[key];
      out.record = !old?.lap || me.bestLap < old.lap;
      this.save.best[key] = {
        lap: old?.lap ? Math.min(old.lap, me.bestLap) : me.bestLap,
        rank: old ? Math.min(old.rank, me.rank) : me.rank,
      };
      this.persist();
    }
    return out;
  }

  /* ------------------------------------------------------------------- picture */

  private present(dt: number) {
    const w = this.world!, track = w.track, race = this.race, u = w.view.uniforms;
    const me = race?.local ?? null;
    this.fade = Math.min(1, this.fade + dt * 1.8);
    w.view.lit.value = !race ? 0 : !race.started ? race.lit : race.clock < 1.5 ? 6 : 0;

    const cam = this.camera.position;

    /* cars */
    const tunnel = (c: Car) => track.inTunnel(c.s);
    this.actors.forEach((a, i) => {
      const c = a.car, far = cam.distanceTo(this.tmp.set(c.x, c.y, c.z));
      a.model.group.visible = !c.gone;
      a.model.update(dt, c, track.hw, tunnel(c), far);
      if (i < MAX_CARS) {
        const on = !c.gone;
        u.uCar.value[i].set(on ? c.x : 1e5, on ? c.z : 1e5, Math.sin(c.th), Math.cos(c.th));
        u.uCarInfo.value[i].set(c.y, c.brake > 0.1 ? 0.55 : 0.08, c.boosting ? 1.0 : 0.05, 0);
        u.uCarCol.value[i].copy(a.colour);
      }
    });
    for (let i = this.actors.length; i < MAX_CARS; i++) u.uCar.value[i].set(1e5, 1e5, 0, 1);

    // Camera after the cars: onboard and T-cam then use this frame's transform.
    this.moveCamera(dt);
    cam.copy(this.camera.position);

    this.effects(dt);

    /* road */
    const lead = me ?? this.show;
    u.uHead.value.set(lead.x, lead.z, Math.sin(lead.th), Math.cos(lead.th));
    u.uHeadOn.value = this.mode === 'tour' ? 0 : 1;
    u.uGuide.value = damp(u.uGuide.value, race && this.save.guide && !me?.finished && race.clock > -2 ? 1 : 0, 3, dt);
    u.uSpeed.value = me?.vf ?? 0;

    /* screen effects */
    const speed = me ? me.vf : 0;
    this.boostFeel = damp(this.boostFeel, me?.boosting ? 1 : 0, me?.boosting ? 7 : 3, dt);
    const p = this.post.u, soft = this.save.calm ? 0.3 : 1;
    const riding = race && !me?.finished && this.finishedAt < 0 && this.quality !== 'low';
    p.uTime.value = this.time % 100;
    p.uBlur.value = riding ? soft * (smoothstep(55, 105, speed) * 0.028 + this.boostFeel * 0.055) : 0;
    p.uSplit.value = riding ? soft * (this.boostFeel * 0.0038 + smoothstep(70, 110, speed) * 0.0008) : 0;
    p.uFade.value = smoothstep(0, 1, this.fade);
    p.uCalm.value = race ? 0 : 1;

    this.updateHud(false, dt);
    this.updateSound();
    this.render();
  }

  private render() {
    const w = this.world!, preset = PRESET[this.quality];
    this.camera.updateMatrixWorld();
    const mirror = preset.mirror > 0 && this.mirrorOn && !w.track.def.mud;
    w.view.uniforms.uReflOn.value = mirror ? 1 : 0;
    if (mirror) {
      const hide = [w.view.road, this.fx.mist, this.fx.dust, this.fx.lines.mesh];
      const was = hide.map(m => m.visible);
      hide.forEach(m => (m.visible = false));
      this.mirror.render(this.renderer, this.scene, this.camera, this.point, this.normal);
      hide.forEach((m, i) => (m.visible = was[i]));
      w.view.uniforms.uRefl.value = this.mirror.target.texture;
      w.view.uniforms.uReflMat.value.copy(this.mirror.matrix);
    }
    this.post.render(this.scene, this.camera);
  }

  private moveCamera(dt: number) {
    const w = this.world!, t = w.track, race = this.race, cam = this.camera;
    const c = race?.local ?? this.show;
    const near = (v: number) => { if (cam.near !== v) { cam.near = v; cam.updateProjectionMatrix(); } };
    let fov = 55;
    this.cam.shake = Math.max(0, this.cam.shake - dt * 2.4);
    cam.up.copy(UP);

    if (this.mode === 'tour') {
      this.cam.tour += dt * 58;
      const s = mod(this.cam.tour, t.length);
      const p = t.poseAt(s, this.pose);
      const sway = Math.sin(this.time * 0.35) * 9;
      const at = this.tmp.set(p.x + p.nx * sway - p.tx * 6, p.y + 17 + Math.sin(this.time * 0.27) * 5, p.z + p.nz * sway - p.tz * 6);
      if (t.inTunnel(s)) at.y = p.y + 4.6;
      const q = t.poseAt(s + 48, this.pose);
      const k = this.cam.fresh ? 1 : 1 - Math.exp(-dt * 2.6);
      cam.position.lerp(at, k);
      this.look.lerp(this.tmp2.set(q.x, q.y + 1, q.z), k);
      cam.lookAt(this.look);
      cam.rotateZ(clamp(q.k * 9, -0.2, 0.2));
      fov = 62;
      near(0.6);
      t.project(cam.position.x, cam.position.z, Math.floor(s / t.ds) % t.n, this.proj);
      t.poseAt(this.proj.s, this.pose);
    } else if (race && this.finishedAt >= 0) {
      if (this.hero) this.hero.model.onboard = false;
      const a = c.th + 2.4 + (this.time - this.finishedAt) * 0.32;
      const R = 7.4;
      cam.position.set(c.x + Math.sin(a) * R, c.y + 1.5, c.z + Math.cos(a) * R);
      t.project(cam.position.x, cam.position.z, c.i, this.proj);
      const lim = t.hw - 0.7;
      if (Math.abs(this.proj.d) > lim) {
        const p = t.poseAt(this.proj.s, this.pose), d = Math.sign(this.proj.d) * lim;
        cam.position.x = p.x + p.nx * d;
        cam.position.z = p.z + p.nz * d;
      }
      cam.lookAt(c.x, c.y + 0.7, c.z);
      fov = 52;
      near(0.2);
      t.poseAt(c.s, this.pose);
    } else if (race) {
      fov = this.follow(dt, c, race);
      t.poseAt(c.s, this.pose);
    }
    this.cam.fresh = false;

    /* the mirror lies in the road under the car or camera */
    const p = this.pose;
    this.point.set(p.x, p.y + 0.01, p.z);
    this.tmp.set(p.tx, p.slope, p.tz).normalize();
    this.normal.set(p.nx, -Math.tan(p.bank), p.nz).normalize();
    this.normal.crossVectors(this.tmp, this.normal.clone()).normalize();

    if (this.cam.shake > 0 && dt > 0) {
      const k = this.cam.shake * this.cam.shake * (this.save.calm ? 0.25 : 1);
      cam.rotateX(Math.sin(this.time * 51) * .012 * k);
      cam.rotateZ(Math.sin(this.time * 46) * .016 * k);
    }
    const recoil = this.recoil;
    if (race && recoil.time < .52) {
      recoil.time += dt;
      const k = Math.sin(recoil.time * 31) * Math.exp(-recoil.time * 11) * (this.save.calm ? .18 : 1);
      cam.rotateZ(k * recoil.side * .024);
      cam.rotateX(-k * recoil.forward * .017);
      cam.translateX(-k * recoil.side * .045);
    }
    if (this.portrait) fov = Math.min(100, fov * 1.22);
    if (Math.abs(cam.fov - fov) > 0.01) {
      cam.fov = fov;
      cam.updateProjectionMatrix();
    }
  }
  private proj = { s: 0, d: 0, i: 0 };

  /** Race cameras. Returns the field of view. */
  private follow(dt: number, c: Car, race: Race) {
    const cam = this.camera, t = this.world!.track;
    const near = (v: number) => { if (cam.near !== v) { cam.near = v; cam.updateProjectionMatrix(); } };
    const f = (a: number) => ({ x: Math.sin(a), z: Math.cos(a) });
    const hero = this.hero!.model;
    const speed = Math.max(0, c.vf);
    const back = this.input.lookBack ? Math.PI : 0;
    const intro = race.clock - (race.lightsAt[0] - 0.6);

    if (intro < 0) {
      hero.onboard = false;
      const left = -intro / 4.6; // 1 to 0
      near(0.3);
      if (left > 0.62) {
        /* drop out of the storm onto the grid */
        const k = smoothstep(1, 0.62, left);
        const p = t.poseAt(c.s + lerp(150, 60, k), this.pose);
        cam.position.set(p.x + p.nx * lerp(20, 6, k), p.y + lerp(46, 7, k), p.z + p.nz * lerp(20, 6, k));
        const q = t.poseAt(t.length - 24, this.pose);
        cam.lookAt(q.x, q.y + 1, q.z);
        return 52;
      }
      if (left > 0.28) {
        /* low along the line of cars */
        const k = 1 - (left - 0.28) / 0.34;
        const p = t.poseAt(lerp(t.length - 4, c.s + 7, k), this.pose);
        cam.position.set(p.x - p.nx * 6.4, p.y + 0.75, p.z - p.nz * 6.4);
        const q = t.poseAt(lerp(t.length - 14, c.s - 1, k), this.pose);
        cam.lookAt(q.x + q.nx * 1.5, q.y + 0.6, q.z + q.nz * 1.5);
        return 46;
      }
      this.cam.yaw = c.th + (left / 0.28) * 0.9;
      const o = f(this.cam.yaw);
      cam.position.set(c.x - o.x * 7.4, c.y + 1.4 + left * 3, c.z - o.z * 7.4);
      cam.lookAt(c.x, c.y + 0.9, c.z);
      return 54;
    }

    const kind = this.save.camera;
    hero.onboard = kind === 3;
    if (kind < 2) {
      const drift = c.vf > 8 ? Math.atan2(c.vl, c.vf) * 0.55 : 0;
      const want = c.th + drift;
      if (this.cam.fresh) this.cam.yaw = want;
      this.cam.yaw += wrapAngle(want - this.cam.yaw) * (1 - Math.exp(-dt * 8.5));
      const o = f(this.cam.yaw + back);
      const dist = (kind === 0 ? (this.portrait ? 7.05 : 5.9) : 9.4) + speed * .009 + this.boostFeel * .5;
      const high = kind === 0 ? 2.05 : 3.5;
      cam.position.set(c.x - o.x * dist, c.y - c.slope * dist * (back ? -1 : 1) + high, c.z - o.z * dist);
      t.project(cam.position.x, cam.position.z, c.i, this.proj);
      const lim = t.hw - 0.45;
      if (Math.abs(this.proj.d) > lim) {
        const p = t.poseAt(this.proj.s, this.pose), d = Math.sign(this.proj.d) * lim;
        cam.position.x = p.x + p.nx * d;
        cam.position.z = p.z + p.nz * d;
      }
      this.cam.roll = damp(this.cam.roll, clamp(-c.om * 0.035, -0.05, 0.05), 5, dt);
      const ahead = kind === 0 ? 11 : 18;
      cam.lookAt(c.x + o.x * ahead, c.y + c.slope * ahead * (back ? -1 : 1) + 0.55, c.z + o.z * ahead);
      cam.rotateZ(-this.cam.roll);
      near(0.3);
    } else {
      const m = hero.group.matrix;
      if (kind === 2) this.tmp.set(0, 1.27, -0.72);
      else if (kind === 3) this.tmp.set(0, .978, -.125);
      else this.tmp.set(0, 0.52, 2.35);
      cam.position.copy(this.tmp).applyMatrix4(m);
      this.tmp.set(-c.steer * .3, kind === 3 ? .05 : .3, 14).applyMatrix4(m);
      if (back) this.tmp.set(0, 1.0, -9).applyMatrix4(m);
      this.tmp2.set(0, 1, 0).transformDirection(m);
      cam.up.copy(this.tmp2);
      cam.lookAt(this.tmp);
      near(0.06);
    }
    if (c.kerb && speed > 15) this.cam.shake = Math.max(this.cam.shake, 0.22);
    if (this.scrapeFor > 0) this.cam.shake = Math.max(this.cam.shake, 0.3);
    if (this.boostFeel > 0.5) this.cam.shake = Math.max(this.cam.shake, 0.16);
    const base = kind === 0 ? 55 : kind === 1 ? 52 : kind === 2 ? 62 : kind === 3 ? 66 : 68;
    this.cam.fov = damp(this.cam.fresh ? base : this.cam.fov, base + speed * 0.07 + this.boostFeel * 6, 6, dt);
    return this.cam.fov;
  }

  private effects(dt: number) {
    const w = this.world!, fx = this.fx, t = w.track, race = this.race, cam = this.camera.position;
    const theme = this.shared;
    fx.lines.begin();

    if (dt > 0) {
      for (const a of this.actors) {
        const c = a.car;
        if (c.gone) continue;
        const v = c.vf, dist = cam.distanceTo(this.tmp.set(c.x, c.y, c.z));
        if (dist > 120) continue;
        if (c.boosting) {
          fx.trail(c.id + 'L', a.model.tips[0].x, a.model.tips[0].y, a.model.tips[0].z, dt);
          fx.trail(c.id + 'R', a.model.tips[1].x, a.model.tips[1].y, a.model.tips[1].z, dt);
        } else {
          fx.dropTrail(c.id + 'L');
          fx.dropTrail(c.id + 'R');
        }
        if (v > 21 && (t.def.mud || c.brake > .6 || Math.abs(c.vl) > 5) && Math.random() < dt * 7) {
          const sn = Math.sin(c.th), cs = Math.cos(c.th), side = Math.random() < .5 ? .8 : -.8;
          const dust = this.tmpCol.set(t.def.mud ? 0x875039 : 0x878a8c);
          fx.puff(c.x - sn * 2 + cs * side, c.y + .09, c.z - cs * 2 - sn * side,
            sn * v * .47, .43, cs * v * .47, .17, .95, .35, dust, .085);
        }
      }
      this.scrapeFor -= dt;

      if (this.fireworks > 0) {
        this.nextFirework -= dt;
        if (this.nextFirework <= 0) {
          this.nextFirework = 0.22 + Math.random() * 0.25;
          this.fireworks--;
          const c = race?.local ?? this.show, dir = this.camera.getWorldDirection(this.tmp2);
          const pal = [theme.uColA.value, theme.uColB.value, this.hero!.model.glow, WHITE];
          fx.firework(c.x + dir.x * 60 + (Math.random() - 0.5) * 70, c.y + 26 + Math.random() * 20, c.z + dir.z * 60 + (Math.random() - 0.5) * 70, pal[Math.floor(Math.random() * 4)], 60);
        }
      }
    }

    for (const a of this.actors) {
      const c = a.car;
      if (!c.boosting || c.gone || cam.distanceTo(this.tmp.set(c.x, c.y, c.z)) > 120) continue;
      fx.drawTrail(c.id + 'L', a.colour, .32, .018);
      fx.drawTrail(c.id + 'R', a.colour, .32, .018);
    }

    fx.update(dt);
    fx.lines.end();
  }

  private tmpCol = new THREE.Color();

  private updateHud(force: boolean, dt = 0) {
    const race = this.race, h = this.hud;
    if (!race) return;
    const me = race.local!;
    h.clock = race.clock;
    h.lit = race.lit;
    h.started = race.started;
    h.speed = Math.round(me.kmh);
    h.gear = me.vf < -0.5 ? -1 : !race.started ? 0 : me.gear;
    h.rpm = clamp((me.rpm - 4000) / 8000, 0, 1);
    h.energy = me.energy;
    h.boosting = me.boosting;
    h.charging = me.charging;
    h.slip = me.slip;
    h.rank = me.rank;
    h.total = race.cars.filter(c => !c.gone).length;
    h.laps = race.laps;
    h.lap = clamp(me.lapsDone + 1, 1, race.laps);
    h.lapTime = race.started ? (me.finished ? me.lastLap : race.clock - me.lapStart) : 0;
    h.lastLap = me.lastLap;
    h.bestLap = me.bestLap;
    h.score = race.score;
    h.mult = race.mult;
    h.wrongWay = race.wrongWay > 0.8;
    h.finished = me.finished;
    this.orderIn -= dt;
    if (force || this.orderIn <= 0) {
      this.orderIn = 0.12;
      const lead = race.order[0];
      const colour = (c: Car) => this.actors.find(a => a.car === c)?.hex ?? '#fff';
      h.order = race.order.map(c => ({
        id: c.id, code: c.code, colour: colour(c), local: c === me, finished: c.finished, gone: c.gone,
        gap: c === lead ? 0 : c.finished && lead.finished ? c.finishTime - lead.finishTime : (lead.progress - c.progress) / Math.max(c.vf, 25),
      }));
      h.dots = race.cars.filter(c => !c.gone).map(c => ({ x: -c.x, z: -c.z, colour: colour(c), local: c === me }));
    }
  }

  private updateSound() {
    const race = this.race, me = race?.local;
    if (!race || !me) return this.audio.update(null, []);
    const t = this.world!.track;
    const dir = this.camera.getWorldDirection(this.tmp2);
    const rivals: RivalState[] = race.cars
      .filter(c => c !== me && !c.gone)
      .map(c => {
        const dx = c.x - this.camera.position.x, dz = c.z - this.camera.position.z, dist = Math.hypot(dx, dz) || 1;
        const vx = Math.sin(c.th) * c.vf - Math.sin(me.th) * me.vf, vz = Math.cos(c.th) * c.vf - Math.cos(me.th) * me.vf;
        return { rpm: c.rpm, dist, pan: (dz * dir.x - dx * dir.z) / dist * 1.0, closing: -(vx * dx + vz * dz) / dist };
      })
      .sort((a, b) => a.dist - b.dist)
      .slice(0, 3);
    this.audio.update(
      { rpm: me.rpm, throttle: me.throttle, accel: me.finished ? 0 : me.ax, speed: Math.abs(me.vf), boosting: me.boosting && !me.finished,
        scrape: this.scrapeLevel * clamp(this.scrapeFor / .08, 0, 1), charging: me.charging, tunnel: t.inTunnel(me.s) },
      rivals,
    );
  }

  /* ---------------------------------------------------------------- resolution */

  resize() {
    const w = this.canvas.clientWidth || window.innerWidth, h = this.canvas.clientHeight || window.innerHeight;
    if (!w || !h) return;
    const p = PRESET[this.quality];
    const studio = this.mode === 'garage';
    const ratio = studio ? Math.min(2048 / Math.max(w, h), Math.max(1, Math.min(devicePixelRatio, 1.6)))
      : Math.min(window.devicePixelRatio || 1, p.ratio) * (this.save.quality === 'auto' ? this.scale : 1);
    const W = Math.round(w * ratio), H = Math.round(h * ratio);
    const portrait = h > w * 1.05;
    if (portrait !== this.portrait) {
      this.portrait = portrait;
      if (studio) this.setShowcaseView('home');
    }
    if (this.canvas.width !== W || this.canvas.height !== H) this.renderer.setSize(W, H, false);
    if (studio) {
      const frame = this.stage?.getBoundingClientRect();
      const key = [W, H, frame?.x, frame?.y, frame?.width, frame?.height, this.save.quality].join(';');
      if (key === this.viewport) return;
      this.viewport = key;
      this.dirty = true;
      this.garage?.resize(W, H, Math.min(4, this.renderer.capabilities.maxSamples), this.save.quality !== 'low');
      return;
    }
    this.viewport = '';
    this.dirty = true;
    this.post.setSize(W, H, Math.min(p.samples, this.renderer.capabilities.maxSamples));
    this.camera.aspect = W / H;
    this.camera.updateProjectionMatrix();
    if (p.mirror) this.mirror.setSize(W * p.mirror, H * p.mirror);
    this.fx?.lines.res.value.set(W, H);
    if (this.world) this.world.city.uPx.value = H * 0.9;
  }

  setQuality(q: Save['quality']) {
    this.save.quality = q;
    this.mirrorOn = true;
    this.goodWindows = this.frames = this.frameTime = 0;
    this.scale = 1;
    this.resize();
    this.persist();
  }

  /** Auto mode trades resolution, then features, for a steady frame rate. */
  private tune(real: number) {
    if (this.save.quality !== 'auto' || document.hidden) return;
    // A persistently slow renderer needs the fallback even below 2 fps.
    // Ignore individual long frames during shader compilation or tab switches.
    this.frames++;
    this.frameTime += Math.min(.3, real);
    if (this.frameTime < 1.2 || this.frames < 5) return;
    const fps = this.frames / this.frameTime;
    this.frames = this.frameTime = 0;
    if (fps < 47) {
      this.goodWindows = 0;
      if (fps < 15 && this.auto !== 'low') {
        this.auto = 'low';
        this.scale = .8;
      } else if (this.mirrorOn && PRESET[this.auto].mirror > 0) this.mirrorOn = false;
      else if (this.scale > 0.62) this.scale = Math.max(0.6, this.scale * (fps < 32 ? 0.8 : 0.9));
      else if (this.auto !== 'low') {
        this.auto = this.auto === 'medium' ? 'low' : 'medium';
        this.scale = 0.85;
      } else return;
      this.resize();
    } else if (fps > 57 && this.scale < 1 && ++this.goodWindows > 4) {
      this.goodWindows = 0;
      this.scale = Math.min(1, this.scale * 1.07);
      this.resize();
    }
  }

  /** Test hook: run the race forward without drawing. */
  skip(seconds: number, ctl?: Controls) {
    for (let t = 0; t < seconds; t += 1 / 60) this.simulate(1 / 60, ctl);
  }
}

export const codeOf = (name: string) => (name.replace(/[^a-z0-9]/gi, '').slice(0, 3) || 'YOU').toUpperCase();
export { DIFFICULTY, LEVELS };
