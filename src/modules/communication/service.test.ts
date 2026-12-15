import { describe, expect, it } from 'vitest';
import type { AuthContext, ConversationId, Result } from '@/shared/contracts';
import { createMessageAttachmentResolver } from './integration';
import { createChatWorld, uuid, YEAR } from './testing/world';

const code = (r: Result<unknown>): string => (r.ok ? 'OK' : r.error.code);
const value = <T>(r: Result<T>): T => {
  if (!r.ok) throw new Error(`expected success, got ${r.error.code}`);
  return r.value;
};
let n = 0;
const msg = (body: string, clientMessageId = uuid((n += 1) + 500_000)) => ({
  clientMessageId,
  body,
  attachmentFileIds: [],
});

async function pair() {
  const w = createChatWorld();
  const a = w.member();
  const b = w.member();
  const opened = value(await w.chat.openPrivateConversation(a, { otherUserId: b.userId }));
  return { w, a, b, id: opened.conversation.id };
}
const send = async (
  w: ReturnType<typeof createChatWorld>,
  who: AuthContext,
  id: ConversationId,
  body = 'hello',
) => value(await w.chat.sendMessage(who, id, msg(body))).message;

describe('private conversation isolation', () => {
  it('gives Owner, Senior Admin, Admin and other members no access at all', async () => {
    const { w, a, id } = await pair();
    const message = await send(w, a, id);
    const outsiders = [
      w.member({ role: 'owner' }),
      w.member({ role: 'senior_admin' }),
      w.member({ role: 'admin', permissions: ['chat.moderate'] }),
      w.member(),
    ];
    for (const who of outsiders) {
      expect(code(await w.chat.listMessages(who, id, { limit: 30 }))).toBe('NOT_FOUND');
      expect(code(await w.chat.sendMessage(who, id, msg('x')))).toBe('NOT_FOUND');
      expect(code(await w.chat.editMessage(who, message.id, 'x'))).toBe('NOT_FOUND');
      expect(code(await w.chat.deleteMessage(who, message.id))).toBe('NOT_FOUND');
      expect(code(await w.chat.markRead(who, id, message.id))).toBe('NOT_FOUND');
      expect(value(await w.chat.listConversations(who)).some((c) => c.id === id)).toBe(false);
    }
  });

  it('never lets a moderator delete a private message', async () => {
    const { w, a, id } = await pair();
    const message = await send(w, a, id);
    const owner = w.member({ role: 'owner' });
    expect(code(await w.chat.moderateDeleteMessage(owner, message.id))).toBe('NOT_FOUND');
    expect(w.audit.events).toHaveLength(0);
  });

  it('denies every non-approved status', async () => {
    const { w, a, id } = await pair();
    for (const accountStatus of ['pending', 'rejected', 'suspended', 'disabled'] as const) {
      const blocked = { ...a, accountStatus };
      const expected = `ACCOUNT_${accountStatus.toUpperCase()}`;
      expect(code(await w.chat.listConversations(blocked))).toBe(expected);
      expect(code(await w.chat.listMessages(blocked, id, { limit: 30 }))).toBe(expected);
      expect(code(await w.chat.sendMessage(blocked, id, msg('x')))).toBe(expected);
    }
  });
});

describe('find-or-create private conversation', () => {
  it('yields one conversation under 20 concurrent calls from both sides', async () => {
    const w = createChatWorld();
    const a = w.member();
    const b = w.member();
    const calls = Array.from({ length: 20 }, (_, i) =>
      i % 2 === 0
        ? w.chat.openPrivateConversation(a, { otherUserId: b.userId })
        : w.chat.openPrivateConversation(b, { otherUserId: a.userId }),
    );
    const results = (await Promise.all(calls)).map((r) => value(r));
    expect(new Set(results.map((r) => r.conversation.id)).size).toBe(1);
    expect(results.filter((r) => r.created)).toHaveLength(1);
  });

  it('rejects self, and hides ineligible targets behind NOT_FOUND', async () => {
    const w = createChatWorld();
    const a = w.member();
    const outsider = w.member({}, { inYear: false });
    const pending = w.member({ accountStatus: 'pending' });
    expect(code(await w.chat.openPrivateConversation(a, { otherUserId: a.userId }))).toBe(
      'VALIDATION_FAILED',
    );
    for (const other of [outsider, pending]) {
      expect(code(await w.chat.openPrivateConversation(a, { otherUserId: other.userId }))).toBe(
        'NOT_FOUND',
      );
    }
  });

  it('becomes read-only for the remaining user when the other is suspended', async () => {
    const { w, a, b, id } = await pair();
    await send(w, a, id);
    w.suspend(b.userId);
    expect(code(await w.chat.listMessages(a, id, { limit: 30 }))).toBe('OK');
    expect(code(await w.chat.sendMessage(a, id, msg('still there?')))).toBe('FORBIDDEN');
  });
});

