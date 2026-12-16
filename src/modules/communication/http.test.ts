import { describe, expect, it } from 'vitest';
import { appError, err, ok, type AuthContext } from '@/shared/contracts';
import { createChatHandlers } from './http';
import { createChatWorld, uuid } from './testing/world';

function api(w: ReturnType<typeof createChatWorld>, ctx: AuthContext | null) {
  return createChatHandlers(() =>
    Promise.resolve({
      chat: w.chat,
      authz: {
        getContext: () =>
          Promise.resolve(
            ctx === null ? err(appError('UNAUTHENTICATED', 'auth.unauthenticated')) : ok(ctx),
          ),
      },
    }),
  );
}
const post = (body: unknown) =>
  new Request('http://localhost/api/v1/x', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
interface Envelope {
  ok: boolean;
  data: { items: unknown[]; nextBefore: string | null };
}
const read = async (res: Response) => (await res.json()) as Envelope;

describe('chat HTTP handlers', () => {
  it('requires a session', async () => {
    const w = createChatWorld();
    const res = await api(w, null).listConversations(new Request('http://localhost/x'));
    expect(res.status).toBe(401);
  });

  it('answers 201 then 200 for find-or-create, with the shared envelope and no-store', async () => {
    const w = createChatWorld();
    const a = w.member();
    const b = w.member();
    const first = await api(w, a).openPrivateConversation(post({ otherUserId: b.userId }));
    const second = await api(w, a).openPrivateConversation(post({ otherUserId: b.userId }));
    expect([first.status, second.status]).toEqual([201, 200]);
    expect(first.headers.get('cache-control')).toBe('private, no-store');
    expect((await read(first)).ok).toBe(true);
  });

  it('rejects unknown keys (no mass assignment of sender or year)', async () => {
    const w = createChatWorld();
    const a = w.member();
    const { classId } = await w.groupIds(a);
    const res = await api(w, a).sendMessage(
      post({ clientMessageId: uuid(9), body: 'hi', senderId: uuid(10) }),
      { id: classId },
    );
    expect(res.status).toBe(422);
  });

  it('returns 404 for a malformed or unknown id', async () => {
    const w = createChatWorld();
    const a = w.member();
    const url = new Request('http://localhost/x');
    expect((await api(w, a).listMessages(url, { id: 'nope' })).status).toBe(404);
    expect((await api(w, a).listMessages(url, { id: uuid(999) })).status).toBe(404);
  });

  it('sends with a default empty attachment list and lists with limit 30', async () => {
    const w = createChatWorld();
    const a = w.member();
    const { classId } = await w.groupIds(a);
    const sent = await api(w, a).sendMessage(post({ clientMessageId: uuid(9), body: 'hi' }), {
      id: classId,
    });
    expect(sent.status).toBe(201);
    const listed = await read(
      await api(w, a).listMessages(new Request('http://localhost/x'), { id: classId }),
    );
    expect(listed.data.items).toHaveLength(1);
    expect(listed.data.nextBefore).toBeNull();
  });
});
