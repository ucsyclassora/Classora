import { describe, expect, it } from 'vitest';
import { RealtimeMessageSignal, ConversationId, type Message } from '@/shared/contracts';
import { decodeCursor, encodeCursor } from './cursor';
import {
  conversationTopic,
  createConversationSubscriber,
  type RealtimeChannelLike,
  type RealtimeClientLike,
} from './realtime';
import { mergeLatest, mergeOlder } from './rules';
import { uuid } from './testing/world';

const m = (n: number): Message =>
  ({
    id: uuid(n),
    createdAt: new Date(Date.UTC(2026, 11, 1, 0, 0, n)).toISOString(),
    body: `m${n}`,
  }) as Message;
const ids = (items: Message[]) => items.map((x) => x.body);

describe('window merging', () => {
  it('appends overlapping results and lets the newer copy win', () => {
    const out = mergeLatest(
      { items: [m(1), m(2)], nextBefore: 'c' },
      { items: [{ ...m(2), body: 'edited' }, m(3)], nextBefore: 'd' },
    );
    expect(ids(out.items)).toEqual(['m1', 'edited', 'm3']);
    expect(out.nextBefore).toBe('c');
  });
  it('replaces the window instead of showing a hole after a long disconnect', () => {
    const out = mergeLatest(
      { items: [m(1)], nextBefore: null },
      { items: [m(80), m(81)], nextBefore: 'x' },
    );
    expect(ids(out.items)).toEqual(['m80', 'm81']);
    expect(out.nextBefore).toBe('x');
  });
  it('prepends older pages', () => {
    const out = mergeOlder(
      { items: [m(3)], nextBefore: 'a' },
      { items: [m(1), m(2)], nextBefore: null },
    );
    expect(ids(out.items)).toEqual(['m1', 'm2', 'm3']);
    expect(out.nextBefore).toBeNull();
  });
});

describe('cursor', () => {
  it('round-trips and rejects tampering', () => {
    const key = { createdAt: '2026-12-01T00:00:00.000Z', id: uuid(1) };
    expect(decodeCursor(encodeCursor(key))).toEqual(key);
    expect(decodeCursor(btoa('{"t":"x","i":"y"}'))).toBeNull();
    expect(decodeCursor('%%%')).toBeNull();
  });
});

function fakeRealtime() {
  const joined: { name: string; isPrivate: boolean }[] = [];
  const removed: string[] = [];
  let emit: (payload: unknown) => void = () => undefined;
  const client: RealtimeClientLike = {
    realtime: { setAuth: () => Promise.resolve() },
    channel(name, options) {
      joined.push({ name, isPrivate: options.config.private });
      const channel: RealtimeChannelLike & { name: string } = {
        name,
        on(_type, _filter, callback) {
          emit = (payload) => callback({ payload });
          return channel;
        },
        subscribe(callback) {
          callback?.('SUBSCRIBED');
          return channel;
        },
      };
      return channel;
    },
    removeChannel: (c) => removed.push((c as RealtimeChannelLike & { name: string }).name),
  };
  return { client, joined, removed, emit: (p: unknown) => emit(p) };
}
const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('realtime subscription', () => {
  const id = ConversationId.parse(uuid(1));
  const signal = RealtimeMessageSignal.parse({
    type: 'message.created',
    conversationId: id,
    messageId: uuid(2),
    createdAt: '2026-12-01T00:00:00.000Z',
  });

  it('joins one private topic, accepts only matching signals and cleans up', async () => {
    const rt = fakeRealtime();
    let signals = 0;
    const stop = createConversationSubscriber(rt.client)(id, {
      onSignal: () => (signals += 1),
      onStatus: () => undefined,
    });
    await tick();
    expect(rt.joined).toEqual([{ name: conversationTopic(id), isPrivate: true }]);
    rt.emit(signal);
    rt.emit({ ...signal, conversationId: uuid(3) });
    rt.emit({ body: 'not a signal' });
    expect(signals).toBe(1);
    stop();
    rt.emit(signal);
    expect(signals).toBe(1);
    expect(rt.removed).toEqual([conversationTopic(id)]);
  });

  it('never joins if closed while authenticating', async () => {
    const rt = fakeRealtime();
    createConversationSubscriber(rt.client)(id, {
      onSignal: () => undefined,
      onStatus: () => undefined,
    })();
    await tick();
    expect(rt.joined).toEqual([]);
  });
});
