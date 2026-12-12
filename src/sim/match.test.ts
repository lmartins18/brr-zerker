import { describe, expect, it } from 'vitest';
import {
  MATCH,
  addFreeze,
  clockMs,
  countdownMs,
  formatClock,
  hostStep,
  matchHost,
  matchSettings,
  newMatch,
  parseMatch,
  rank,
  receive,
  spreadSpawn,
  standings,
  tickClock,
  type MatchState,
} from './match';

const A = { id: 'a', name: 'Alice' };
const B = { id: 'b', name: 'Bob' };
const C = { id: 'c', name: 'Cleo' };
const settings = { target: 3, seconds: 30 };

/** Runs the host for `ms` in 100 ms steps. */
function run(state: MatchState, players = [A, B], ms = 100, settle = { ms: 0 }) {
  let changed = false;
  for (let t = 0; t < ms; t += 100) {
    tickClock(state, 100);
    changed = hostStep(state, players, settle, 100) || changed;
  }
  return changed;
}

function live() {
  const state = newMatch(settings);
  run(state, [A, B], MATCH.settleSeconds * 1000);
  return state;
}

describe('match flow', () => {
  it('stays in warmup alone, with no clock', () => {
    const state = newMatch(settings);
    expect(run(state, [A], 60_000)).toBe(false);
    expect(state.phase).toBe('warmup');
    expect(state.remainingMs).toBe(0);
  });

  it('starts a round once two players have been around for the settle time', () => {
    const state = newMatch(settings);
    const settle = { ms: 0 };
    run(state, [A, B], MATCH.settleSeconds * 1000 - 100, settle);
    expect(state.phase).toBe('warmup');
    run(state, [A, B], 100, settle);
    expect(state).toMatchObject({ phase: 'live', round: 1, seq: 1, scores: {}, frozen: {} });
    expect(countdownMs(state)).toBe(MATCH.countdownSeconds * 1000);
    expect(clockMs(state)).toBe(30_000);
  });

  it('resets warmup scores when the round starts', () => {
    const state = newMatch(settings);
    addFreeze(state, 'a', 'b');
    run(state, [A, B], MATCH.settleSeconds * 1000);
    expect(state.scores).toEqual({});
  });

  it('ends when someone reaches the target, naming the winner', () => {
    const state = live();
    for (let i = 0; i < 3; i++) addFreeze(state, 'b', 'a');
    expect(run(state)).toBe(true);
    expect(state).toMatchObject({ phase: 'ended', endsBy: 'target', winner: 'b', seq: 2 });
    expect(state.remainingMs).toBe(MATCH.endedSeconds * 1000);
  });

  it('ends when time runs out; ties go to fewest times frozen', () => {
    const state = live();
    addFreeze(state, 'a', 'c');
    addFreeze(state, 'b', 'a');
    addFreeze(state, 'b', 'c');
    addFreeze(state, 'a', 'b');
    addFreeze(state, 'c', 'b');
    run(state, [A, B, C], 30_000 + MATCH.countdownSeconds * 1000);
    expect(state).toMatchObject({ phase: 'ended', endsBy: 'time' });
    // a and b both have 2 freezes; a was frozen once, b twice
    expect(state.winner).toBe('a');
  });

  it('does not count freezes on the winner screen', () => {
    const state = live();
    for (let i = 0; i < 3; i++) addFreeze(state, 'a', 'b');
    run(state);
    addFreeze(state, 'b', 'a');
    expect(state.scores.b).toBeUndefined();
  });

  it('starts the next round after the winner screen, with fresh scores', () => {
    const state = live();
    for (let i = 0; i < 3; i++) addFreeze(state, 'a', 'b');
    run(state);
    run(state, [A, B], MATCH.endedSeconds * 1000);
    expect(state).toMatchObject({ phase: 'live', round: 2, scores: {}, frozen: {} });
    expect(state.winner).toBeUndefined();
  });

  it('goes back to warmup when only one player is left', () => {
    const state = live();
    run(state, [A]);
    expect(state.phase).toBe('warmup');
    // ...and after the winner screen too
    const ended = live();
    for (let i = 0; i < 3; i++) addFreeze(ended, 'a', 'b');
    run(ended);
    run(ended, [A], MATCH.endedSeconds * 1000);
    expect(ended).toMatchObject({ phase: 'warmup', scores: {} });
  });
});

