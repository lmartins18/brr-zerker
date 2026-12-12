import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Hello } from './protocol';

const PENGUIN = { character: 'penguin', skin: 'classic', hat: 'none', neck: 'none', jacket: 'none', boots: 'none' } as const;
const BEAR = { character: 'bear', skin: 'classic', hat: 'none', neck: 'none', jacket: 'none', boots: 'none' } as const;

interface FakeAction {
  send: ReturnType<typeof vi.fn>;
  receive?: (data: unknown, meta: { peerId: string }) => void;
}

const fake = vi.hoisted(() => ({
  actions: new Map<string, FakeAction>(),
  peerJoin: undefined as undefined | ((peer: { peerId: string }) => void),
  peerLeave: undefined as undefined | ((peer: { peerId: string }) => void),
}));

vi.mock('trystero', () => ({
  joinRoom: () => ({
    makeAction(name: string) {
      const action: FakeAction = { send: vi.fn(async () => {}) };
      fake.actions.set(name, action);
      return { send: action.send, onMessage: (handler: FakeAction['receive']) => (action.receive = handler) };
    },
    onPeerJoin: (handler: (peer: { peerId: string }) => void) => (fake.peerJoin = handler),
    onPeerLeave: (handler: (peer: { peerId: string }) => void) => (fake.peerLeave = handler),
    leave: async () => {},
    onError: () => {},
    getSelf: async () => ({ peerId: 'self' }),
    getPeers: () => ({}),
  }),
}));

const { Session } = await import('./session');

const events = () => ({
  onPeerJoin: vi.fn(),
  onPeerLeave: vi.fn(),
  onHello: vi.fn(),
  onState: vi.fn(),
  onThrow: vi.fn(),
  onHit: vi.fn(),
  onFreeze: vi.fn(),
  onPickup: vi.fn(),
  onPickupSync: vi.fn(),
  pickupSnapshot: () => ({ left: [] }),
});

describe('Session hello', () => {
  beforeEach(() => fake.actions.clear());

  it('greets each new peer with the current name and look', () => {
    const session = new Session('room', { name: 'Ana', look: PENGUIN }, events());
    const hello = fake.actions.get('hello')!;

    fake.peerJoin!({ peerId: 'p1' });
    expect(hello.send).toHaveBeenLastCalledWith({ name: 'Ana', look: PENGUIN }, { target: 'p1' });

    // Switching character re-announces to everyone, and later joiners get the new one
    const switched: Hello = { name: 'Ana', look: BEAR };
    session.sendHello(switched);
    expect(hello.send).toHaveBeenLastCalledWith(switched);
    fake.peerJoin!({ peerId: 'p2' });
    expect(hello.send).toHaveBeenLastCalledWith(switched, { target: 'p2' });
  });

  it('passes incoming hellos through for validation by the caller', () => {
    const handlers = events();
    new Session('room', { name: 'Ana', look: PENGUIN }, handlers);
    fake.actions.get('hello')!.receive!({ name: 'Bo', look: { character: 'yeti' } }, { peerId: 'p1' });
    expect(handlers.onHello).toHaveBeenCalledWith('p1', { name: 'Bo', look: { character: 'yeti' } });
  });
});

describe('Session pickups', () => {
  beforeEach(() => fake.actions.clear());

  it('sends a joining peer the real pickup snapshot (never undefined)', () => {
    const handlers = { ...events(), pickupSnapshot: () => ({ left: [0, 12.5, 0] }) };
    new Session('room', { name: 'Ana', look: PENGUIN }, handlers);
    fake.peerJoin!({ peerId: 'p1' });
    expect(fake.actions.get('pickupSync')!.send).toHaveBeenLastCalledWith({ left: [0, 12.5, 0] }, { target: 'p1' });
  });
});

describe('Session lifecycle', () => {
  it('drops late messages from a peer that left, and everything after leave()', () => {
    const handlers = events();
    const session = new Session('room', { name: 'Ana', look: PENGUIN }, handlers);
    const state = fake.actions.get('state')!;
    fake.peerJoin!({ peerId: 'p1' });
    fake.peerLeave!({ peerId: 'p1' });
    expect(handlers.onPeerLeave).toHaveBeenCalledWith('p1');
    state.receive!(new Float32Array(4), { peerId: 'p1' });
    expect(handlers.onState).not.toHaveBeenCalled();

    // Rejoining (same tab coming back) is a fresh start
    fake.peerJoin!({ peerId: 'p1' });
    state.receive!(new Float32Array(4), { peerId: 'p1' });
    expect(handlers.onState).toHaveBeenCalledTimes(1);

    session.leave();
    state.receive!(new Float32Array(4), { peerId: 'p1' });
    fake.peerJoin!({ peerId: 'p2' });
    expect(handlers.onState).toHaveBeenCalledTimes(1);
    expect(handlers.onPeerJoin).toHaveBeenCalledTimes(2);
  });
});
