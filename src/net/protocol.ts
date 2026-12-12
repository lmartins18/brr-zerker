import type { Vector3 } from 'three';
import type { Look } from '../render/characters';

/** A player's movement state, sent ~30 times a second over the fast channel. */
export interface PlayerState {
  /** Sender's performance.now() when the state was taken. */
  time: number;
  position: [number, number, number];
  velocity: [number, number, number];
  yaw: number;
  pitch: number;
  crouching: boolean;
  frozen: boolean;
  health: number;
  /** Snowman Snowpack stacks, 0 for everyone else (and from older clients). */
  stacks: number;
  /** [powerups] Whiteout: draw near-invisible. */
  invisible: boolean;
  /** [powerups] Brr-zerk: triple damage, shown as a red glow. */
  brrzerk: boolean;
}

export interface Hello {
  name: string;
  /** Untrusted on receipt: validate with parseLook (older clients don't send it). */
  look: Look;
}

export interface ThrowEvent {
  origin: [number, number, number];
  aim: [number, number, number];
  /** [weapons] Untrusted: parse with parseWeapon. Older clients omit it (a Snowball). */
  weapon?: string;
  /** [weapons] Seeds the pellet spread so everyone sees the same shot. */
  seed?: number;
}

/** Sent by the thrower: the thrower's view decides what was hit. */
export interface HitEvent {
  target: string;
  /** Snowball travel direction, for knockback. */
  direction: [number, number, number];
  /** Damage set by the thrower (Snowpack bonus included). Untrusted: clamp with hitDamage; older clients omit it. */
  damage?: number;
  /** [weapons] Push strength in m/s. Untrusted: clamp with hitKnockback; older clients omit it. */
  knockback?: number;
}

/** Sent by whoever grabbed a pickup: the index into the map's pickups list. */
export interface PickupEvent {
  index: number;
}

/** Sent to a player who just joined: seconds until each map pickup is back (0 = there now). */
export interface PickupSyncEvent {
  left: number[];
}

/** Sent by a player who just got frozen, naming who froze them. */
export interface FreezeEvent {
  by: string;
}

const STATE_FLOATS = 11;
const CROUCHING = 1;
const FROZEN = 2;
/** Snowpack stacks live in bits 2-4 of the flags float; older clients send 0 there. */
const STACKS_SHIFT = 2;
const STACKS_MASK = 0b111;
/** [powerups] Power-up flags, above the stacks bits; older clients send 0 there. */
const INVISIBLE = 1 << 5;
const BRRZERK = 1 << 6;

export function encodeState(
  time: number,
  position: Vector3,
  velocity: Vector3,
  yaw: number,
  pitch: number,
  crouching: boolean,
  frozen: boolean,
  health: number,
  stacks = 0,
  invisible = false, // [powerups]
  brrzerk = false, // [powerups]
): Float32Array<ArrayBuffer> {
  const packed = (Math.max(0, Math.min(STACKS_MASK, Math.round(stacks))) & STACKS_MASK) << STACKS_SHIFT;
  return new Float32Array([
    time,
    position.x,
    position.y,
    position.z,
    velocity.x,
    velocity.y,
    velocity.z,
    yaw,
    pitch,
    (crouching ? CROUCHING : 0) | (frozen ? FROZEN : 0) | packed | (invisible ? INVISIBLE : 0) | (brrzerk ? BRRZERK : 0),
    health,
  ]);
}

export function decodeState(data: unknown): PlayerState | null {
  let floats: Float32Array;
  if (data instanceof ArrayBuffer) floats = new Float32Array(data);
  else if (ArrayBuffer.isView(data)) floats = new Float32Array(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength));
  else return null;
  if (floats.length !== STATE_FLOATS || floats.some((n) => !Number.isFinite(n))) return null;
  return {
    time: floats[0],
    position: [floats[1], floats[2], floats[3]],
    velocity: [floats[4], floats[5], floats[6]],
    yaw: floats[7],
    pitch: floats[8],
    crouching: (floats[9] & CROUCHING) !== 0,
    frozen: (floats[9] & FROZEN) !== 0,
    health: floats[10],
    stacks: (floats[9] >> STACKS_SHIFT) & STACKS_MASK,
    invisible: (floats[9] & INVISIBLE) !== 0,
    brrzerk: (floats[9] & BRRZERK) !== 0,
  };
}
