import { describe, expect, it } from 'vitest';
import { BUFF, Buffs, ITEM, applyItem } from './buffs';
import { COMBAT, Combat } from './combat';
import { TICK } from './constants';

function tickFor(buffs: Buffs, seconds: number) {
  for (let t = 0; t < seconds; t += TICK) buffs.tick(TICK);
}

describe('Buffs', () => {
  it('Brr-zerk triples damage until it runs out', () => {
    const buffs = new Buffs();
    buffs.apply('brrzerk');
    expect(buffs.damageMultiplier).toBe(3);
    tickFor(buffs, BUFF.brrzerk.duration - 1);
    expect(buffs.damageMultiplier).toBe(3);
    tickFor(buffs, 1.1);
    expect(buffs.damageMultiplier).toBe(1);
  });

  it('Sugar Rush speeds up movement and fire; Whiteout hides you', () => {
    const buffs = new Buffs();
    buffs.apply('sugarrush');
    buffs.apply('whiteout');
    expect(buffs.speedMultiplier).toBeCloseTo(1.3);
    expect(buffs.fireRateMultiplier).toBeGreaterThan(1);
    expect(buffs.invisible).toBe(true);
    expect(buffs.timers().map((t) => t.id)).toEqual(['whiteout', 'sugarrush']);
  });

  it('grabbing the same power-up again restarts its timer', () => {
    const buffs = new Buffs();
    buffs.apply('whiteout');
    tickFor(buffs, 15);
    buffs.apply('whiteout');
    expect(buffs.timers()[0].left).toBe(BUFF.whiteout.duration);
  });

  it('clear drops everything', () => {
    const buffs = new Buffs();
    buffs.apply('brrzerk');
    buffs.apply('sugarrush');
    buffs.clear();
    expect(buffs.timers()).toEqual([]);
    expect(buffs.damageMultiplier).toBe(1);
    expect(buffs.speedMultiplier).toBe(1);
  });
});

describe('applyItem', () => {
  it('Hot Cocoa heals up to max only', () => {
    const combat = new Combat();
    combat.takeHit(40);
    applyItem('cocoa', combat, new Buffs());
    expect(combat.health).toBe(COMBAT.maxHealth - 40 + ITEM.cocoa.health);
    applyItem('cocoa', combat, new Buffs());
    expect(combat.health).toBe(COMBAT.maxHealth);
  });

  it('Thermos overheals up to 200, then drains 1/s back to max', () => {
    const combat = new Combat();
    applyItem('thermos', combat, new Buffs());
    expect(combat.health).toBe(200);
    applyItem('thermos', combat, new Buffs());
    expect(combat.health).toBe(COMBAT.overhealMax);
    for (let t = 0; t < 10; t += TICK) combat.tick(TICK);
    expect(combat.health).toBeCloseTo(190, 0);
    for (let t = 0; t < 120; t += TICK) combat.tick(TICK);
    expect(combat.health).toBe(COMBAT.maxHealth);
  });

  it('Scarf and Parka stack armor up to 100', () => {
    const combat = new Combat();
    applyItem('parka', combat, new Buffs());
    applyItem('scarf', combat, new Buffs());
    expect(combat.armor).toBe(75);
    applyItem('parka', combat, new Buffs());
    expect(combat.armor).toBe(COMBAT.maxArmor);
  });

  it('leaves weapons and the snow pile to the caller', () => {
    expect(applyItem('flurry', new Combat(), new Buffs())).toBe(false);
    expect(applyItem('snowpile', new Combat(), new Buffs())).toBe(false);
  });
});
