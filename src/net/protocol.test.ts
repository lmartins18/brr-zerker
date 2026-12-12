import { Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { decodeState, encodeState } from './protocol';

const zero = new Vector3();

describe('state packet', () => {
  it('round-trips Snowpack stacks next to the crouch and frozen flags', () => {
    const state = decodeState(encodeState(1, zero, zero, 0, 0, true, false, 125, 5))!;
    expect(state.stacks).toBe(5);
    expect(state.crouching).toBe(true);
    expect(state.frozen).toBe(false);
    expect(state.health).toBe(125);
  });

  it('reads packets from older clients as zero stacks', () => {
    const old = encodeState(1, zero, zero, 0, 0, true, true, 50);
    old[9] = 3; // crouching | frozen, nothing else
    expect(decodeState(old)).toMatchObject({ crouching: true, frozen: true, stacks: 0 });
  });

  it('clamps the stack count to what fits', () => {
    expect(decodeState(encodeState(1, zero, zero, 0, 0, false, false, 100, 99))!.stacks).toBe(7);
    expect(decodeState(encodeState(1, zero, zero, 0, 0, false, false, 100, -2))!.stacks).toBe(0);
  });

  // [powerups]
  it('round-trips the Whiteout and Brr-zerk flags without disturbing stacks', () => {
    const state = decodeState(encodeState(1, zero, zero, 0, 0, true, false, 100, 7, true, true))!;
    expect(state).toMatchObject({ crouching: true, stacks: 7, invisible: true, brrzerk: true });
    const plain = decodeState(encodeState(1, zero, zero, 0, 0, false, false, 100, 3))!;
    expect(plain).toMatchObject({ stacks: 3, invisible: false, brrzerk: false });
  });
});
