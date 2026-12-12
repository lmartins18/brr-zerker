// Pickups on the map: a snowy pedestal with a coloured ring, the item floating and spinning above it.
// Taken items vanish and pop back in when they respawn. Power-ups are bigger and get a light beam.

import * as THREE from 'three';
import { PICKUPS, type PickupKind } from '../content/pickups';
import type { PickupState } from '../sim/pickups';
import { mat, part } from './characters/parts';
import { buildPickupModel, glow } from './pickupModels';

const GROUP_COLOR = { weapon: '#ffb347', health: '#5be37a', armor: '#4fa8ff', ammo: '#7fcfff', powerup: '' } as const;
const POWERUP_COLOR: Partial<Record<PickupKind, string>> = { brrzerk: '#ff4a3d', whiteout: '#9adfff', sugarrush: '#ff7ac0' };

const FLOAT_Y = 0.95;
const SPIN = 1.4; // rad/s
const POP_TIME = 0.35;

interface Slot {
  spot: PickupState;
  item: THREE.Group;
  ring: THREE.Mesh;
  beam: THREE.Mesh | null;
  scale: number;
  wasUp: boolean;
  pop: number; // seconds since it came back, for the pop-in
  phase: number;
}

const colorOf = (kind: PickupKind) => POWERUP_COLOR[kind] ?? GROUP_COLOR[PICKUPS[kind].group];

export class PickupView {
  readonly group = new THREE.Group();
  private readonly slots: Slot[] = [];
  private elapsed = 0;

  /** `onRespawn` fires when an item comes back (not on the first frame), e.g. for a power-up spawn cue. */
  constructor(
    spots: PickupState[],
    private readonly onRespawn?: (spot: PickupState) => void,
  ) {
    const disc = new THREE.CylinderGeometry(0.6, 0.7, 0.12, 16);
    const snow = mat('#e9f1f7', { rough: 1 });
    spots.forEach((spot, i) => {
      const color = colorOf(spot.kind);
      const powerup = PICKUPS[spot.kind].group === 'powerup';
      const base = new THREE.Group();
      base.position.set(...spot.pos);
      this.group.add(base);
      const pedestal = part(base, disc, snow, { pos: [0, 0.06, 0] });
      pedestal.receiveShadow = true;
      const ring = part(base, new THREE.TorusGeometry(0.62, 0.045, 6, 24), glow(color), { pos: [0, 0.13, 0], rot: [Math.PI / 2, 0, 0] });
      const beam = powerup
        ? part(base, new THREE.CylinderGeometry(0.35, 0.5, 6, 12, 1, true), glow(color, 0.14), { pos: [0, 3, 0] })
        : null;
      const scale = powerup ? 1.6 : 1.4;
      const item = buildPickupModel(spot.kind);
      item.position.y = FLOAT_Y;
      item.scale.setScalar(scale);
      for (const o of item.children) o.castShadow = true;
      base.add(item);
      this.slots.push({ spot, item, ring, beam, scale, wasUp: true, pop: POP_TIME, phase: i * 1.7 });
    });
  }

  /** Call every rendered frame. `time` is the pickups' sim clock. */
  sync(time: number, dt: number) {
    this.elapsed += dt;
    for (const s of this.slots) {
      const up = s.spot.availableAt <= time;
      if (up && !s.wasUp) {
        s.pop = 0;
        this.onRespawn?.(s.spot);
      }
      s.wasUp = up;
      s.item.visible = up;
      if (s.beam) s.beam.visible = up;
      s.ring.scale.setScalar(up ? 1 : 0.6);
      if (!up) continue;
      s.pop = Math.min(POP_TIME, s.pop + dt);
      const k = s.pop / POP_TIME;
      // Overshoot a little, then settle
      const pop = k >= 1 ? 1 : 1 - Math.cos(k * Math.PI * 1.5) * (1 - k);
      s.item.scale.setScalar(s.scale * Math.max(0.01, pop));
      s.item.rotation.y = this.elapsed * SPIN + s.phase;
      s.item.position.y = FLOAT_Y + Math.sin(this.elapsed * 2 + s.phase) * 0.08;
    }
  }
}