describe('class and subject membership', () => {
  it('requires year membership, and enrollment for subject chat', async () => {
    const w = createChatWorld();
    const a = w.member();
    const { classId, subjectId } = await w.groupIds(a);
    const notEnrolled = w.member({}, { enrolled: false });
    const outsider = w.member({ role: 'owner' }, { inYear: false });
    expect(code(await w.chat.listMessages(notEnrolled, classId, { limit: 30 }))).toBe('OK');
    expect(code(await w.chat.listMessages(notEnrolled, subjectId, { limit: 30 }))).toBe(
      'NOT_FOUND',
    );
    expect(code(await w.chat.listMessages(outsider, classId, { limit: 30 }))).toBe('NOT_FOUND');
  });

  it('removes access once membership ends in the active year', async () => {
    const w = createChatWorld();
    const a = w.member();
    const { classId } = await w.groupIds(a);
    w.endMembership(a.userId);
    expect(code(await w.chat.listMessages(a, classId, { limit: 30 }))).toBe('NOT_FOUND');
  });

  it('provisions group conversations only once', async () => {
    const w = createChatWorld();
    await w.chat.provisionYearConversations(YEAR);
    await w.chat.provisionYearConversations(YEAR);
    expect((await w.repo.listGroupConversations(YEAR)).length).toBe(2);
  });
});

describe('archived year', () => {
  it('is read-only for every write', async () => {
    const { w, a, b, id } = await pair();
    const { classId } = await w.groupIds(a);
    const own = await send(w, a, classId);
    const privateMessage = await send(w, a, id);
    w.archiveYear();
    const moderator = w.member({ role: 'owner' });
    expect(code(await w.chat.listMessages(b, id, { limit: 30 }))).toBe('OK');
    expect(code(await w.chat.sendMessage(a, id, msg('x')))).toBe('ARCHIVE_READ_ONLY');
    expect(code(await w.chat.editMessage(a, own.id, 'x'))).toBe('ARCHIVE_READ_ONLY');
    expect(code(await w.chat.deleteMessage(a, privateMessage.id))).toBe('ARCHIVE_READ_ONLY');
    expect(code(await w.chat.markRead(b, id, privateMessage.id))).toBe('ARCHIVE_READ_ONLY');
    expect(code(await w.chat.moderateDeleteMessage(moderator, own.id))).toBe('ARCHIVE_READ_ONLY');
  });

  it('hides class messages created after a member left (D-028)', async () => {
    const w = createChatWorld();
    const a = w.member();
    const leaver = w.member();
    const { classId } = await w.groupIds(a);
    await send(w, a, classId, 'before');
    w.advance(60_000);
    w.endMembership(leaver.userId);
    w.advance(60_000);
    const later = await send(w, a, classId, 'after');
    w.archiveYear();
    const page = value(await w.chat.listMessages(leaver, classId, { limit: 30 }));
    expect(page.items.map((m) => m.body)).toEqual(['before']);
    expect(code(await w.chat.deleteMessage(leaver, later.id))).toBe('NOT_FOUND');
  });
});

describe('pagination', () => {
  for (const total of [0, 1, 30, 31, 95]) {
    it(`pages ${total} messages without gaps or repeats`, async () => {
      const w = createChatWorld();
      const a = w.member();
      const { classId } = await w.groupIds(a);
      for (let i = 0; i < total; i += 1) {
        await send(w, a, classId, `m${i}`);
        // Groups of three share a timestamp to exercise the id tie-break; 3 s keeps under the rate limit.
        if (i % 3 === 2) w.advance(7_000);
      }
      const seen: string[] = [];
      let before: string | undefined;
      for (;;) {
        const page = value(await w.chat.listMessages(a, classId, { limit: 30, before }));
        expect(page.items.length <= 30).toBe(true);
        seen.unshift(...page.items.map((m) => m.body ?? ''));
        if (page.nextBefore === null) break;
        before = page.nextBefore;
      }
      expect(seen).toEqual(Array.from({ length: total }, (_, i) => `m${i}`));
    });
  }

  it('rejects a malformed cursor', async () => {
    const { w, a, id } = await pair();
    expect(code(await w.chat.listMessages(a, id, { limit: 30, before: 'nonsense' }))).toBe(
      'VALIDATION_FAILED',
    );
  });
});