describe('ranking', () => {
  it('orders by freezes, then fewest times frozen, then name', () => {
    const rows = rank([
      { id: 'x', name: 'zed', freezes: 2, frozen: 1 },
      { id: 'y', name: 'Amy', freezes: 2, frozen: 1 },
      { id: 'z', name: 'Bo', freezes: 2, frozen: 0 },
      { id: 'w', name: 'Al', freezes: 5, frozen: 9 },
    ]);
    expect(rows.map((r) => r.id)).toEqual(['w', 'z', 'y', 'x']);
  });

  it('includes players who have not scored', () => {
    const state = live();
    addFreeze(state, 'b', 'a');
    expect(standings(state, [A, B, C]).map((s) => [s.id, s.freezes, s.frozen])).toEqual([
      ['b', 1, 0],
      ['c', 0, 0],
      ['a', 0, 1],
    ]);
  });
});

describe('sync between peers', () => {
  it('a late joiner adopts the newer state, scores included', () => {
    const host = live();
    addFreeze(host, 'a', 'b');
    addFreeze(host, 'a', 'b');
    const joiner = newMatch(settings);
    expect(receive(joiner, structuredClone(host), false)).toBe('adopted');
    expect(joiner).toEqual(host);
  });

  it('ignores older states', () => {
    const host = live();
    const stale = newMatch(settings);
    expect(receive(host, stale, true)).toBe('stale');
    expect(host.phase).toBe('live');
  });

  it('merges scores by the highest count, healing a lost freeze event', () => {
    const mine = live();
    const theirs = structuredClone(mine);
    addFreeze(mine, 'a', 'b');
    addFreeze(theirs, 'b', 'a');
    receive(mine, theirs, false);
    expect(mine.scores).toEqual({ a: 1, b: 1 });
    expect(mine.frozen).toEqual({ a: 1, b: 1 });
  });

  it('corrects the clock only from the host, and only when it drifted', () => {
    const mine = live();
    const host = structuredClone(mine);
    host.remainingMs -= 100;
    receive(mine, host, true);
    expect(mine.remainingMs).toBe(host.remainingMs + 100);
    host.remainingMs -= 1000;
    receive(mine, host, false);
    expect(mine.remainingMs).not.toBe(host.remainingMs);
    receive(mine, host, true);
    expect(mine.remainingMs).toBe(host.remainingMs);
  });

  it('the next host carries on from its own copy', () => {
    const host = live();
    const next = structuredClone(host);
    for (let i = 0; i < 3; i++) addFreeze(next, 'b', 'a');
    // The old host left; the next one runs the same rules
    run(next, [B, C]);
    expect(next).toMatchObject({ phase: 'ended', winner: 'b' });
  });

  it('picks the lowest peer id as host', () => {
    expect(matchHost('m', ['q', 'c', 'x'])).toBe('c');
    expect(matchHost('a', ['q'])).toBe('a');
    expect(matchHost('', [])).toBe('');
  });

  it('validates messages from other browsers', () => {
    const state = live();
    expect(parseMatch(JSON.parse(JSON.stringify(state)))).toEqual(state);
    expect(parseMatch({ ...state, phase: 'party' })).toBeNull();
    expect(parseMatch({ ...state, scores: { a: -1 } })).toBeNull();
    expect(parseMatch({ ...state, remainingMs: Infinity })).toBeNull();
    expect(parseMatch(null)).toBeNull();
  });
});

describe('helpers', () => {
  it('formats the clock', () => {
    expect(formatClock(252_000)).toBe('4:12');
    expect(formatClock(300_000)).toBe('5:00');
    expect(formatClock(9_100)).toBe('0:10');
    expect(formatClock(0)).toBe('0:00');
  });

  it('reads dev overrides from the URL only in dev builds', () => {
    expect(matchSettings('?matchSeconds=30&target=3', true)).toEqual({ target: 3, seconds: 30 });
    expect(matchSettings('?matchSeconds=30&target=3', false)).toEqual({ target: MATCH.target, seconds: MATCH.seconds });
    expect(matchSettings('?target=-2&matchSeconds=abc', true)).toEqual({ target: MATCH.target, seconds: MATCH.seconds });
  });

  it('spawns away from other players', () => {
    const spawns = [
      { pos: [0, 0, 0] as const, yaw: 0 },
      { pos: [20, 0, 0] as const, yaw: 0 },
      { pos: [40, 0, 0] as const, yaw: 0 },
    ];
    for (let i = 0; i < 20; i++) expect(spreadSpawn(spawns, [{ x: 1, z: 0 }]).pos[0]).toBe(40);
  });
});
