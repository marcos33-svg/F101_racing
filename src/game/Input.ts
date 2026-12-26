import { clamp } from './math';
import type { Controls } from './sim/Car';

export type Action = 'pause' | 'camera' | 'reset' | 'mute' | 'any';

const DRIVE = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'KeyA', 'KeyD', 'KeyW', 'KeyS', 'Space', 'ShiftLeft', 'ShiftRight']);
const ACTIONS: Record<string, Action> = { KeyP: 'pause', Escape: 'pause', KeyC: 'camera', KeyR: 'reset', KeyM: 'mute' };

export function isMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    (typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches) ||
    'ontouchstart' in window ||
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)
  );
}

export class Input {
  /** Written by the on-screen controls. */
  touch = { steer: 0, brake: 0, gas: 0, boost: false, inUse: false };
  autoGas = false;
  /** Mobile gyro steering state. */
  gyro = {
    enabled: false,
    receiving: false,
    sens: 1.0,
    tiltDeg: 0,
    zeroDeg: 0,
    steer: 0,
  };
  onAction: (a: Action) => void = () => {};
  /** Only swallow keys while a race is on, so menus keep normal keyboard behaviour. */
  racing = false;
  private keys = new Set<string>();
  private pad: Record<number, boolean> = {};
  private off: () => void;

  constructor() {
    const typing = (e: KeyboardEvent) => e.target instanceof HTMLElement && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName);
    const down = (e: KeyboardEvent) => {
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (this.racing && DRIVE.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.keys.add(e.code);
      if (!this.gyro.enabled) this.touch.inUse = false;
      const a = ACTIONS[e.code];
      if (a) this.onAction(a);
      else if (this.racing) this.onAction('any');
    };
    const up = (e: KeyboardEvent) => this.keys.delete(e.code);
    const clear = () => this.reset();

    const onOrient = (e: DeviceOrientationEvent) => {
      if (e.beta == null && e.gamma == null) return;
      this.gyro.receiving = true;
      const angle =
        (typeof screen !== 'undefined' && screen.orientation && typeof screen.orientation.angle === 'number'
          ? screen.orientation.angle
          : (window as unknown as { orientation?: number }).orientation) ?? 0;
      const beta = e.beta ?? 0;
      const gamma = e.gamma ?? 0;
      let tiltRight = gamma;
      if (angle === 90) tiltRight = beta;
      else if (angle === -90 || angle === 270) tiltRight = -beta;
      else if (angle === 180) tiltRight = -gamma;

      this.gyro.tiltDeg = tiltRight;
      const adj = tiltRight - this.gyro.zeroDeg;
      const dead = 2.0;
      const maxDeg = 28 / clamp(this.gyro.sens, 0.4, 2.2);
      let norm = 0;
      if (Math.abs(adj) > dead) {
        const mag = clamp((Math.abs(adj) - dead) / maxDeg, 0, 1);
        // Positive steer in sim = left, negative = right
        norm = -Math.sign(adj) * Math.pow(mag, 1.15);
      }
      this.gyro.steer = this.gyro.steer * 0.65 + norm * 0.35;
    };

    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', clear);
    window.addEventListener('deviceorientation', onOrient);
    this.off = () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', clear);
      window.removeEventListener('deviceorientation', onOrient);
    };
  }

  /** Requests iOS 13+ motion permission if required by the browser. */
  async requestGyroPermission(): Promise<boolean> {
    try {
      const DOE = DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (typeof DOE?.requestPermission === 'function') {
        const res = await DOE.requestPermission();
        return res === 'granted';
      }
      return true;
    } catch {
      return false;
    }
  }

  calibrateGyro() {
    this.gyro.zeroDeg = this.gyro.tiltDeg;
    this.gyro.steer = 0;
  }

  reset() {
    this.keys.clear();
    Object.assign(this.touch, { steer: 0, brake: 0, gas: 0, boost: false, inUse: false });
  }

  get lookBack() { return this.keys.has('KeyB'); }

  read(): Controls {
    const k = this.keys, has = (...c: string[]) => c.some(x => k.has(x));
    const c: Controls = {
      steer: (has('ArrowLeft', 'KeyA') ? 1 : 0) - (has('ArrowRight', 'KeyD') ? 1 : 0),
      throttle: has('ArrowUp', 'KeyW') ? 1 : 0,
      brake: has('ArrowDown', 'KeyS') ? 1 : 0,
      boost: has('Space', 'ShiftLeft', 'ShiftRight'),
      analog: false,
    };

    const t = this.touch;
    if (this.gyro.enabled && isMobileDevice()) {
      c.steer = clamp(c.steer !== 0 ? c.steer : this.gyro.steer, -1, 1);
      c.brake = Math.max(c.brake, t.brake);
      c.throttle = Math.max(c.throttle, t.gas);
      c.boost = c.boost || t.boost;
      c.analog = true;
    } else if (t.inUse) {
      c.steer = clamp(c.steer + t.steer, -1, 1);
      c.brake = Math.max(c.brake, t.brake);
      c.throttle = Math.max(c.throttle, t.brake > 0 ? 0 : this.autoGas ? 1 : t.gas);
      c.boost = c.boost || t.boost;
      c.analog = true;
    }

    let pad: Gamepad | null | undefined;
    try {
      pad = navigator.getGamepads?.().find(p => p && p.connected && p.mapping === 'standard');
    } catch { /* Embedded pages may disable gamepad access. */ }
    if (pad) {
      const x = pad.axes[0] ?? 0;
      if (Math.abs(x) > 0.08) {
        c.steer = clamp(-Math.sign(x) * Math.pow((Math.abs(x) - 0.08) / 0.92, 1.4), -1, 1);
        c.analog = true;
      }
      c.throttle = Math.max(c.throttle, pad.buttons[7]?.value ?? 0);
      c.brake = Math.max(c.brake, pad.buttons[6]?.value ?? 0);
      c.boost = c.boost || !!pad.buttons[0]?.pressed;
      const edge = (i: number, a: Action) => {
        const p = !!pad.buttons[i]?.pressed;
        if (p && !this.pad[i]) this.onAction(a);
        this.pad[i] = p;
      };
      edge(9, 'pause');
      edge(3, 'camera');
      edge(8, 'reset');
    }
    return c;
  }

  dispose() { this.off(); }
}
