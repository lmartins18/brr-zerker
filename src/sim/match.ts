// [match] Free-for-all match flow (SPEC §7): warmup until two players are around, a timed live round that ends at
// the target freezes or when time runs out, a winner screen, then the next round. Pure logic: net/matchSync.ts
// shares it between peers (the match host decides phase changes) and main.ts shows it.

export const MATCH = {
  /** Freezes that win a round. The spec's 25 is long for a demo. */
  target: 10,
  /** Round length (after the countdown). The spec's 10 min is long for a demo. */
  seconds: 300,
  /** The winner screen, before the next round starts. */
  endedSeconds: 10,
  /** "3, 2, 1, Fight!" at the start of a round, before the clock starts. */
  countdownSeconds: 3,
  /** Two players must be around this long before a round starts (time for late joiners to sync). */
  settleSeconds: 2,
  minPlayers: 2,
  /** The timer turns red and pulses for the last this many seconds. */
  hurrySeconds: 30,
} as const;

export interface MatchSettings {
  target: number;
  seconds: number;
}

/**
 * The defaults, or in dev builds `?target=3&matchSeconds=30` for testing. Production ignores the URL.
 */
export function matchSettings(search: string, dev: boolean): MatchSettings {
  const settings: MatchSettings = { target: MATCH.target, seconds: MATCH.seconds };
  if (!dev) return settings;
  const params = new URLSearchParams(search);
  const target = Number(params.get('target'));
  const seconds = Number(params.get('matchSeconds'));
  if (Number.isInteger(target) && target >= 1 && target <= 100) settings.target = target;
  if (Number.isFinite(seconds) && seconds >= 5 && seconds <= 3600) settings.seconds = Math.round(seconds);
  return settings;
}

export type Phase = 'warmup' | 'live' | 'ended';
export type EndReason = 'target' | 'time';

/** The shared match state; also the `match` network message. Scores are keyed by peer id. */
export interface MatchState {
  /** Rounds started so far (0 in the first warmup). */
  round: number;
  /** Bumped on every phase change, so a newer state always wins over an older one. */
  seq: number;
  phase: Phase;
  /** live: countdown + clock left; ended: until the next round; warmup: 0. */
  remainingMs: number;
  /** The round's clock length (without the countdown). */
  lengthMs: number;
  target: number;
  /** Freezes by player. */
  scores: Record<string, number>;
  /** Times frozen, by player (the first tie-break). */
  frozen: Record<string, number>;
  endsBy?: EndReason;
  winner?: string;
}

export function newMatch(settings: MatchSettings = MATCH): MatchState {
  return {
    round: 0,
    seq: 0,
    phase: 'warmup',
    remainingMs: 0,
    lengthMs: settings.seconds * 1000,
    target: settings.target,
    scores: {},
    frozen: {},
  };
}

/** Milliseconds of "3, 2, 1" left at the start of a live round (0 once the clock runs). */
export function countdownMs(state: MatchState): number {
  return state.phase === 'live' ? Math.max(0, state.remainingMs - state.lengthMs) : 0;
}

/** Milliseconds on the round clock (it shows the full length during the countdown). */
export function clockMs(state: MatchState): number {
  return state.phase === 'live' ? Math.min(state.lengthMs, state.remainingMs) : 0;
}

/** "4:12". */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export interface Standing {
  id: string;
  name: string;
  freezes: number;
  frozen: number;
}

/** Most freezes first; ties go to fewest times frozen, then name, then id (so every client agrees). */
export function rank(rows: readonly Standing[]): Standing[] {
  const text = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
  return [...rows].sort(
    (a, b) =>
      b.freezes - a.freezes || a.frozen - b.frozen || text(a.name.toLowerCase(), b.name.toLowerCase()) || text(a.id, b.id),
  );
}

export interface Player {
  id: string;
  name: string;
}

export function standings(state: MatchState, players: readonly Player[]): Standing[] {
  return rank(players.map(({ id, name }) => ({ id, name, freezes: state.scores[id] ?? 0, frozen: state.frozen[id] ?? 0 })));
}

/** Counts a freeze (every client does, from freeze events). Freezes on the winner screen don't count. */
export function addFreeze(state: MatchState, by: string, victim: string) {
  if (state.phase === 'ended') return;
  if (by) state.scores[by] = (state.scores[by] ?? 0) + 1;
  if (victim) state.frozen[victim] = (state.frozen[victim] ?? 0) + 1;
}

/** Whether a present player has reached the target in a live round. */
export function targetReached(state: MatchState, players: readonly Player[]): boolean {
  return state.phase === 'live' && players.some(({ id }) => (state.scores[id] ?? 0) >= state.target);
}

/** Runs the clocks; every client does this between the host's updates. */
export function tickClock(state: MatchState, dtMs: number) {
  if (state.phase !== 'warmup') state.remainingMs = Math.max(0, state.remainingMs - dtMs);
}

function startRound(state: MatchState) {
  state.round++;
  state.seq++;
  state.phase = 'live';
  state.remainingMs = state.lengthMs + MATCH.countdownSeconds * 1000;
  state.scores = {};
  state.frozen = {};
  delete state.endsBy;
  delete state.winner;
}

function toWarmup(state: MatchState, resetScores: boolean) {
  state.seq++;
  state.phase = 'warmup';
  state.remainingMs = 0;
  if (resetScores) {
    state.scores = {};
    state.frozen = {};
  }
  delete state.endsBy;
  delete state.winner;
}

