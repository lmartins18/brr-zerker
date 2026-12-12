import type { PickupKind } from '../pickups';

export type Vec3Tuple = [number, number, number];

export interface Block {
  /** Center of the box. */
  pos: Vec3Tuple;
  size: Vec3Tuple;
  /** Euler rotation in radians (XYZ order). */
  rot?: Vec3Tuple;
  color: number;
}

/** Half-sphere sitting on the floor, e.g. an igloo. */
export interface Dome {
  pos: Vec3Tuple;
  radius: number;
  color: number;
}

/** Low-friction rectangle on the floor, in x/z. */
export interface IceZone {
  min: [number, number];
  max: [number, number];
}

export interface JumpPad {
  pos: Vec3Tuple;
  radius: number;
  /** Velocity the player is given on contact. */
  launch: Vec3Tuple;
}

export interface SpawnPoint {
  /** Feet position. */
  pos: Vec3Tuple;
  yaw: number;
}

/** Where a weapon, health, armor, ammo or power-up spawns. */
export interface PickupSpot {
  /** Floor position under the pickup. */
  pos: Vec3Tuple;
  kind: PickupKind;
}

export interface MapData {
  name: string;
  blocks: Block[];
  domes: Dome[];
  ice: IceZone[];
  jumpPads: JumpPad[];
  spawns: SpawnPoint[];
  /** Optional so small test maps can leave it out. */
  pickups?: PickupSpot[];
  /** Players who fall below this height respawn. */
  killY: number;
}
