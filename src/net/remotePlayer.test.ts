import RAPIER from '@dimforge/rapier3d-compat';
import { beforeAll, describe, expect, it } from 'vitest';
import { Arena } from '../sim/arena';
import type { PlayerState } from './protocol';
import { RemotePlayer, STALE_MS } from './remotePlayer';

const state = (time: number): PlayerState => ({
  time,
  position: [1, 0, 2],
  velocity: [0, 0, 0],
  yaw: 0,
  pitch: 0,
  crouching: false,
  frozen: false,
  health: 100,
  stacks: 0,
  invisible: false,
  brrzerk: false,
});

beforeAll(async () => {
  await RAPIER.init();
});

describe('RemotePlayer presence', () => {
  it('goes inactive after STALE_MS of silence and parks its collider out of the world', () => {
    const arena = new Arena({ name: 't', blocks: [], domes: [], ice: [], jumpPads: [], spawns: [], killY: -20 });
    const remote = new RemotePlayer('p1', 'Ana', arena);
    remote.receive(state(0), 1000);
    remote.sample(1200);
    expect(remote.isActive(1200)).toBe(true);
    expect(remote.collider.translation().y).toBeGreaterThan(-1);

    remote.sample(1000 + STALE_MS + 1);
    expect(remote.isActive(1000 + STALE_MS + 1)).toBe(false);
    expect(remote.collider.translation().y).toBeLessThan(-500);

    // Coming back (e.g. a background tab returning) makes them active again
    remote.receive(state(STALE_MS + 100), 1000 + STALE_MS + 100);
    expect(remote.isActive(1000 + STALE_MS + 100)).toBe(true);
  });
});