function end(state: MatchState, players: readonly Player[], reason: EndReason) {
  state.seq++;
  state.phase = 'ended';
  state.remainingMs = MATCH.endedSeconds * 1000;
  state.endsBy = reason;
  state.winner = standings(state, players)[0]?.id;
}

/**
 * The match host's phase changes, run after tickClock. `players` are the players around right now (us included);
 * `settle` carries how long enough players have been around. Returns true when the phase changed.
 */
export function hostStep(state: MatchState, players: readonly Player[], settle: { ms: number }, dtMs: number): boolean {
  const enough = players.length >= MATCH.minPlayers;
  settle.ms = enough ? settle.ms + dtMs : 0;
  switch (state.phase) {
    case 'warmup':
      if (settle.ms < MATCH.settleSeconds * 1000) return false;
      startRound(state);
      return true;
    case 'live':
      if (!enough) toWarmup(state, false);
      else if (targetReached(state, players)) end(state, players, 'target');
      else if (state.remainingMs <= 0) end(state, players, 'time');
      else return false;
      return true;
    case 'ended':
      if (state.remainingMs > 0) return false;
      if (enough) startRound(state);
      else toWarmup(state, true);
      return true;
  }
}

/**
 * Applies a match message from another player. A newer state (higher seq) replaces ours: a phase change, or a late
 * joiner catching up. The same state merges scores (highest count wins, so a lost freeze event heals), and from
 * the host also corrects the clock and phase. Older states are ignored.
 */
export function receive(state: MatchState, msg: MatchState, fromHost: boolean): 'adopted' | 'merged' | 'stale' {
  if (msg.seq < state.seq) return 'stale';
  if (msg.seq > state.seq) {
    Object.assign(state, { ...msg, scores: { ...msg.scores }, frozen: { ...msg.frozen } });
    if (!msg.endsBy) delete state.endsBy;
    if (!msg.winner) delete state.winner;
    return 'adopted';
  }
  for (const [id, n] of Object.entries(msg.scores)) state.scores[id] = Math.max(state.scores[id] ?? 0, n);
  for (const [id, n] of Object.entries(msg.frozen)) state.frozen[id] = Math.max(state.frozen[id] ?? 0, n);
  if (fromHost) {
    state.round = msg.round;
    state.phase = msg.phase;
    state.target = msg.target;
    state.lengthMs = msg.lengthMs;
    if (Math.abs(msg.remainingMs - state.remainingMs) > 250) state.remainingMs = msg.remainingMs;
    if (msg.endsBy) state.endsBy = msg.endsBy;
    if (msg.winner) state.winner = msg.winner;
  }
  return 'merged';
}

/** Drops a player who left. */
export function forget(state: MatchState, id: string) {
  delete state.scores[id];
  delete state.frozen[id];
}

const PHASES: readonly Phase[] = ['warmup', 'live', 'ended'];

function counts(data: unknown): Record<string, number> | null {
  if (!data || typeof data !== 'object') return null;
  const entries = Object.entries(data as Record<string, unknown>);
  if (entries.length > 64) return null;
  const out: Record<string, number> = {};
  for (const [id, n] of entries) {
    if (id.length > 64 || typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 100000) return null;
    out[id] = n;
  }
  return out;
}

/** Match messages come from other players' browsers, so check the shape before trusting them. */
export function parseMatch(data: unknown): MatchState | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  const int = (v: unknown, max: number) => typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= max;
  if (!int(d.round, 1e6) || !int(d.seq, 1e7) || !PHASES.includes(d.phase as Phase)) return null;
  if (typeof d.remainingMs !== 'number' || !Number.isFinite(d.remainingMs) || d.remainingMs < 0 || d.remainingMs > 4e6) return null;
  if (!int(d.lengthMs, 4e6) || (d.lengthMs as number) < 1000 || !int(d.target, 1000) || (d.target as number) < 1) return null;
  const scores = counts(d.scores);
  const frozen = counts(d.frozen ?? {});
  if (!scores || !frozen) return null;
  const state: MatchState = {
    round: d.round as number,
    seq: d.seq as number,
    phase: d.phase as Phase,
    remainingMs: d.remainingMs,
    lengthMs: d.lengthMs as number,
    target: d.target as number,
    scores,
    frozen,
  };
  if (d.endsBy === 'target' || d.endsBy === 'time') state.endsBy = d.endsBy;
  if (typeof d.winner === 'string' && d.winner.length <= 64) state.winner = d.winner;
  return state;
}

/** The match host: the lowest peer id among the players around (the lobby's host rule). */
export function matchHost(selfId: string, peerIds: readonly string[]): string {
  return [selfId, ...peerIds].filter(Boolean).sort()[0] ?? '';
}

export interface SpawnPoint {
  pos: readonly [number, number, number];
  yaw: number;
}

/**
 * A spawn point away from the other players: the one whose nearest player is farthest, picked at random among
 * the best few so players don't always land in the same spot.
 */
export function spreadSpawn<T extends SpawnPoint>(
  spawns: readonly T[],
  others: readonly { x: number; z: number }[],
  random = Math.random,
): T {
  if (!others.length) return spawns[Math.floor(random() * spawns.length)];
  const scored = spawns.map((spawn) => ({
    spawn,
    room: Math.min(...others.map((o) => Math.hypot(o.x - spawn.pos[0], o.z - spawn.pos[2]))),
  }));
  scored.sort((a, b) => b.room - a.room);
  const best = scored.filter((s) => s.room >= scored[0].room * 0.75).slice(0, 3);
  return best[Math.floor(random() * best.length)].spawn;
}
