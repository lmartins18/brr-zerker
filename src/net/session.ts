import { joinRoom } from 'trystero';
import type { FreezeEvent, HitEvent, Hello, PickupEvent, PickupSyncEvent, ThrowEvent } from './protocol';

const LIVE_APP_ID = 'brr-zerker.lmartins18.com';

/**
 * Network namespace for rooms and the lobby. Dev builds accept `?app=<name>` so automated tests run in their own
 * namespace and never show up in (or join) real players' matches. Production always uses the live one.
 */
export const APP_ID = (() => {
  if (!import.meta.env.DEV || typeof location === 'undefined') return LIVE_APP_ID;
  const test = new URLSearchParams(location.search).get('app')?.replace(/[^a-z0-9-]/gi, '');
  return test ? `${LIVE_APP_ID}.${test}` : LIVE_APP_ID;
})();
/** Pre-negotiated data channel id for movement updates. Trystero's own channel is not negotiated, so ids can't clash. */
const FAST_CHANNEL_ID = 101;

export interface SessionEvents {
  onPeerJoin(peerId: string): void;
  onPeerLeave(peerId: string): void;
  onHello(peerId: string, hello: Hello): void;
  onState(peerId: string, data: unknown): void;
  onThrow(peerId: string, event: ThrowEvent): void;
  onHit(peerId: string, event: HitEvent): void;
  onFreeze(peerId: string, event: FreezeEvent): void;
  onPickup(peerId: string, event: PickupEvent): void;
  onPickupSync(peerId: string, event: PickupSyncEvent): void;
  /** What to tell a peer who just joined about the pickups. */
  pickupSnapshot(): PickupSyncEvent;
  /** [match] The match state (round, phase, clock, scores); untrusted, check it with parseMatch. */
  onMatch?(peerId: string, data: unknown): void;
}

type Room = ReturnType<typeof joinRoom>;

/** A room with no peers, for pages that can't do multiplayer (not a secure context). */
function offlineRoom(): Room {
  const action = { send: async () => {}, onMessage: () => () => {} };
  const room = {
    makeAction: () => action,
    onPeerJoin: () => () => {},
    onPeerLeave: () => () => {},
    onError: () => () => {},
    getPeers: () => ({}),
    getSelf: async () => ({ peerId: 'offline' }),
    leave: async () => {},
  };
  return room as unknown as Room;
}

/** Optional TURN relay for players who can't connect directly, from VITE_TURN_* in .env.local. */
export function turnConfig() {
  const urls = import.meta.env.VITE_TURN_URLS?.split(',')
    .map((url: string) => url.trim())
    .filter(Boolean);
  if (!urls?.length) return {};
  return {
    turnConfig: [{ urls, username: import.meta.env.VITE_TURN_USERNAME, credential: import.meta.env.VITE_TURN_CREDENTIAL }],
  };
}

/**
 * Peer-to-peer room. Every player connects directly to every other player. Movement goes over an unordered,
 * no-retransmit channel (a lost update is skipped, never waited for); events go over Trystero's reliable channel.
 */
export class Session {
  readonly roomId: string;
  selfId = '';

  private readonly room: Room;
  private readonly fast = new Map<string, RTCDataChannel>();
  private readonly hello;
  private readonly state;
  private readonly throwAction;
  private readonly hit;
  private readonly freeze;
  private readonly pickup;
  private readonly pickupSync;
  private readonly match; // [match]
  private profile: Hello;
  private closed = false;
  /** Peers that left; a movement packet still in flight from them must not bring them back as a ghost. */
  private readonly departed = new Set<string>();

