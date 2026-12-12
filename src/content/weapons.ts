// Weapon tuning (SPEC §5.2). Starting values; tune here, nowhere else.

import type { WeaponId } from './pickups';

export interface Splash {
  /** Metres from the burst to where damage and push reach zero. */
  radius: number;
  /** At the centre; falls off linearly to the edge. */
  damage: number;
  /** Push at the centre, m/s. */
  knockback: number;
}

export interface WeaponDef {
  id: WeaponId;
  name: string;
  /** Damage per projectile on a direct hit. */
  damage: number;
  /** Projectiles per shot. */
  pellets: number;
  /** Random cone half-angle per pellet, radians. */
  spread: number;
  speed: number;
  gravity: number;
  /** Drawn size; hits are still tested along the centre line. */
  radius: number;
  /** Seconds between shots when clicking. */
  cooldown: number;
  /** Seconds between shots while the trigger is held. */
  holdCooldown: number;
  /** Ammo in a fresh pickup; 0 = infinite (the Snowball). */
  ammo: number;
  maxAmmo: number;
  /** Push on a direct hit, m/s. */
  knockback: number;
  splash?: Splash;
  /** Seconds before it bursts on its own (bombs). */
  fuse?: number;
  /** Speed kept when bouncing off the world; 0 = stops on first contact. */
  bounce?: number;
}

export const WEAPONS: Record<WeaponId, WeaponDef> = {
  snowball: {
    id: 'snowball', name: 'Snowball', damage: 20, pellets: 1, spread: 0, speed: 30, gravity: 12, radius: 0.15,
    cooldown: 0.12, holdCooldown: 0.3, ammo: 0, maxAmmo: 0, knockback: 7,
  },
  slushgun: {
    id: 'slushgun', name: 'Slushgun', damage: 8, pellets: 7, spread: 0.075, speed: 36, gravity: 10, radius: 0.08,
    cooldown: 0.85, holdCooldown: 0.85, ammo: 12, maxAmmo: 24, knockback: 2,
  },
  flurry: {
    id: 'flurry', name: 'Flurry', damage: 8, pellets: 1, spread: 0.035, speed: 40, gravity: 8, radius: 0.09,
    cooldown: 0.1, holdCooldown: 0.1, ammo: 60, maxAmmo: 120, knockback: 2.5,
  },
  icicle: {
    id: 'icicle', name: 'Icicle Lance', damage: 70, pellets: 1, spread: 0, speed: 110, gravity: 1, radius: 0.07,
    cooldown: 1.1, holdCooldown: 1.1, ammo: 6, maxAmmo: 12, knockback: 6,
  },
  avalanche: {
    id: 'avalanche', name: 'Avalanche Launcher', damage: 90, pellets: 1, spread: 0, speed: 24, gravity: 5, radius: 0.3,
    cooldown: 0.9, holdCooldown: 0.9, ammo: 6, maxAmmo: 12, knockback: 10,
    splash: { radius: 4.5, damage: 60, knockback: 22 },
  },
  snowbomb: {
    id: 'snowbomb', name: 'Snow Bomb', damage: 0, pellets: 1, spread: 0, speed: 17, gravity: 20, radius: 0.22,
    cooldown: 0.8, holdCooldown: 0.8, ammo: 5, maxAmmo: 10, knockback: 0,
    splash: { radius: 4.5, damage: 70, knockback: 18 }, fuse: 1.6, bounce: 0.55,
  },
};

/** Slot order: number keys 1–6 and the weapon bar. */
export const WEAPON_ORDER: WeaponId[] = ['snowball', 'slushgun', 'flurry', 'icicle', 'avalanche', 'snowbomb'];

/** Your own splash hurts you this much (snow-jumping costs a little health). */
export const SELF_SPLASH = 0.5;

/** A weapon id from the network. Untrusted: anything unknown is a Snowball (older clients send nothing). */
export function parseWeapon(raw: unknown): WeaponId {
  return WEAPON_ORDER.find((id) => id === raw) ?? 'snowball';
}

/** Push strength from a hit event. Untrusted: clamped; older clients send nothing and get the Snowball's. */
/** Strongest push a single hit may give, in m/s: enough for a launcher blast to throw players across the arena. */
export const MAX_KNOCKBACK = 30;

/**
 * How hard a blast pushes at a given falloff (1 at the center, 0 at the edge). Everyone inside the radius gets
 * at least a third of the push, so an explosion visibly moves the whole group, not just whoever stood on it.
 */
export function splashPush(splash: Splash, falloff: number): number {
  return falloff > 0 ? splash.knockback * (0.35 + 0.65 * falloff) : 0;
}

export function hitKnockback(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return WEAPONS.snowball.knockback;
  return Math.max(0, Math.min(MAX_KNOCKBACK, raw));
}

/** Linear falloff: full damage/push at the centre, none at the edge. Returns 0..1. */
export function splashFalloff(splash: Splash, distance: number): number {
  return Math.max(0, 1 - distance / splash.radius);
}