describe('send idempotency and limits', () => {
  it('stores one message for parallel retries and publishes one event', async () => {
    const { w, a, id } = await pair();
    const request = msg('once');
    const results = await Promise.all(
      Array.from({ length: 5 }, () => w.chat.sendMessage(a, id, request)),
    );
    expect(new Set(results.map((r) => value(r).message.id)).size).toBe(1);
    expect(w.events.published.filter((e) => e.type === 'message.created')).toHaveLength(1);
  });

  it('rejects the same key with a different body, but accepts a retry after an edit', async () => {
    const { w, a, id } = await pair();
    const request = msg('original');
    const first = value(await w.chat.sendMessage(a, id, request)).message;
    expect(code(await w.chat.sendMessage(a, id, { ...request, body: 'changed' }))).toBe(
      'IDEMPOTENCY_KEY_REUSED',
    );
    value(await w.chat.editMessage(a, first.id, 'edited'));
    expect(value(await w.chat.sendMessage(a, id, request)).created).toBe(false);
  });

  it('rejects blank bodies and rate-limits after 30 per minute', async () => {
    const { w, a, id } = await pair();
    expect(code(await w.chat.sendMessage(a, id, msg('   ')))).toBe('VALIDATION_FAILED');
    for (let i = 0; i < 30; i += 1) await send(w, a, id);
    expect(code(await w.chat.sendMessage(a, id, msg('31st')))).toBe('RATE_LIMITED');
  });
});

describe('edit, delete and moderation (D-017)', () => {
  it('allows the sender to edit for 15 minutes and keeps the old body server-side', async () => {
    const { w, a, b, id } = await pair();
    const message = await send(w, a, id, 'v1');
    w.advance(15 * 60_000);
    expect(value(await w.chat.editMessage(a, message.id, 'v2')).body).toBe('v2');
    expect(w.repo.dump().revisions.map((r) => r.body)).toEqual(['v1']);
    expect(code(await w.chat.editMessage(b, message.id, 'no'))).toBe('FORBIDDEN');
    w.advance(1);
    expect(code(await w.chat.editMessage(a, message.id, 'v3'))).toBe('PRECONDITION_FAILED');
  });

  it('returns a tombstone with no body or attachments', async () => {
    const { w, a, id } = await pair();
    const file = w.addFile(a.userId);
    const sent = value(
      await w.chat.sendMessage(a, id, { ...msg('see file'), attachmentFileIds: [file] }),
    ).message;
    expect(sent.attachments.map((x) => x.displayName)).toEqual(['worksheet.pdf']);
    const deleted = value(await w.chat.deleteMessage(a, sent.id));
    expect(deleted).toMatchObject({ body: null, deleted: true, attachments: [] });
    expect(value(await w.chat.deleteMessage(a, sent.id)).deleted).toBe(true);
  });

  it('audits one moderation without any message content', async () => {
    const w = createChatWorld();
    const a = w.member();
    const { classId } = await w.groupIds(a);
    const message = await send(w, a, classId, 'SECRET-MARKER');
    const moderator = w.member({ role: 'admin', permissions: ['chat.moderate'] });
    expect(code(await w.chat.moderateDeleteMessage(a, message.id))).toBe('FORBIDDEN');
    value(await w.chat.moderateDeleteMessage(moderator, message.id));
    value(await w.chat.moderateDeleteMessage(moderator, message.id));
    expect(w.audit.events).toHaveLength(1);
    expect(w.audit.events[0]?.event.action).toBe('message.moderated_deleted');
    expect(JSON.stringify(w.audit.events)).not.toContain('SECRET-MARKER');
  });
});

describe('attachments', () => {
  it("rejects another user's file and duplicate ids", async () => {
    const { w, a, b, id } = await pair();
    const theirs = w.addFile(b.userId);
    const mine = w.addFile(a.userId);
    expect(
      code(await w.chat.sendMessage(a, id, { ...msg('x'), attachmentFileIds: [theirs] })),
    ).toBe('NOT_FOUND');
    expect(
      code(await w.chat.sendMessage(a, id, { ...msg('x'), attachmentFileIds: [mine, mine] })),
    ).toBe('VALIDATION_FAILED');
  });

  it('grants file access only through a live message in a readable conversation', async () => {
    const { w, a, b, id } = await pair();
    const owner = w.member({ role: 'owner' });
    const file = w.addFile(a.userId);
    const sent = value(
      await w.chat.sendMessage(a, id, { ...msg('x'), attachmentFileIds: [file] }),
    ).message;
    const resolver = createMessageAttachmentResolver(w);
    expect(await resolver.canReadViaReference(b.userId, file)).toBe(true);
    expect(await resolver.canReadViaReference(owner.userId, file)).toBe(false);
    value(await w.chat.deleteMessage(a, sent.id));
    expect(await resolver.canReadViaReference(b.userId, file)).toBe(false);
  });
});

describe('read state', () => {
  it('counts only others and never moves the cursor backwards', async () => {
    const { w, a, b, id } = await pair();
    const first = await send(w, a, id, '1');
    w.advance(1000);
    const second = await send(w, a, id, '2');
    expect(value(await w.chat.listConversations(b)).find((c) => c.id === id)?.unreadCount).toBe(2);
    expect(value(await w.chat.listConversations(a)).find((c) => c.id === id)?.unreadCount).toBe(0);
    expect(value(await w.chat.markRead(b, id, second.id)).unreadCount).toBe(0);
    expect(value(await w.chat.markRead(b, id, first.id)).unreadCount).toBe(0);
  });
});
