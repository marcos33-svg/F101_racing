import { Peer, type DataConnection } from 'peerjs';
import type { CarCustom } from './brands';
import type { Difficulty } from './levels';

const PREFIX = 'f101-racing-v1-';
const LETTERS = 'ABCDEFGHJKLMNPRSTUVWXYZ';
export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;

export interface LobbyPlayer {
  id: string;
  name: string;
  avatar: string;
  custom: CarCustom;
}

export interface LobbyState {
  players: LobbyPlayer[];
  /** 0..3 = chosen circuit, -1 = Random circuit. */
  mapChoice: number;
  /** 1..6 laps. */
  laps: number;
  difficulty: Difficulty;
  bots: number;
  racing: boolean;
}

export interface GridSlot {
  id: string;
  name: string;
  code: string;
  avatar?: string;
  team: number;
  /** Temporary customisation synced for this match only. */
  custom?: CarCustom;
  number: number;
  bot: boolean;
  pace: number;
}

export interface StartInfo {
  level: number;
  laps: number;
  difficulty: Difficulty;
  seed: number;
  grid: GridSlot[];
}

/** id, progress, offset, road-normal speed, heading, road-tangent speed, steer, flags, energy, score, laps, finish time, best lap */
export type CarState = [string, number, number, number, number, number, number, number, number, number, number, number, number];
export const FLAG = { boost: 1, brake: 2, gone: 4 };

type Msg =
  | { t: 'hi'; name: string; avatar: string; custom: CarCustom }
  | { t: 'no'; why: string }
  | { t: 'lobby'; s: LobbyState; you: string }
  | { t: 'start'; m: StartInfo }
  | { t: 'ready' }
  | { t: 'go' }
  | { t: 's'; c: CarState }
  | { t: 'S'; c: CarState[] }
  | { t: 'left'; id: string }
  | { t: 'back' }
  | { t: 'p' };

interface Link { c: DataConnection; id: string; seen: number; ready: boolean }

const safeAvatar = (a: string) => (typeof a === 'string' && a.length <= 12000 ? a : 'preset:0');

const explain = (type: string) => {
  switch (type) {
    case 'peer-unavailable': return 'No room with that code. Check the letters and that the host still has the lobby open.';
    case 'browser-incompatible': return 'This browser cannot make direct connections. Try Chrome, Edge, Firefox or Safari.';
    case 'network': case 'server-error': case 'socket-error': case 'socket-closed':
      return 'Could not reach the pairing server. Check this device is online, then try again.';
    default: return 'The connection failed. Try again.';
  }
};

export class Room {
  readonly isHost: boolean;
  code = '';
  me = '';
  state: LobbyState;
  onLobby: () => void = () => {};
  onStart: (m: StartInfo) => void = () => {};
  onGo: () => void = () => {};
  onCars: (c: CarState[]) => void = () => {};
  onLeft: (id: string, name: string) => void = () => {};
  onBack: () => void = () => {};
  onClosed: (why: string) => void = () => {};

  private peer: Peer;
  private links = new Map<string, Link>();
  private up: Link | null = null;
  private beat = 0;
  private count = 0;
  private closed = false;
  private goTimer = 0;
  private selfReady = false;

  private constructor(peer: Peer, host: boolean, state: LobbyState) {
    this.peer = peer;
    this.isHost = host;
    this.state = state;
    window.addEventListener('pagehide', this.leaveNow);
    this.beat = window.setInterval(() => this.heartbeat(), 2000);
  }

