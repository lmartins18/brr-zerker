import { PICKUP_RADIUS, PICKUPS, type PickupKind } from '../content/pickups';
import type { PickupSpot } from '../content/maps/types';

export interface PickupState {
  kind: PickupKind;
  pos: [number, number, number];
  /** Sim time (seconds) it is next available; 0 = available now. */
  availableAt: number;
}

/**
 * Pickup spots on the map. Whoever touches one first grabs it and tells everyone (reliable 'pickup' event);
 * every client then runs the same respawn timer. Players are trusted (SPEC §15.1), so two players grabbing
 * the same item in the same instant both get it.
 */
export class Pickups {
  readonly spots: PickupState[];
  time = 0;

  constructor(spots: PickupSpot[]) {
    this.spots = spots.map((s) => ({ kind: s.kind, pos: [...s.pos], availableAt: 0 }));
  }

  tick(dt: number) {
    this.time += dt;
  }

  /** Everything back on the map, for a fresh match. */
  reset() {
    for (const spot of this.spots) spot.availableAt = 0;
  }

  available(index: number): boolean {
    const spot = this.spots[index];
    return !!spot && spot.availableAt <= this.time;
  }

  /** Index of an available pickup the player at `feet` is touching, or -1. */
  touching(feet: { x: number; y: number; z: number }): number {
    for (let i = 0; i < this.spots.length; i++) {
      if (!this.available(i)) continue;
      const [x, y, z] = this.spots[i].pos;
      if (Math.hypot(feet.x - x, feet.z - z) <= PICKUP_RADIUS && Math.abs(feet.y - y) < 1.6) return i;
    }
    return -1;
  }

  /** Marks a pickup taken (by us or a peer). Returns its kind, or null if the index is invalid or already taken. */
  take(index: unknown): PickupKind | null {
    if (typeof index !== 'number' || !Number.isInteger(index) || !this.available(index)) return null;
    const spot = this.spots[index];
    spot.availableAt = this.time + PICKUPS[spot.kind].respawn;
    return spot.kind;
  }

  /** Seconds until each spot is back, for syncing a player who just joined. */
  snapshot(): number[] {
    return this.spots.map((s) => Math.max(0, s.availableAt - this.time));
  }

  /** Applies a peer's snapshot. Untrusted: wrong lengths and bad numbers are ignored. */
  applySnapshot(raw: unknown) {
    if (!Array.isArray(raw) || raw.length !== this.spots.length) return;
    raw.forEach((left, i) => {
      if (typeof left === 'number' && Number.isFinite(left) && left >= 0 && left <= 120) {
        this.spots[i].availableAt = this.time + left;
      }
    });
  }
}
