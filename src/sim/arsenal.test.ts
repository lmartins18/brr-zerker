import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { hitKnockback, MAX_KNOCKBACK, parseWeapon, splashFalloff, splashPush, WEAPONS } from '../content/weapons';
import { Arsenal } from './arsenal';
import { pelletDirections } from './snowballs';

/** Runs ticks until the cooldown is surely over. */
const wait = (a: Arsenal, seconds = 2) => a.tick(seconds);

describe('Arsenal', () => {
  it('starts with only the Snowball', () => {
    const a = new Arsenal();
    expect(a.current).toBe('snowball');
    expect(a.owns('flurry')).toBe(false);
    a.select(2);
    expect(a.current).toBe('snowball');
  });

  it('switches to a new weapon on pickup and stacks ammo up to the max', () => {
    const a = new Arsenal();
    a.give('icicle');
    expect(a.current).toBe('icicle');
    expect(a.ammo.get('icicle')).toBe(WEAPONS.icicle.ammo);
    a.select(0);
    a.give('icicle');
    a.give('icicle');
    expect(a.current).toBe('snowball'); // already owned: no forced switch
    expect(a.ammo.get('icicle')).toBe(WEAPONS.icicle.maxAmmo);
  });

  it('spends ammo and falls back to the Snowball when empty', () => {
    const a = new Arsenal();
    a.give('avalanche');
    for (let i = 0; i < WEAPONS.avalanche.ammo; i++) {
      wait(a);
      expect(a.fire(true, false)).toBe('avalanche');
    }
    expect(a.current).toBe('snowball');
    expect(a.owns('avalanche')).toBe(false);
  });

  it('respects the cooldown and queues a click made during it', () => {
    const a = new Arsenal();
    a.give('slushgun');
    wait(a);
    expect(a.fire(true, true)).toBe('slushgun');
    expect(a.fire(true, true)).toBeNull();
    a.tick(WEAPONS.slushgun.cooldown);
    expect(a.fire(false, false)).toBe('slushgun');
  });

  it('holding the trigger fires at the hold rate; Sugar Rush speeds it up', () => {
    const a = new Arsenal();
    a.give('flurry');
    wait(a);
    let shots = 0;
    for (let t = 0; t < 60; t++) {
      a.tick(1 / 60);
      if (a.fire(false, true)) shots++;
    }
    expect(shots).toBeGreaterThanOrEqual(9);
    expect(shots).toBeLessThanOrEqual(11);
    a.reset();
    a.give('flurry');
    wait(a);
    shots = 0;
    for (let t = 0; t < 60; t++) {
      a.tick(1 / 60);
      if (a.fire(false, true, 1.5)) shots++;
    }
    expect(shots).toBeGreaterThanOrEqual(14);
  });

  it('cycles only through owned weapons', () => {
    const a = new Arsenal();
    a.give('flurry');
    a.give('snowbomb');
    a.select(0);
    a.select('next');
    expect(a.current).toBe('flurry');
    a.select('next');
    expect(a.current).toBe('snowbomb');
    a.select('next');
    expect(a.current).toBe('snowball');
    a.select('prev');
    expect(a.current).toBe('snowbomb');
  });

  it('snow pile tops up held weapons only', () => {
    const a = new Arsenal();
    expect(a.refill()).toBe(false);
    a.give('flurry');
    for (let i = 0; i < 10; i++) {
      wait(a);
      a.fire(true, false);
    }
    expect(a.refill()).toBe(true);
    expect(a.ammo.get('flurry')).toBe(WEAPONS.flurry.ammo - 10 + WEAPONS.flurry.ammo / 2);
    expect(a.owns('icicle')).toBe(false);
  });

  it('a new life takes every weapon away', () => {
    const a = new Arsenal();
    a.give('icicle');
    a.reset();
    expect(a.current).toBe('snowball');
    expect(a.owns('icicle')).toBe(false);
  });
});

describe('weapon data', () => {
  it('parses untrusted weapon ids and knockback', () => {
    expect(parseWeapon('icicle')).toBe('icicle');
    expect(parseWeapon('railgun')).toBe('snowball');
    expect(parseWeapon(undefined)).toBe('snowball');
    expect(hitKnockback(undefined)).toBe(WEAPONS.snowball.knockback);
    expect(hitKnockback(1e9)).toBe(MAX_KNOCKBACK);
    expect(hitKnockback(Number.NaN)).toBe(WEAPONS.snowball.knockback);
  });

  it('splash falls off linearly to the edge', () => {
    const splash = WEAPONS.avalanche.splash!;
    expect(splashFalloff(splash, 0)).toBe(1);
    expect(splashFalloff(splash, splash.radius / 2)).toBeCloseTo(0.5);
    expect(splashFalloff(splash, splash.radius * 2)).toBe(0);
  });

  it('spreads pellets the same way for the same seed, inside the cone', () => {
    const aim = new Vector3(0.3, 0.1, -1);
    const a = pelletDirections('slushgun', aim, 42);
    const b = pelletDirections('slushgun', aim, 42);
    expect(a).toHaveLength(WEAPONS.slushgun.pellets);
    a.forEach((dir, i) => expect(dir.distanceTo(b[i])).toBeLessThan(1e-9));
    const forward = aim.clone().normalize();
    for (const dir of a) expect(dir.angleTo(forward)).toBeLessThanOrEqual(WEAPONS.slushgun.spread + 1e-6);
    expect(pelletDirections('icicle', aim, 1)[0].distanceTo(forward)).toBeLessThan(1e-9);
  });
});

describe('splashPush', () => {
  const splash = WEAPONS.avalanche.splash!;

  it('pushes hardest at the center and still clearly at the edge of the blast', () => {
    expect(splashPush(splash, 1)).toBeCloseTo(splash.knockback);
    expect(splashPush(splash, 0.01)).toBeGreaterThan(splash.knockback * 0.3);
    expect(splashPush(splash, 0)).toBe(0);
  });

  it('stays within the per-hit cap', () => {
    expect(splashPush(splash, 1)).toBeLessThanOrEqual(MAX_KNOCKBACK);
  });
});