  static async host(name: string, avatar: string, custom: CarCustom, mapChoice = 0, laps = 3): Promise<Room> {
    for (let tries = 0; tries < 4; tries++) {
      const code = Array.from({ length: 4 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join('');
      const peer = new Peer(PREFIX + code);
      const err = await new Promise<string | null>(res => {
        const t = window.setTimeout(() => res('network'), 12000);
        const done = (v: string | null) => { clearTimeout(t); res(v); };
        peer.on('open', () => done(null));
        peer.on('error', e => done(e.type));
      });
      if (err === 'unavailable-id') { peer.destroy(); continue; }
      if (err) { peer.destroy(); throw new Error(explain(err)); }
      const room = new Room(peer, true, {
        players: [{ id: 'H', name: name.slice(0, 14) || 'Host', avatar: safeAvatar(avatar), custom }],
        mapChoice,
        laps: Math.max(1, Math.min(6, laps)),
        difficulty: 'medium',
        bots: 0,
        racing: false,
      });
      room.code = code;
      room.me = 'H';
      peer.on('connection', c => room.accept(c));
      peer.on('disconnected', () => {
        if (!room.closed && !peer.destroyed) {
          window.setTimeout(() => { if (!room.closed && peer.disconnected && !peer.destroyed) peer.reconnect(); }, 1500);
        }
      });
      return room;
    }
    throw new Error('Could not create a room. Try again.');
  }

  static async join(code: string, name: string, avatar: string, custom: CarCustom): Promise<Room> {
    const peer = new Peer();
    const fail = (why: string) => { peer.destroy(); return new Error(why); };
    const open = await new Promise<string | null>(res => {
      const t = window.setTimeout(() => res('network'), 12000);
      peer.on('open', () => { clearTimeout(t); res(null); });
      peer.on('error', e => { clearTimeout(t); res(e.type); });
    });
    if (open) throw fail(explain(open));
    // BinaryPack splits large grids (including avatars and wraps) into chunks.
    const c = peer.connect(PREFIX + code.toUpperCase(), { reliable: true, serialization: 'binary' });
    const room = new Room(peer, false, { players: [], mapChoice: 0, laps: 3, difficulty: 'medium', bots: 0, racing: false });
    room.code = code.toUpperCase();
    const err = await new Promise<string | null>(res => {
      const t = window.setTimeout(() => res('Found the room but could not connect. Check your internet or firewall and try again.'), 15000);
      const done = (v: string | null) => { clearTimeout(t); res(v); };
      peer.on('error', e => done(explain(e.type)));
      c.on('open', () => {
        room.up = { c, id: 'H', seen: performance.now(), ready: true };
        void c.send({ t: 'hi', name: name.slice(0, 14) || 'Guest', avatar: safeAvatar(avatar), custom } satisfies Msg);
      });
      c.on('data', d => {
        const m = d as Msg;
        if (m.t === 'no') done(m.why);
        room.receive(room.up!, m);
        if (m.t === 'lobby') done(null);
      });
      c.on('close', () => { done('The host closed the room.'); room.end('The host left, so the room has closed.'); });
    });
    if (err) { room.close(); throw new Error(err); }
    return room;
  }

  private accept(c: DataConnection) {
    const link: Link = { c, id: '', seen: performance.now(), ready: false };
    c.on('data', d => {
      const m = d as Msg;
      if (m.t === 'hi' && !link.id) {
        const why = this.state.racing
          ? 'That race has already started. Ask the host to go back to the lobby.'
          : this.state.players.length >= MAX_PLAYERS
            ? `That room is full (max ${MAX_PLAYERS} players).`
            : '';
        if (why) {
          void c.send({ t: 'no', why } satisfies Msg);
          window.setTimeout(() => c.close(), 400);
          return;
        }
        link.id = `P${++this.count}`;
        this.links.set(link.id, link);
        this.state.players.push({
          id: link.id,
          name: String(m.name).slice(0, 14) || 'Guest',
          avatar: safeAvatar(m.avatar),
          custom: m.custom,
        });
        const maxBots = Math.max(0, MAX_PLAYERS - this.state.players.length);
        if (this.state.bots > maxBots) this.state.bots = maxBots;
        this.share();
        return;
      }
      if (link.id) this.receive(link, m);
    });
    c.on('close', () => this.drop(link));
  }

  private drop(link: Link) {
    if (!link.id || !this.links.delete(link.id)) return;
    const p = this.state.players.find(x => x.id === link.id);
    this.state.players = this.state.players.filter(x => x.id !== link.id);
    this.send({ t: 'left', id: link.id });
    this.onLeft(link.id, p?.name ?? '');
    this.share();
    this.checkReady();
  }

  /** Host only: change map, laps, bots or difficulty while waiting. */
  setup(p: Partial<Pick<LobbyState, 'mapChoice' | 'laps' | 'difficulty' | 'bots' | 'racing'>>) {
    if (!this.isHost) return;
    Object.assign(this.state, p);
    if (typeof p.laps === 'number') this.state.laps = Math.max(1, Math.min(6, Math.round(p.laps)));
    this.share();
  }

  private share() {
    for (const l of this.links.values()) void l.c.send({ t: 'lobby', s: this.state, you: l.id } satisfies Msg);
    this.onLobby();
  }

  start(m: StartInfo) {
    this.state.racing = true;
    for (const l of this.links.values()) l.ready = false;
    this.send({ t: 'start', m });
    this.share();
    this.selfReady = false;
    this.goTimer = window.setTimeout(() => this.go(), 22000);
    this.onStart(m);
  }

  private checkReady() {
    if (this.goTimer && this.selfReady && [...this.links.values()].every(l => l.ready)) this.go();
  }
  private go() {
    if (!this.goTimer) return;
    clearTimeout(this.goTimer);
    this.goTimer = 0;
    this.send({ t: 'go' });
    this.onGo();
  }

  backToLobby() {
    if (!this.isHost) return;
    this.state.racing = false;
    this.send({ t: 'back' });
    this.share();
    this.onBack();
  }

  ready() {
    if (this.isHost) {
      this.selfReady = true;
      this.checkReady();
    } else this.send({ t: 'ready' });
  }

  cars(c: CarState[]) {
    if (this.isHost) this.send({ t: 'S', c });
    else if (c[0]) this.send({ t: 's', c: c[0] });
  }

  private send(m: Msg) {
    const all = this.isHost ? [...this.links.values()] : this.up ? [this.up] : [];
    for (const l of all) {
      if (!l.c.open) continue;
      if ((m.t === 'S' || m.t === 's') && (l.c.dataChannel?.bufferedAmount ?? 0) > 24000) continue;
      void l.c.send(m);
    }
  }

  private receive(l: Link, m: Msg) {
    l.seen = performance.now();
    switch (m.t) {
      case 'lobby': this.state = m.s; this.me = m.you; this.onLobby(); break;
      case 'start': this.onStart(m.m); break;
      case 'ready': l.ready = true; this.checkReady(); break;
      case 'go': this.onGo(); break;
      case 's': if (m.c[0] === l.id) this.onCars([m.c]); break;
      case 'S': this.onCars(m.c); break;
      case 'left': this.onLeft(m.id, this.state.players.find(x => x.id === m.id)?.name ?? ''); break;
      case 'back': this.onBack(); break;
      default:
    }
  }

  private heartbeat() {
    this.send({ t: 'p' });
    const old = performance.now() - 10000;
    if (this.isHost) {
      for (const l of [...this.links.values()]) if (l.seen < old) { this.drop(l); l.c.close(); }
    } else if (this.up && this.up.seen < old) this.end('Lost the connection to the host.');
  }

  private end(why: string) {
    if (this.closed) return;
    this.close();
    this.onClosed(why);
  }
  private leaveNow = () => this.close();
  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.beat);
    clearTimeout(this.goTimer);
    window.removeEventListener('pagehide', this.leaveNow);
    for (const l of this.links.values()) l.c.close();
    this.up?.c.close();
    this.peer.destroy();
  }
}

