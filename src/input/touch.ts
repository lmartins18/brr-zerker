import type { InputFrame } from '../sim/input';
import { clampPitch, type InputDevice } from './device';
import './touch.css';
import { type Axes, dodgeDirection, followCenter, lookDelta, stickAxes } from './touchMath';

/** How far the thumb travels from the stick's center to reach full speed, in CSS pixels. */
const STICK_RADIUS = 60;
/** A Crouch press held longer than this acts like holding C: let go and you stand up. A quick tap toggles. */
const CROUCH_HOLD_MS = 300;

type Button = 'fire' | 'jump' | 'dodge' | 'crouch' | 'ability' | 'weapon';
type Role = 'stick' | 'look' | Button;

const BUTTONS: { button: Button; label: string }[] = [
  { button: 'fire', label: 'Fire' },
  { button: 'jump', label: 'Jump' },
  { button: 'dodge', label: 'Dodge' },
  { button: 'crouch', label: 'Crouch' },
  { button: 'ability', label: 'Ability' },
  { button: 'weapon', label: 'Swap' },
];

const HINTS =
  'Left thumb: move · Right side: drag to look · Fire: tap to throw, hold to keep throwing, drag to aim · ' +
  'Swap: next weapon · ' +
  'Jump: hold to bunny hop · Dodge goes the way you move · Crouch: tap to toggle, hold to slide · ' +
  'Drag from any button to keep aiming';

type FullscreenElement = HTMLElement & { webkitRequestFullscreen?: () => void };
type FullscreenDocument = Document & { webkitFullscreenElement?: Element | null; webkitFullscreenEnabled?: boolean };

/** Phones and tablets: tablets and phones report a coarse pointer; touch events catch the rest. */
export function isTouchDevice() {
  return matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;
}

/**
 * On-screen touch controls: a floating stick on the left half, drag-to-look on the right half,
 * and Fire / Jump / Dodge / Crouch buttons in the bottom-right corner. Every touch is tracked by its
 * identifier, so the left thumb can move while the right one looks, aims or presses buttons.
 */
export class TouchControls implements InputDevice {
  yaw = 0;
  pitch = 0;
  onActiveChange?: (active: boolean) => void;

  private active = false;
  private readonly root = document.createElement('div');
  private readonly base = document.createElement('div');
  private readonly knob = document.createElement('div');
  private readonly buttons = new Map<Button, HTMLElement>();
  /** What each finger on the screen is doing, by Touch.identifier. */
  private readonly roles = new Map<number, Role>();
  private readonly lastPosition = new Map<number, { x: number; y: number }>();
  /** Taps that began on the paused overlay; lifting one starts play. */
  private readonly startTaps = new Set<number>();
  private readonly held = new Map<Button, number>();
  private stickCenter = { x: 0, y: 0 };
  private stick: Axes = { x: 0, z: 0 };
  private crouch = false;
  private crouchPressedAt = 0;
  private crouchPressTurnedOn = false;
  private pendingDodge: Axes | null = null;
  private pendingFire = false;
  private pendingAbility = false;
  private pendingWeapon = false;

