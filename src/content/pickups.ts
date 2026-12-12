// Everything that spawns on the map (SPEC §5.2, §5.3): weapons, health, armor, ammo, power-ups.

export type WeaponId = 'snowball' | 'slushgun' | 'flurry' | 'icicle' | 'avalanche' | 'snowbomb';
export type ItemId = 'cocoa' | 'thermos' | 'scarf' | 'parka' | 'snowpile' | 'brrzerk' | 'whiteout' | 'sugarrush';
export type PickupKind = Exclude<WeaponId, 'snowball'> | ItemId;

export interface PickupDef {
  name: string;
  /** Seconds before it comes back after someone grabs it. */
  respawn: number;
  group: 'weapon' | 'health' | 'armor' | 'ammo' | 'powerup';
}

export const PICKUPS: Record<PickupKind, PickupDef> = {
  slushgun: { name: 'Slushgun', respawn: 20, group: 'weapon' },
  flurry: { name: 'Flurry', respawn: 20, group: 'weapon' },
  icicle: { name: 'Icicle Lance', respawn: 25, group: 'weapon' },
  avalanche: { name: 'Avalanche Launcher', respawn: 30, group: 'weapon' },
  snowbomb: { name: 'Snow Bomb', respawn: 25, group: 'weapon' },
  cocoa: { name: 'Hot Cocoa', respawn: 20, group: 'health' },
  thermos: { name: 'Thermos', respawn: 45, group: 'health' },
  scarf: { name: 'Scarf', respawn: 25, group: 'armor' },
  parka: { name: 'Parka', respawn: 45, group: 'armor' },
  snowpile: { name: 'Snow pile', respawn: 15, group: 'ammo' },
  brrzerk: { name: 'Brr-zerk', respawn: 90, group: 'powerup' },
  whiteout: { name: 'Whiteout', respawn: 90, group: 'powerup' },
  sugarrush: { name: 'Sugar Rush', respawn: 60, group: 'powerup' },
};

export const isWeapon = (kind: PickupKind): kind is Exclude<WeaponId, 'snowball'> => PICKUPS[kind].group === 'weapon';

/** How close (metres, feet to pickup centre, horizontal) a player must get to grab one. */
export const PICKUP_RADIUS = 1.2;
