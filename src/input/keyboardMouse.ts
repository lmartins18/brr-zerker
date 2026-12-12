import type { InputFrame } from '../sim/input';
import { clampPitch, type InputDevice } from './device';

const DOUBLE_TAP_MS = 250;
const SENSITIVITY = 0.0022;

const DIRECTION_KEYS: Record<string, { x: number; z: number }> = {
  KeyW: { x: 0, z: 1 },
  KeyS: { x: 0, z: -1 },
  KeyA: { x: -1, z: 0 },
  KeyD: { x: 1, z: 0 },
};

/** Keyboard + pointer-locked mouse. Crouch is C rather than Ctrl, because Ctrl+W closes the browser tab. */
export class KeyboardMouse implements InputDevice {
  yaw = 0;
  pitch = 0;
  onActiveChange?: (active: boolean) => void;

  private readonly target: HTMLElement;
  private readonly held = new Set<string>();
  private readonly lastTap = new Map<string, number>();
  private pendingDodge: { x: number; z: number } | null = null;
  private pendingFire = false;
  private pendingAbility = false;
  private fireHeld = false;
  private pendingWeapon: number | 'next' | 'prev' | undefined;

  constructor(target: HTMLElement) {
    this.target = target;
    target.addEventListener('click', () => {
      if (!this.locked) this.lock();
    });
    document.addEventListener('pointerlockchange', () => {
      if (!this.locked) this.held.clear();
      if (!this.locked) this.fireHeld = false;
      this.onActiveChange?.(this.locked);
    });
    document.addEventListener('mousemove', (e) => {
      if (!this.locked) return;
      this.yaw -= e.movementX * SENSITIVITY;
      this.pitch = clampPitch(this.pitch - e.movementY * SENSITIVITY);
    });
    document.addEventListener('mousedown', (e) => {
      if (this.locked && e.button === 0) this.pendingFire = this.fireHeld = true;
    });
    document.addEventListener('mouseup', (e) => {
      if (e.button === 0) this.fireHeld = false;
    });
    // Mouse wheel cycles weapons
    document.addEventListener(
      'wheel',
      (e) => {
        if (this.locked && e.deltaY !== 0) this.pendingWeapon = e.deltaY > 0 ? 'next' : 'prev';
      },
      { passive: true },
    );
    document.addEventListener('keydown', (e) => this.onKeyDown(e));
    document.addEventListener('keyup', (e) => this.held.delete(e.code));
  }

  get locked() {
    return document.pointerLockElement === this.target;
  }

  sample(): InputFrame {
    const move = this.moveAxes();
    const frame: InputFrame = {
      moveX: move.x,
      moveZ: move.z,
      jump: this.held.has('Space'),
      crouch: this.held.has('KeyC'),
      dodge: this.pendingDodge,
      fire: this.pendingFire,
      fireHeld: this.fireHeld,
      weapon: this.pendingWeapon,
      ability: this.pendingAbility,
      yaw: this.yaw,
      pitch: this.pitch,
    };
    this.pendingDodge = null;
    this.pendingFire = false;
    this.pendingAbility = false;
    this.pendingWeapon = undefined;
    return frame;
  }

  activate() {
    if (!this.locked) this.lock();
  }

  private lock() {
    // Raw mouse input skips OS pointer acceleration where the browser supports it; others reject or throw
    // A failed lock (e.g. the window lost focus) just leaves the resume screen up
    const retry = () => (this.target.requestPointerLock() as Promise<void> | undefined)?.catch(() => {});
    try {
      const request = this.target.requestPointerLock({ unadjustedMovement: true }) as Promise<void> | undefined;
      request?.catch(retry);
    } catch {
      retry();
    }
  }

  private onKeyDown(e: KeyboardEvent) {
    if (!this.locked) return;
    if (e.code === 'Space') e.preventDefault();
    this.held.add(e.code);
    if (e.repeat) return;

    const direction = DIRECTION_KEYS[e.code];
    if (direction) {
      const now = performance.now();
      if (now - (this.lastTap.get(e.code) ?? -Infinity) < DOUBLE_TAP_MS) {
        this.pendingDodge = direction;
        this.lastTap.delete(e.code);
      } else {
        this.lastTap.set(e.code, now);
      }
    }
    if (e.code === 'KeyE') this.pendingAbility = true;
    // Number keys 1–6 pick a weapon slot; Q swaps to the previous one
    const digit = /^Digit([1-6])$/.exec(e.code);
    if (digit) this.pendingWeapon = Number(digit[1]) - 1;
    if (e.code === 'KeyQ') this.pendingWeapon = 'prev';
    if (e.code === 'ShiftLeft' || e.code === 'ShiftRight') {
      const move = this.moveAxes();
      this.pendingDodge = move.x || move.z ? move : { x: 0, z: 1 };
    }
  }

  private moveAxes() {
    const key = (code: string) => (this.held.has(code) ? 1 : 0);
    return { x: key('KeyD') - key('KeyA'), z: key('KeyW') - key('KeyS') };
  }
}