/* ------------------------------------------------------------------ offline LAN
 * Direct WebRTC over a local Wi-Fi router or one phone's hotspot — no internet needed.
 */

const rtcCfg: RTCConfiguration = { iceServers: [] };

const encodeSDP = (sdp: string) =>
  btoa(JSON.stringify({ v: 1, sdp })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const decodeSDP = (code: string): string => {
  try {
    const b = code.trim().replace(/-/g, '+').replace(/_/g, '/');
    return (JSON.parse(atob(b)) as { sdp: string }).sdp;
  } catch {
    throw new Error('That code is not valid. Check it was copied in full.');
  }
};

const gather = (pc: RTCPeerConnection) =>
  new Promise<void>(res => {
    if (pc.iceGatheringState === 'complete') return res();
    const t = window.setTimeout(res, 6000);
    pc.addEventListener('icegatheringstatechange', () => {
      if (pc.iceGatheringState === 'complete') {
        clearTimeout(t);
        res();
      }
    });
  });

interface LanLink { pc: RTCPeerConnection; dc: RTCDataChannel; id: string; seen: number; ready: boolean }

// The local channel is ordered. Keep each fragment below mobile SCTP limits,
// even for an eight-player room with a different custom image on every car.
function lanSend(dc: RTCDataChannel, msg: Msg) {
  const text = JSON.stringify(msg);
  const width = 11000;
  let i = 0;
  for (; i + width < text.length; i += width) dc.send('+' + text.slice(i, i + width));
  dc.send((i ? '=' : '') + text.slice(i));
}

function lanReceiver(receive: (m: Msg) => void) {
  let pending = '';
  return (event: MessageEvent<string>) => {
    const text = event.data;
    if (typeof text !== 'string') return;
    if (text[0] === '+') {
      pending = pending.length > 320000 ? '' : pending + text.slice(1);
      return;
    }
    const raw = text[0] === '=' ? pending + text.slice(1) : text;
    pending = '';
    let m: Msg;
    try { m = JSON.parse(raw); } catch { return; }
    if (m && typeof m.t === 'string') receive(m);
  };
}

export class LanRoom {
  readonly isHost: boolean;
  code = 'Wi-Fi';
  me = '';
  state: LobbyState;
  onLobby: () => void = () => {};
  onStart: (m: StartInfo) => void = () => {};
  onGo: () => void = () => {};
  onCars: (c: CarState[]) => void = () => {};
  onLeft: (id: string, name: string) => void = () => {};
  onBack: () => void = () => {};
  onClosed: (why: string) => void = () => {};

  private links = new Map<string, LanLink>();
  private guest: RTCPeerConnection | null = null;
  private up: RTCDataChannel | null = null;
  private pending: LanLink | null = null;
  private beat = 0;
  private count = 0;
  private closed = false;
  private goTimer = 0;
  private selfReady = false;

  private constructor(host: boolean, state: LobbyState) {
    this.isHost = host;
    this.state = state;
    window.addEventListener('pagehide', this.leaveNow);
    this.beat = window.setInterval(() => this.heartbeat(), 2000);
  }

  static host(name: string, avatar: string, custom: CarCustom, mapChoice = 0, laps = 3): LanRoom {
    const room = new LanRoom(true, {
      players: [{ id: 'H', name: name.slice(0, 14) || 'Host', avatar: safeAvatar(avatar), custom }],
      mapChoice,
      laps: Math.max(1, Math.min(6, laps)),
      difficulty: 'medium',
      bots: 0,
      racing: false,
    });
    room.me = 'H';
    return room;
  }

  async invite(): Promise<string> {
    if (this.pending) this.pending.pc.close();
    const pc = new RTCPeerConnection(rtcCfg);
    const dc = pc.createDataChannel('x', { ordered: true });
    const link: LanLink = { pc, dc, id: '', seen: performance.now(), ready: false };
    this.pending = link;
    dc.onmessage = lanReceiver(m => this.onHostMessage(link, m));
    dc.onclose = () => this.drop(link);
    pc.onconnectionstatechange = () => {
      if (['failed', 'closed', 'disconnected'].includes(pc.connectionState)) this.drop(link);
    };
    await pc.setLocalDescription(await pc.createOffer());
    await gather(pc);
    return encodeSDP(pc.localDescription!.sdp);
  }

  async accept(reply: string): Promise<void> {
    const p = this.pending;
    if (!p) throw new Error('Make a new invite code first.');
    this.pending = null;
    await p.pc.setRemoteDescription({ type: 'answer', sdp: decodeSDP(reply) });
  }

  static async join(name: string, avatar: string, custom: CarCustom, offer: string): Promise<{ room: LanRoom; answer: string }> {
    const pc = new RTCPeerConnection(rtcCfg);
    const room = new LanRoom(false, { players: [], mapChoice: 0, laps: 3, difficulty: 'medium', bots: 0, racing: false });
    room.guest = pc;
    const opened = new Promise<void>((res, rej) => {
      const t = window.setTimeout(() => rej(new Error('No connection. Stay on the same Wi-Fi/hotspot and check the code.')), 25000);
      pc.ondatachannel = e => {
        const dc = (room.up = e.channel);
        dc.onopen = () => {
          clearTimeout(t);
          res();
          lanSend(dc, { t: 'hi', name: name.slice(0, 14) || 'Guest', avatar: safeAvatar(avatar), custom });
        };
        dc.onmessage = lanReceiver(m => room.receive(room.uplink(), m));
        dc.onclose = () => room.end('The host closed the room.');
      };
      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'failed') {
          clearTimeout(t);
          rej(new Error('Could not connect. Stay close to the host and try a fresh code.'));
        }
      };
    });
    await pc.setRemoteDescription({ type: 'offer', sdp: decodeSDP(offer) });
    await pc.setLocalDescription(await pc.createAnswer());
    await gather(pc);
    const answer = encodeSDP(pc.localDescription!.sdp);
    void opened.catch(e => room.end((e as Error).message));
    return { room, answer };
  }

  private uplink(): LanLink {
    return { pc: this.guest!, dc: this.up!, id: 'H', seen: performance.now(), ready: true };
  }

  private onHostMessage(link: LanLink, m: Msg) {
    if (m.t === 'hi' && !link.id) {
      const why = this.state.racing
        ? 'That race has already started. Ask the host to go back to the lobby.'
        : this.state.players.length >= MAX_PLAYERS
          ? `That room is full (max ${MAX_PLAYERS} players).`
          : '';
      if (why) {
        lanSend(link.dc, { t: 'no', why });
        window.setTimeout(() => link.pc.close(), 500);
        return;
      }
      link.id = `P${++this.count}`;
      this.links.set(link.id, link);
      this.state.players.push({
        id: link.id,
        name: String(m.name).slice(0, 14) || 'Guest',
        avatar: safeAvatar(m.avatar),
        custom: m.custom,
      });
      const maxBots = Math.max(0, MAX_PLAYERS - this.state.players.length);
      if (this.state.bots > maxBots) this.state.bots = maxBots;
      this.share();
      return;
    }
    if (link.id) this.receive(link, m);
  }

  private drop(link: LanLink) {
    if (this.pending === link) this.pending = null;
    if (!link.id || !this.links.delete(link.id)) return;
    const p = this.state.players.find(x => x.id === link.id);
    this.state.players = this.state.players.filter(x => x.id !== link.id);
    this.send({ t: 'left', id: link.id });
    this.onLeft(link.id, p?.name ?? '');
    this.share();
    this.checkReady();
  }

  setup(p: Partial<Pick<LobbyState, 'mapChoice' | 'laps' | 'difficulty' | 'bots' | 'racing'>>) {
    if (!this.isHost) return;
    Object.assign(this.state, p);
    if (typeof p.laps === 'number') this.state.laps = Math.max(1, Math.min(6, Math.round(p.laps)));
    this.share();
  }

  private share() {
    for (const l of this.links.values()) {
      if (l.dc.readyState === 'open') lanSend(l.dc, { t: 'lobby', s: this.state, you: l.id });
    }
    this.onLobby();
  }

  start(m: StartInfo) {
    this.state.racing = true;
    for (const l of this.links.values()) l.ready = false;
    this.send({ t: 'start', m });
    this.share();
    this.selfReady = false;
    this.goTimer = window.setTimeout(() => this.go(), 22000);
    this.onStart(m);
  }

  private checkReady() {
    if (this.goTimer && this.selfReady && [...this.links.values()].every(l => l.ready)) this.go();
  }
  private go() {
    if (!this.goTimer) return;
    clearTimeout(this.goTimer);
    this.goTimer = 0;
    this.send({ t: 'go' });
    this.onGo();
  }

  backToLobby() {
    if (!this.isHost) return;
    this.state.racing = false;
    this.send({ t: 'back' });
    this.share();
    this.onBack();
  }

  ready() {
    if (this.isHost) {
      this.selfReady = true;
      this.checkReady();
    } else this.send({ t: 'ready' });
  }

  cars(c: CarState[]) {
    if (this.isHost) this.send({ t: 'S', c });
    else if (c[0]) this.send({ t: 's', c: c[0] });
  }

  private targets(): RTCDataChannel[] {
    if (this.isHost) return [...this.links.values()].map(l => l.dc);
    return this.up ? [this.up] : [];
  }
  private send(m: Msg) {
    for (const dc of this.targets()) {
      if (dc.readyState !== 'open') continue;
      if ((m.t === 'S' || m.t === 's') && dc.bufferedAmount > 24000) continue;
      lanSend(dc, m);
    }
  }

  private receive(l: LanLink, m: Msg) {
    l.seen = performance.now();
    switch (m.t) {
      case 'no': this.end(m.why); break;
      case 'lobby': this.state = m.s; this.me = m.you; this.onLobby(); break;
      case 'start': this.onStart(m.m); break;
      case 'ready': l.ready = true; this.checkReady(); break;
      case 'go': this.onGo(); break;
      case 's': if (m.c[0] === l.id) this.onCars([m.c]); break;
      case 'S': this.onCars(m.c); break;
      case 'left': this.onLeft(m.id, this.state.players.find(x => x.id === m.id)?.name ?? ''); break;
      case 'back': this.onBack(); break;
      default:
    }
  }

  private heartbeat() {
    this.send({ t: 'p' });
    const old = performance.now() - 10000;
    if (this.isHost) {
      for (const l of [...this.links.values()]) {
        if (l.seen < old) {
          this.drop(l);
          l.pc.close();
        }
      }
    }
  }

  private end(why: string) {
    if (this.closed) return;
    this.close();
    this.onClosed(why);
  }
  private leaveNow = () => this.close();
  close() {
    if (this.closed) return;
    this.closed = true;
    clearInterval(this.beat);
    clearTimeout(this.goTimer);
    window.removeEventListener('pagehide', this.leaveNow);
    for (const l of this.links.values()) l.pc.close();
    this.pending?.pc.close();
    this.guest?.close();
  }
}

export type AnyRoom = Room | LanRoom;
