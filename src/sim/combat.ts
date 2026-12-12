import { SNOWPACK, Snowpack } from './snowpack';

export const COMBAT = {
  /** Default max health; each character sets its own (SPEC §6). */
  maxHealth: 100,
  snowballDamage: 20,
  /** Range a received hit's damage is clamped to, so a bad or hostile peer can't one-shot anyone. */
  minHitDamage: 5,
  /** [weapons] Avalanche direct hit (90) under Brr-zerk (×3). */
  maxHitDamage: 270,
  /** Horizontal push from a hit, in m/s. */
  knockbackSpeed: 7,
  /** Minimum upward speed after a hit, so the push isn't eaten by ground friction. */
  knockbackLift: 3,
  freezeTime: 2,
  spawnProtection: 1.5,
  /** [powerups] Thermos overheal cap and how fast health above max drains back (SPEC §5.1). */
  overhealMax: 200,
  overhealDecay: 1,
  /** [powerups] Armor ("Layers") cap and the share of each hit it soaks up. */
  maxArmor: 100,
  armorAbsorb: 2 / 3,
} as const;

export type HitResult = 'ignored' | 'hurt' | 'frozen';

/** Damage for a received hit event. Older clients don't send it, so they get the base snowball damage. */
export function hitDamage(raw: unknown): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return COMBAT.snowballDamage;
  return Math.max(COMBAT.minHitDamage, Math.min(COMBAT.maxHitDamage, raw));
}

/** The local player's health and freeze state. Each player owns their own health; throwers only report hits. */
export class Combat {
  maxHealth: number;
  health: number;
  frozenFor = 0;
  protectedFor = 0;
  /** [powerups] Armor ("Layers"): soaks 2/3 of each hit until it runs out. Lost on freeze. */
  armor = 0;
  /** Snowman passive: hits taken add Snowpack stacks. */
  packItOn = false;
  readonly snowpack = new Snowpack();

  constructor(maxHealth: number = COMBAT.maxHealth) {
    this.maxHealth = maxHealth;
    this.health = maxHealth;
  }

  get frozen() {
    return this.frozenFor > 0;
  }

  /** Highest health temporary Snowpack health can reach. */
  get overhealCap() {
    return this.maxHealth + SNOWPACK.maxStacks * SNOWPACK.healthPerStack;
  }

  /** Damage of a snowball this player throws, including the Snowpack bonus. */
  get throwDamage() {
    return COMBAT.snowballDamage * this.snowpack.damageMultiplier;
  }

  /** Applies a character's stats. Keeps the current health fraction so switching mid-life can't heal. */
  setCharacter(maxHealth: number, packItOn: boolean) {
    const fraction = Math.min(1, this.health / this.maxHealth);
    this.maxHealth = maxHealth;
    this.health = this.frozen ? 0 : fraction * maxHealth;
    this.packItOn = packItOn;
    this.snowpack.clear();
  }

  /** [powerups] Hot Cocoa heals up to max; Thermos (overheal) can go above it, up to COMBAT.overhealMax. */
  heal(amount: number, overheal = false) {
    if (this.frozen) return;
    const cap = overheal ? Math.max(this.maxHealth, COMBAT.overhealMax) : this.maxHealth;
    if (this.health < cap) this.health = Math.min(cap, this.health + amount);
  }

  /** [powerups] Scarf / Parka. */
  addArmor(amount: number) {
    if (this.frozen) return;
    this.armor = Math.min(COMBAT.maxArmor, this.armor + amount);
  }

  takeHit(damage: number): HitResult {
    if (this.frozen || this.protectedFor > 0) return 'ignored';
    // [powerups] Armor soaks its share first
    const soaked = Math.min(this.armor, damage * COMBAT.armorAbsorb);
    this.armor -= soaked;
    damage -= soaked;
    // Damage lands before any Snowpack bonus, so focused fire still wins
    this.health = Math.max(0, this.health - damage);
    if (this.health > 0) {
      if (this.packItOn && this.snowpack.add()) {
        this.health = Math.min(this.overhealCap, this.health + SNOWPACK.healthPerStack);
      }
      return 'hurt';
    }
    this.snowpack.clear();
    this.armor = 0; // [powerups]
    this.frozenFor = COMBAT.freezeTime;
    return 'frozen';
  }

  /** Returns true on the tick a freeze ends, when the player should respawn. */
  tick(dt: number): boolean {
    this.protectedFor = Math.max(0, this.protectedFor - dt);
    // Expired stacks take their temporary health with them
    if (this.snowpack.tick(dt)) this.health = Math.min(this.health, this.maxHealth);
    // [powerups] Overheal (above max plus any Snowpack health) drains back to max
    const ceiling = this.maxHealth + this.snowpack.stacks * SNOWPACK.healthPerStack;
    if (!this.frozen && this.health > ceiling) {
      this.health = Math.max(ceiling, this.health - COMBAT.overhealDecay * dt);
    }
    if (!this.frozen) return false;
    this.frozenFor = Math.max(0, this.frozenFor - dt);
    if (this.frozen) return false;
    this.health = this.maxHealth;
    this.protectedFor = COMBAT.spawnProtection;
    return true;
  }

  /** [match] A new round: thawed, full health, spawn protection. */
  reset() {
    this.frozenFor = 0;
    this.snowpack.clear();
    this.armor = 0;
    this.health = this.maxHealth;
    this.protectedFor = COMBAT.spawnProtection;
  }

  /** Throwing gives up spawn protection. */
  onFire() {
    this.protectedFor = 0;
  }
}
