// Timed power-ups (SPEC §5.3) and the health/armor pickups that apply to Combat.
// Other code reads damageMultiplier, fireRateMultiplier, speedMultiplier and invisible.

import type { PickupKind } from '../content/pickups';
import type { Combat } from './combat';

export type BuffId = 'brrzerk' | 'whiteout' | 'sugarrush';

export const BUFF = {
  brrzerk: { name: 'Brr-zerk', duration: 20 },
  whiteout: { name: 'Whiteout', duration: 20 },
  sugarrush: { name: 'Sugar Rush', duration: 15 },
  brrzerkDamage: 3,
  sugarSpeed: 1.3,
  sugarFireRate: 1.5,
} as const;

/** Health and armor each pickup gives. */
export const ITEM = {
  cocoa: { health: 25 },
  thermos: { health: 100 },
  scarf: { armor: 25 },
  parka: { armor: 50 },
} as const;

const IDS: BuffId[] = ['brrzerk', 'whiteout', 'sugarrush'];

export interface BuffTimer {
  id: BuffId;
  name: string;
  /** Seconds left. */
  left: number;
  /** 1 when just picked up, 0 when it runs out. */
  fraction: number;
}

export class Buffs {
  /** Multiplies outgoing damage (Brr-zerk ×3). */
  damageMultiplier = 1;
  /** Multiplies fire rate (Sugar Rush). */
  fireRateMultiplier = 1;
  /** Multiplies run speed (Sugar Rush +30%). */
  speedMultiplier = 1;
  /** Near-invisible to others (Whiteout). */
  invisible = false;

  private readonly left: Record<BuffId, number> = { brrzerk: 0, whiteout: 0, sugarrush: 0 };

  /** Starts (or restarts) a power-up at its full duration. */
  apply(id: BuffId) {
    this.left[id] = BUFF[id].duration;
    this.update();
  }

  active(id: BuffId) {
    return this.left[id] > 0;
  }

  tick(dt: number) {
    for (const id of IDS) this.left[id] = Math.max(0, this.left[id] - dt);
    this.update();
  }

  /** Lose every buff (on freeze). */
  clear() {
    for (const id of IDS) this.left[id] = 0;
    this.update();
  }

  /** Active power-ups, for the HUD. */
  timers(): BuffTimer[] {
    return IDS.filter((id) => this.left[id] > 0).map((id) => ({
      id,
      name: BUFF[id].name,
      left: this.left[id],
      fraction: this.left[id] / BUFF[id].duration,
    }));
  }

  private update() {
    this.damageMultiplier = this.active('brrzerk') ? BUFF.brrzerkDamage : 1;
    this.speedMultiplier = this.active('sugarrush') ? BUFF.sugarSpeed : 1;
    this.fireRateMultiplier = this.active('sugarrush') ? BUFF.sugarFireRate : 1;
    this.invisible = this.active('whiteout');
  }
}

/**
 * Applies a health, armor or power-up pickup. Returns false for kinds this doesn't handle
 * (weapons and the snow pile), so the caller can pass those on.
 */
export function applyItem(kind: PickupKind, combat: Combat, buffs: Buffs): boolean {
  switch (kind) {
    case 'cocoa':
      combat.heal(ITEM.cocoa.health);
      return true;
    case 'thermos':
      combat.heal(ITEM.thermos.health, true);
      return true;
    case 'scarf':
      combat.addArmor(ITEM.scarf.armor);
      return true;
    case 'parka':
      combat.addArmor(ITEM.parka.armor);
      return true;
    case 'brrzerk':
    case 'whiteout':
    case 'sugarrush':
      buffs.apply(kind);
      return true;
    default:
      return false;
  }
}
