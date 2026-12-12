import { describe, expect, it } from 'vitest';
import { COMBAT, Combat } from './combat';
import { TICK } from './constants';

const hitsToFreeze = Math.ceil(COMBAT.maxHealth / COMBAT.snowballDamage);

function tickFor(combat: Combat, seconds: number) {
  let respawned = false;
  for (let t = 0; t < seconds; t += TICK) respawned = combat.tick(TICK) || respawned;
  return respawned;
}

describe('Combat', () => {
  it('freezes after enough hits', () => {
    const combat = new Combat();
    for (let i = 1; i < hitsToFreeze; i++) expect(combat.takeHit(COMBAT.snowballDamage)).toBe('hurt');
    expect(combat.takeHit(COMBAT.snowballDamage)).toBe('frozen');
    expect(combat.frozen).toBe(true);
  });

  it('ignores hits while frozen, then respawns at full health with protection', () => {
    const combat = new Combat();
    for (let i = 0; i < hitsToFreeze; i++) combat.takeHit(COMBAT.snowballDamage);
    expect(combat.takeHit(COMBAT.snowballDamage)).toBe('ignored');
    expect(tickFor(combat, COMBAT.freezeTime + TICK)).toBe(true);
    expect(combat.frozen).toBe(false);
    expect(combat.health).toBe(COMBAT.maxHealth);
    expect(combat.takeHit(COMBAT.snowballDamage)).toBe('ignored');
  });

  it('loses spawn protection when it expires or when throwing', () => {
    const combat = new Combat();
    combat.protectedFor = COMBAT.spawnProtection;
    tickFor(combat, COMBAT.spawnProtection + TICK);
    expect(combat.takeHit(COMBAT.snowballDamage)).toBe('hurt');

    combat.protectedFor = COMBAT.spawnProtection;
    combat.onFire();
    expect(combat.takeHit(COMBAT.snowballDamage)).toBe('hurt');
  });
});

// [powerups]
describe('Combat armor', () => {
  it('soaks 2/3 of each hit until it runs out', () => {
    const combat = new Combat();
    combat.addArmor(25);
    combat.takeHit(30);
    expect(combat.armor).toBe(5);
    expect(combat.health).toBe(COMBAT.maxHealth - 10);
    combat.takeHit(30);
    expect(combat.armor).toBe(0);
    expect(combat.health).toBe(COMBAT.maxHealth - 10 - 25);
  });

  it('is lost on freeze', () => {
    const combat = new Combat();
    combat.addArmor(10);
    while (combat.takeHit(COMBAT.maxHitDamage) !== 'frozen');
    expect(combat.armor).toBe(0);
  });
});
