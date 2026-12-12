/** One tick of player intent, independent of the device that produced it. */
export interface InputFrame {
  /** Strafe, -1 (left) to 1 (right). */
  moveX: number;
  /** Forward/back, -1 (back) to 1 (forward). */
  moveZ: number;
  jump: boolean;
  crouch: boolean;
  /** Dodge requested this tick, as a local direction on the same axes as moveX/moveZ. */
  dodge: { x: number; z: number } | null;
  /** Trigger pressed this tick (click / tap). */
  fire: boolean;
  /** [weapons] Trigger held down: automatic weapons keep firing. */
  fireHeld?: boolean;
  /** [weapons] Weapon switch requested this tick: a 0-based slot, or cycle. */
  weapon?: number | 'next' | 'prev';
  /** Character ability pressed this tick (E / touch button). Optional so older frame builders still type-check. */
  ability?: boolean;
  yaw: number;
  pitch: number;
}