  constructor(target: HTMLElement) {
    document.documentElement.classList.add('brr-touch');
    target.style.touchAction = 'none';

    this.root.id = 'touch';
    this.base.className = 'touch-stick touch-control idle';
    this.knob.className = 'touch-knob';
    this.base.append(this.knob);
    this.root.append(this.base);
    for (const { button, label } of BUTTONS) {
      const element = document.createElement('div');
      element.className = `touch-btn touch-control touch-${button}`;
      element.dataset.button = button;
      element.textContent = label;
      this.buttons.set(button, element);
      this.root.append(element);
    }
    const pause = document.createElement('div');
    pause.className = 'touch-pause touch-control';
    pause.setAttribute('aria-label', 'Pause');
    pause.textContent = '❚❚';
    this.root.append(pause);

    // Under the overlay (which lets touches through), above the canvas and HUD
    const overlay = document.querySelector('#overlay');
    if (overlay) overlay.before(this.root);
    else document.body.append(this.root);

    const rotate = document.createElement('div');
    rotate.id = 'touch-rotate';
    rotate.innerHTML = '<div class="touch-rotate-icon">📱</div><p>Rotate your phone to landscape to play</p>';
    document.body.append(rotate);

    this.describeControls();

    const options = { passive: false };
    this.root.addEventListener('touchstart', (e) => this.onTouchStart(e), options);
    this.root.addEventListener('touchmove', (e) => this.onTouchMove(e), options);
    this.root.addEventListener('touchend', (e) => this.onTouchEnd(e), options);
    this.root.addEventListener('touchcancel', (e) => this.onTouchEnd(e), options);

    // iOS Safari: no pinch zoom, no rubber-band scrolling, no double-tap zoom
    const prevent = (e: Event) => e.preventDefault();
    for (const type of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(type, prevent);
    // Menus (start screen, locker) may scroll on small phones
    document.addEventListener('touchmove', (e) => {
      if (!(e.target instanceof Element && e.target.closest('.ui-overlay'))) e.preventDefault();
    }, options);
    document.addEventListener('dblclick', prevent);
    document.addEventListener('contextmenu', prevent);

    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.setActive(false);
    });
  }

  activate() {
    this.setActive(true);
  }

  sample(): InputFrame {
    // Holding Fire keeps firing at the weapon's own rate (the arsenal decides)
    const frame: InputFrame = {
      moveX: this.stick.x,
      moveZ: this.stick.z,
      jump: this.isHeld('jump'),
      crouch: this.crouch,
      dodge: this.pendingDodge,
      fire: this.pendingFire,
      fireHeld: this.isHeld('fire'),
      weapon: this.pendingWeapon ? 'next' : undefined,
      ability: this.pendingAbility,
      yaw: this.yaw,
      pitch: this.pitch,
    };
    this.pendingDodge = null;
    this.pendingFire = false;
    this.pendingAbility = false;
    this.pendingWeapon = false;
    return frame;
  }

  private onTouchStart(e: TouchEvent) {
    e.preventDefault();
    for (const touch of Array.from(e.changedTouches)) {
      if (!this.active) {
        this.startTaps.add(touch.identifier);
        continue;
      }
      const target = touch.target instanceof Element ? touch.target : null;
      if (target?.closest('.touch-pause')) {
        this.setActive(false);
        return;
      }
      const button = (target?.closest('[data-button]') as HTMLElement | null)?.dataset.button as Button | undefined;
      let role: Role;
      if (button) {
        role = button;
        this.press(button);
      } else if (touch.clientX < window.innerWidth / 2 && !this.hasRole('stick')) {
        role = 'stick';
        this.stickCenter = { x: touch.clientX, y: touch.clientY };
        this.base.classList.remove('idle');
        this.moveStick(touch.clientX, touch.clientY);
      } else {
        role = 'look';
      }
      this.roles.set(touch.identifier, role);
      this.lastPosition.set(touch.identifier, { x: touch.clientX, y: touch.clientY });
    }
  }

  private onTouchMove(e: TouchEvent) {
    e.preventDefault();
    for (const touch of Array.from(e.changedTouches)) {
      const role = this.roles.get(touch.identifier);
      const last = this.lastPosition.get(touch.identifier);
      if (!role || !last) continue;
      if (role === 'stick') {
        this.moveStick(touch.clientX, touch.clientY);
      } else {
        // Look, and drag-aim from any button (holding Jump or Fire while turning is how you air strafe)
        const look = lookDelta(touch.clientX - last.x, touch.clientY - last.y, window.innerHeight);
        this.yaw += look.yaw;
        this.pitch = clampPitch(this.pitch + look.pitch);
      }
      this.lastPosition.set(touch.identifier, { x: touch.clientX, y: touch.clientY });
    }
  }

  private onTouchEnd(e: TouchEvent) {
    e.preventDefault();
    for (const touch of Array.from(e.changedTouches)) {
      if (this.startTaps.delete(touch.identifier)) {
        if (e.type === 'touchend' && !this.active) this.setActive(true);
        continue;
      }
      const role = this.roles.get(touch.identifier);
      if (!role) continue;
      this.roles.delete(touch.identifier);
      this.lastPosition.delete(touch.identifier);
      if (role === 'stick') this.resetStick();
      else if (role !== 'look') this.release(role);
    }
  }

  private press(button: Button) {
    this.held.set(button, (this.held.get(button) ?? 0) + 1);
    if (button === 'fire') {
      this.pendingFire = true;
    } else if (button === 'ability') {
      this.pendingAbility = true;
    } else if (button === 'weapon') {
      this.pendingWeapon = true;
    } else if (button === 'dodge') {
      this.pendingDodge = dodgeDirection(this.stick);
    } else if (button === 'crouch') {
      this.crouchPressTurnedOn = !this.crouch;
      this.crouch = !this.crouch;
      this.crouchPressedAt = performance.now();
    }
    this.updateButtons();
  }

  private release(button: Button) {
    this.held.set(button, Math.max(0, (this.held.get(button) ?? 0) - 1));
    if (button === 'crouch' && this.crouchPressTurnedOn && performance.now() - this.crouchPressedAt > CROUCH_HOLD_MS) {
      this.crouch = false;
    }
    this.updateButtons();
  }

  private isHeld(button: Button) {
    return (this.held.get(button) ?? 0) > 0;
  }

  private hasRole(role: Role) {
    for (const r of this.roles.values()) if (r === role) return true;
    return false;
  }

  private moveStick(x: number, y: number) {
    this.stickCenter = followCenter(this.stickCenter, { x, y }, STICK_RADIUS);
    const dx = x - this.stickCenter.x;
    const dy = y - this.stickCenter.y;
    this.stick = stickAxes(dx, dy, STICK_RADIUS);
    this.base.style.left = `${this.stickCenter.x}px`;
    this.base.style.top = `${this.stickCenter.y}px`;
    this.knob.style.transform = `translate(${dx}px, ${dy}px)`;
  }

  private resetStick() {
    this.stick = { x: 0, z: 0 };
    this.base.classList.add('idle');
    this.base.style.left = '';
    this.base.style.top = '';
    this.knob.style.transform = '';
  }

  private updateButtons() {
    for (const [button, element] of this.buttons) element.classList.toggle('held', this.isHeld(button));
    this.buttons.get('crouch')?.classList.toggle('on', this.crouch);
  }

  private setActive(active: boolean) {
    if (this.active === active) return;
    this.active = active;
    // Drop every finger and button state so nothing stays stuck across a pause
    this.roles.clear();
    this.lastPosition.clear();
    this.startTaps.clear();
    this.held.clear();
    this.crouch = false;
    this.pendingDodge = null;
    this.pendingFire = false;
    this.pendingWeapon = false;
    this.resetStick();
    this.updateButtons();
    this.root.classList.toggle('playing', active);
    if (active) enterFullscreen();
    this.onActiveChange?.(active);
  }

  private describeControls() {
    const cta = document.querySelector('#overlay .cta');
    if (cta) cta.textContent = 'Tap to play';
    const keys = document.querySelector('#overlay .keys');
    if (!keys) return;
    keys.textContent = HINTS;
    const doc = document as FullscreenDocument;
    const standalone = matchMedia('(display-mode: standalone)').matches;
    if (!doc.fullscreenEnabled && !doc.webkitFullscreenEnabled && !standalone) {
      // iPhone Safari has no element fullscreen; a home screen web app gets the whole screen instead
      const tip = document.createElement('p');
      tip.className = 'keys touch-tip';
      tip.textContent = 'Tip: Share → Add to Home Screen to play full screen';
      keys.after(tip);
    }
  }
}

/** Best effort: fullscreen and landscape lock where the browser allows it (Android, iPad); iPhone Safari has neither. */
function enterFullscreen() {
  const doc = document as FullscreenDocument;
  if (doc.fullscreenElement || doc.webkitFullscreenElement) return;
  const element = document.documentElement as FullscreenElement;
  try {
    if (element.requestFullscreen) {
      element
        .requestFullscreen({ navigationUI: 'hide' })
        .then(() => (screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> }).lock?.('landscape'))
        .catch(() => {});
    } else {
      element.webkitRequestFullscreen?.();
    }
  } catch {
    // Not allowed here; play on without it
  }
}