  constructor(roomId: string, hello: Hello, handlers: SessionEvents) {
    this.roomId = roomId;
    this.profile = hello;
    // After leave(), late messages from the old room (or from a peer that already left) are dropped
    const events = new Proxy(handlers, {
      get: (target, key: keyof SessionEvents) =>
        (peerId: string, ...args: unknown[]) => {
          if (this.closed || this.departed.has(peerId)) return;
          // Returns the handler's value: pickupSnapshot() answers with the snapshot to send (was always undefined)
          return (target[key] as ((...a: unknown[]) => unknown) | undefined)?.(peerId, ...args);
        },
    });
    // Trystero needs WebCrypto, which browsers only expose on https (or localhost); stay solo otherwise
    this.room = (globalThis.isSecureContext ?? true) ? joinRoom({ appId: APP_ID, ...turnConfig() }, roomId) : offlineRoom();
    this.hello = this.room.makeAction<Hello>('hello');
    this.state = this.room.makeAction<Float32Array>('state');
    this.throwAction = this.room.makeAction<ThrowEvent>('throw');
    this.hit = this.room.makeAction<HitEvent>('hit');
    this.freeze = this.room.makeAction<FreezeEvent>('freeze');
    this.pickup = this.room.makeAction<PickupEvent>('pickup');
    this.pickupSync = this.room.makeAction<PickupSyncEvent>('pickupSync');
    this.match = this.room.makeAction<object>('match'); // [match]

    this.hello.onMessage((data, { peerId }) => events.onHello(peerId, data));
    this.state.onMessage((data, { peerId }) => events.onState(peerId, data));
    this.throwAction.onMessage((data, { peerId }) => events.onThrow(peerId, data));
    this.hit.onMessage((data, { peerId }) => events.onHit(peerId, data));
    this.freeze.onMessage((data, { peerId }) => events.onFreeze(peerId, data));
    this.pickup.onMessage((data, { peerId }) => events.onPickup(peerId, data));
    this.pickupSync.onMessage((data, { peerId }) => events.onPickupSync(peerId, data));
    this.match.onMessage((data, { peerId }) => events.onMatch?.(peerId, data)); // [match]

    this.room.onPeerJoin(({ peerId }) => {
      this.departed.delete(peerId);
      this.openFastChannel(peerId, events);
      events.onPeerJoin(peerId);
      void this.hello.send(this.profile, { target: peerId });
      // The snapshot provider is called on `handlers` directly: the filtering proxy above drops return values
      void this.pickupSync.send(handlers.pickupSnapshot(), { target: peerId });
    });
    this.room.onPeerLeave(({ peerId }) => {
      this.fast.get(peerId)?.close();
      this.fast.delete(peerId);
      events.onPeerLeave(peerId);
      this.departed.add(peerId);
    });
    this.room.onError((error) => console.warn(`[net] ${error.code}: ${error.message}`));
    void this.room.getSelf().then((self) => (this.selfId = self.peerId));
  }

  get peerCount() {
    return this.peerIds.length;
  }

  get peerIds() {
    return this.closed ? [] : Object.keys(this.room.getPeers());
  }

  /** Leaves the room: closes every connection and stops delivering events. */
  leave() {
    if (this.closed) return;
    this.closed = true;
    for (const channel of this.fast.values()) channel.close();
    this.fast.clear();
    void this.room.leave().catch(() => {});
  }

  sendState(packet: Float32Array<ArrayBuffer>) {
    if (this.closed) return;
    for (const peerId of Object.keys(this.room.getPeers())) {
      const channel = this.fast.get(peerId);
      if (channel?.readyState === 'open') channel.send(packet);
      else void this.state.send(packet, { target: peerId });
    }
  }

  /** Updates our name/character and re-announces it to everyone (e.g. after picking a new character). */
  sendHello(hello: Hello) {
    this.profile = hello;
    void this.hello.send(hello);
  }

  sendThrow(event: ThrowEvent) {
    void this.throwAction.send(event);
  }

  sendHit(event: HitEvent) {
    void this.hit.send(event);
  }

  sendFreeze(event: FreezeEvent) {
    void this.freeze.send(event);
  }

  sendPickup(event: PickupEvent) {
    void this.pickup.send(event);
  }

  /** [match] The match state, to everyone or to one player (a late joiner, or the host). */
  sendMatch(state: object, target?: string) {
    if (this.closed) return;
    void this.match.send(state, target ? { target } : undefined).catch(() => {});
  }

  private openFastChannel(peerId: string, events: SessionEvents) {
    const connection = this.room.getPeers()[peerId]?.connection;
    if (!connection) return;
    // Both sides create the same pre-negotiated channel, so no extra signalling round trip is needed
    const channel = connection.createDataChannel('state', {
      negotiated: true,
      id: FAST_CHANNEL_ID,
      ordered: false,
      maxRetransmits: 0,
    });
    channel.binaryType = 'arraybuffer';
    channel.onmessage = (e) => events.onState(peerId, e.data);
    this.fast.set(peerId, channel);
  }
}
