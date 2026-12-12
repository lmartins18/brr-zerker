import type { WeaponId } from '../content/pickups';
import { WEAPON_ORDER, WEAPONS } from '../content/weapons';

/** Weapon slot to switch to: a 0-based slot index, or cycle. */
export type WeaponSwitch = number | 'next' | 'prev';

/**
 * The local player's weapons and ammo. Each life starts with only the Snowball; the rest are picked up on the map.
 * Out of ammo switches back to the Snowball.
 */
export class Arsenal {
  current: WeaponId = 'snowball';
  /** Ammo per weapon. A weapon is owned while it has ammo; the Snowball is always owned. */
  readonly ammo = new Map<WeaponId, number>();
  /** Seconds until the next shot is allowed. */
  private cooldown = 0;
  /** A click that came in during the cooldown fires as soon as it ends. */
  private queued = false;

  owns(id: WeaponId): boolean {
    return id === 'snowball' || (this.ammo.get(id) ?? 0) > 0;
  }

  /** Picking up a weapon: adds its ammo (up to the max), and switches to it if it's new. */
  give(id: WeaponId) {
    if (id === 'snowball') return;
    const def = WEAPONS[id];
    const isNew = !this.owns(id);
    this.ammo.set(id, Math.min(def.maxAmmo, (this.ammo.get(id) ?? 0) + def.ammo));
    if (isNew) this.switchTo(id);
  }

  /** Snow pile: half a pickup's worth of ammo for every weapon held. Returns false if nothing was held. */
  refill(): boolean {
    let any = false;
    for (const [id, left] of this.ammo) {
      if (left <= 0) continue;
      const def = WEAPONS[id];
      this.ammo.set(id, Math.min(def.maxAmmo, left + Math.ceil(def.ammo / 2)));
      any = true;
    }
    return any;
  }

  select(choice: WeaponSwitch) {
    const owned = WEAPON_ORDER.filter((id) => this.owns(id));
    if (typeof choice === 'number') {
      const id = WEAPON_ORDER[choice];
      if (id && this.owns(id)) this.switchTo(id);
      return;
    }
    const at = owned.indexOf(this.current);
    const step = choice === 'next' ? 1 : -1;
    this.switchTo(owned[(at + step + owned.length) % owned.length]);
  }

  tick(dt: number) {
    this.cooldown = Math.max(0, this.cooldown - dt);
  }

  /**
   * One tick of trigger input. Returns the weapon that fired, or null.
   * `pressed` = clicked/tapped this tick, `held` = trigger down. `rate` multiplies fire rate (Sugar Rush).
   */
  fire(pressed: boolean, held: boolean, rate = 1): WeaponId | null {
    if (pressed) this.queued = true;
    const def = WEAPONS[this.current];
    const wanted = this.queued || held;
    // Tiny epsilon: a 0.1 s cooldown is exactly 6 ticks, not 7 from float drift
    if (!wanted || this.cooldown > 1e-6) return null;
    const fired = this.current;
    this.cooldown = (this.queued ? def.cooldown : def.holdCooldown) / Math.max(0.1, rate);
    this.queued = false;
    if (fired !== 'snowball') {
      const left = (this.ammo.get(fired) ?? 0) - 1;
      this.ammo.set(fired, left);
      if (left <= 0) this.switchTo('snowball');
    }
    return fired;
  }

  /** New life: back to just the Snowball. */
  reset() {
    this.ammo.clear();
    this.current = 'snowball';
    this.cooldown = 0;
    this.queued = false;
  }

  private switchTo(id: WeaponId) {
    if (id === this.current) return;
    this.current = id;
    this.queued = false;
    // Switching is near-instant, but not a way to skip a slow weapon's reload
    this.cooldown = Math.min(Math.max(this.cooldown, 0.15), 0.3);
  }
}
