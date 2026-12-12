import RAPIER from '@dimforge/rapier3d-compat';
import { MathUtils, Vector3 } from 'three';
import type { Arena } from '../sim/arena';
import { PLAYER } from '../sim/constants';
import type { PlayerState } from './protocol';

/** Draw other players this far in the past, so there are usually two updates to blend between. */
const INTERPOLATION_DELAY_MS = 100;
const MAX_EXTRAPOLATION_MS = 150;
const BUFFER_SIZE = 32;
/**
 * A player we haven't heard from for this long is treated as gone: hidden, unhittable, left off the scoreboard.
 * Covers crashed tabs and dropped Wi-Fi, which WebRTC can take a long time to report, and background tabs
 * (which stop sending); they come back as soon as updates resume.
 */
export const STALE_MS = 5000;

function lerpAngle(a: number, b: number, t: number) {
  const delta = MathUtils.euclideanModulo(b - a + Math.PI, Math.PI * 2) - Math.PI;
  return a + delta * t;
}

/** Another player in the room: buffered network states, smoothed playback, and a collider so snowballs can hit it. */
export class RemotePlayer {
  readonly id: string;
  name: string;
  readonly collider: RAPIER.Collider;
  /** Feet position at the last sample() time. */
  readonly position = new Vector3(0, -1000, 0);
  yaw = 0;
  pitch = 0;
  crouching = false;
  frozen = false;
  health = 100;
  /** Snowman Snowpack stacks, for the growth effect. */
  stacks = 0;
  /** [powerups] Whiteout (near-invisible) and Brr-zerk (red glow). */
  invisible = false;
  brrzerk = false;

  private readonly states: PlayerState[] = [];
  private lastHeard = performance.now();
  /** Receiver clock minus sender clock, from the fastest packet seen. Maps our time onto the sender's timeline. */
  private clockOffset = Infinity;

  constructor(id: string, name: string, arena: Arena) {
    this.id = id;
    this.name = name;
    this.collider = arena.world.createCollider(
      RAPIER.ColliderDesc.capsule(PLAYER.height / 2 - PLAYER.radius, PLAYER.radius).setTranslation(0, -1000, 0),
    );
  }

  get visible() {
    return this.states.length > 0 && this.isActive(performance.now());
  }

  isActive(now: number) {
    return now - this.lastHeard < STALE_MS;
  }

  receive(state: PlayerState, now: number) {
    this.lastHeard = now;
    this.clockOffset = Math.min(this.clockOffset, now - state.time);
    const latest = this.states[this.states.length - 1];
    // The fast channel doesn't guarantee order; late updates are simply dropped
    if (latest && state.time <= latest.time) return;
    this.states.push(state);
    if (this.states.length > BUFFER_SIZE) this.states.shift();
  }

  sample(now: number) {
    const states = this.states;
    if (!states.length) return;
    if (!this.isActive(now)) {
      // Park the collider out of the world so snowballs can't hit someone who's gone quiet
      this.collider.setTranslation({ x: 0, y: -1000, z: 0 });
      return;
    }
    const t = now - this.clockOffset - INTERPOLATION_DELAY_MS;
    const last = states[states.length - 1];

    if (t >= last.time) {
      const ahead = Math.min(t - last.time, MAX_EXTRAPOLATION_MS) / 1000;
      this.position.set(
        last.position[0] + last.velocity[0] * ahead,
        last.position[1] + last.velocity[1] * ahead,
        last.position[2] + last.velocity[2] * ahead,
      );
      this.applyLook(last, last, 0);
    } else if (t <= states[0].time) {
      this.position.set(...states[0].position);
      this.applyLook(states[0], states[0], 0);
    } else {
      let i = states.length - 2;
      while (i > 0 && states[i].time > t) i--;
      const a = states[i];
      const b = states[i + 1];
      const alpha = (t - a.time) / (b.time - a.time);
      this.position.set(
        MathUtils.lerp(a.position[0], b.position[0], alpha),
        MathUtils.lerp(a.position[1], b.position[1], alpha),
        MathUtils.lerp(a.position[2], b.position[2], alpha),
      );
      this.applyLook(a, b, alpha);
    }
    this.collider.setTranslation({ x: this.position.x, y: this.position.y + PLAYER.height / 2, z: this.position.z });
  }

  dispose(arena: Arena) {
    arena.world.removeCollider(this.collider, false);
  }

  private applyLook(a: PlayerState, b: PlayerState, alpha: number) {
    this.yaw = lerpAngle(a.yaw, b.yaw, alpha);
    this.pitch = MathUtils.lerp(a.pitch, b.pitch, alpha);
    const nearest = alpha < 0.5 ? a : b;
    this.crouching = nearest.crouching;
    this.frozen = nearest.frozen;
    this.health = nearest.health;
    this.stacks = nearest.stacks;
    this.invisible = nearest.invisible; // [powerups]
    this.brrzerk = nearest.brrzerk; // [powerups]
  }
}
