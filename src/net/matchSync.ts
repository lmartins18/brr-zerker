// [match] Keeps every player's copy of the match state (sim/match.ts) in agreement, peer to peer.
//
// The match host (the lowest peer id among the players around, as for the lobby) is the only one who changes the
// phase. It broadcasts the state on every change and every couple of seconds; everyone else runs the clock
// locally and corrects it to the host's. A higher `seq` always wins, so late joiners and a lost broadcast catch up
// on the next message. When the host leaves, the next lowest id carries on from its own copy. Any player who sees
// someone reach the target sends its scores to the host (the scores merge by highest count), but the host ends
// the round.
import {
  MATCH,
  addFreeze,
  forget,
  hostStep,
  matchHost,
  newMatch,
  parseMatch,
  receive,
  targetReached,
  tickClock,
  type MatchSettings,
  type MatchState,
  type Player,
} from '../sim/match';

/** How often the host repeats the state, and how often a player repeats a "someone reached the target" hint. */
export const MATCH_BROADCAST_MS = 2000;

export interface MatchContext {
  selfId: string;
  /** Players around right now (us first), for the host's rules and the winner. */
  players: Player[];
}

export class MatchSync {
  state: MatchState;
  /** Called after any phase change (ours or adopted), with the state before it. */
  onChange?: (previous: MatchState, next: MatchState) => void;
  /** Called after scores change (freezes, merges). */
  onScores?: () => void;

  private readonly settle = { ms: 0 };
  private broadcastAt = -Infinity;
  private suggestAt = -Infinity;
  private lastTick = performance.now();

  constructor(
    private readonly settings: MatchSettings,
    private readonly send: (state: MatchState, target?: string) => void,
    private readonly context: () => MatchContext,
  ) {
    this.state = newMatch(settings);
  }

  /** The current host's id ('' before we know our own id). */
  host(ctx = this.context()) {
    if (!ctx.selfId) return '';
    return matchHost(ctx.selfId, ctx.players.map((p) => p.id).filter((id) => id !== ctx.selfId));
  }

  get isHost() {
    const ctx = this.context();
    return !!ctx.selfId && this.host(ctx) === ctx.selfId;
  }

  /** A new match (we switched rooms). */
  reset() {
    const previous = this.state;
    this.state = newMatch(this.settings);
    this.settle.ms = 0;
    this.broadcastAt = -Infinity;
    if (previous.seq !== 0 || previous.phase !== 'warmup') this.onChange?.(previous, this.state);
  }

  /** Every ~100 ms: runs the clock and, on the host, the phase rules. */
  update(now = performance.now()) {
    const dt = Math.min(5000, Math.max(0, now - this.lastTick));
    this.lastTick = now;
    const previous = structuredClone(this.state);
    tickClock(this.state, dt);
    const ctx = this.context();
    const host = this.host(ctx);
    if (host && host === ctx.selfId) {
      const changed = hostStep(this.state, ctx.players, this.settle, dt);
      if (changed || now - this.broadcastAt >= MATCH_BROADCAST_MS) {
        this.broadcastAt = now;
        this.send(this.state);
      }
    } else {
      this.settle.ms = 0;
      // Someone reached the target here: make sure the host has our scores (it decides)
      if (host && targetReached(this.state, ctx.players) && now - this.suggestAt >= MATCH_BROADCAST_MS) {
        this.suggestAt = now;
        this.send(this.state, host);
      }
    }
    if (this.state.seq !== previous.seq) this.onChange?.(previous, this.state);
  }

  /** A freeze event (by / victim are peer ids). */
  freeze(by: string, victim: string) {
    addFreeze(this.state, by, victim);
    this.onScores?.();
  }

  /** A match message from another player. */
  receive(peerId: string, data: unknown) {
    const msg = parseMatch(data);
    if (!msg) return;
    const previous = structuredClone(this.state);
    const ctx = this.context();
    const result = receive(this.state, msg, peerId === this.host(ctx));
    // They're behind (they just joined, or missed a change): if we run the match, catch them up now
    if (result === 'stale' && this.host(ctx) === ctx.selfId) this.send(this.state, peerId);
    if (this.state.seq !== previous.seq) this.onChange?.(previous, this.state);
    this.onScores?.();
  }

  /** A player connected: send them where the match is (everyone does, so it doesn't hinge on who is host). */
  peerJoined(peerId: string) {
    this.send(this.state, peerId);
  }

  peerLeft(peerId: string) {
    forget(this.state, peerId);
  }

  /** Clock left in the round to show, and whether the countdown or winner screen should hold the controls. */
  get holdsInput() {
    return this.state.phase === 'ended' || (this.state.phase === 'live' && this.state.remainingMs > this.state.lengthMs);
  }
}

export { MATCH };
