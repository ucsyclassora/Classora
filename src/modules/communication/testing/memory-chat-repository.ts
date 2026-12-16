/** Deterministic in-memory `ChatRepository` for tests. NOT persistence: data dies with the process. */
import type { ConversationRecord, ChatRepository, MessageRecord, ReadStateRecord } from '../ports';
import { compareKeys } from '../rules';

export function createMemoryChatRepository() {
  const conversations = new Map<string, ConversationRecord>();
  const messages = new Map<string, MessageRecord>();
  const revisions: { messageId: string; revisionNo: number; body: string; editedAt: string }[] = [];
  const readStates = new Map<string, ReadStateRecord>();

  const naturalKey = (c: ConversationRecord) =>
    c.type === 'class'
      ? `class:${c.academicYearId}`
      : c.type === 'subject'
        ? `subject:${c.subjectId ?? ''}`
        : `private:${c.academicYearId}:${c.userLow ?? ''}:${c.userHigh ?? ''}`;

  const copy = (m: MessageRecord): MessageRecord => ({
    ...m,
    attachmentFileIds: [...m.attachmentFileIds],
  });
  const inConversation = (id: string) =>
    [...messages.values()].filter((m) => m.conversationId === id);
  const byClientId = (conversation: string, sender: string, clientMessageId: string) =>
    inConversation(conversation).find(
      (m) => m.senderId === sender && m.clientMessageId === clientMessageId,
    );

  // Methods that must be atomic do their check-and-write without awaiting in between.
  const repo: ChatRepository = {
    getConversation: (id) => Promise.resolve(conversations.get(id) ?? null),
    listGroupConversations: (year) =>
      Promise.resolve(
        [...conversations.values()].filter(
          (c) => c.academicYearId === year && c.type !== 'private',
        ),
      ),
    listPrivateConversations: (year, user) =>
      Promise.resolve(
        [...conversations.values()].filter(
          (c) =>
            c.academicYearId === year &&
            c.type === 'private' &&
            (c.userLow === user || c.userHigh === user),
        ),
      ),
    findOrCreateConversation(candidate) {
      const existing = [...conversations.values()].find(
        (c) => naturalKey(c) === naturalKey(candidate),
      );
      if (existing !== undefined) return Promise.resolve({ record: existing, created: false });
      conversations.set(candidate.id, { ...candidate });
      return Promise.resolve({ record: candidate, created: true });
    },
    getMessage(id) {
      const m = messages.get(id);
      return Promise.resolve(m === undefined ? null : copy(m));
    },
    findByClientMessageId(conversation, sender, clientMessageId) {
      const m = byClientId(conversation, sender, clientMessageId);
      return Promise.resolve(m === undefined ? null : copy(m));
    },
    insertMessageIfAbsent(candidate) {
      const existing = byClientId(
        candidate.conversationId,
        candidate.senderId,
        candidate.clientMessageId,
      );
      if (existing !== undefined) {
        return Promise.resolve({ record: copy(existing), created: false });
      }
      messages.set(candidate.id, copy(candidate));
      return Promise.resolve({ record: copy(candidate), created: true });
    },
    listMessages(conversation, { before, notAfter, limit }) {
      const rows = inConversation(conversation)
        .filter((m) => before === undefined || compareKeys(m, before) < 0)
        .filter((m) => notAfter === undefined || Date.parse(m.createdAt) <= Date.parse(notAfter))
        .sort((a, b) => compareKeys(b, a))
        .slice(0, limit);
      return Promise.resolve(rows.map(copy));
    },
    editMessage(id, body, editedAt) {
      const m = messages.get(id);
      if (m === undefined || m.deletedAt !== null) return Promise.resolve(null);
      const revisionNo = revisions.filter((r) => r.messageId === id).length + 1;
      revisions.push({ messageId: id, revisionNo, body: m.body, editedAt });
      m.body = body;
      m.editedAt = editedAt;
      return Promise.resolve(copy(m));
    },
    softDeleteMessage(id, deletedAt, by) {
      const m = messages.get(id);
      if (m === undefined) return Promise.resolve(null);
      if (m.deletedAt === null) {
        m.body = '[deleted]';
        m.deletedAt = deletedAt;
        m.deletedBy = by;
      }
      return Promise.resolve(copy(m));
    },
    findMessagesByAttachment: (file) =>
      Promise.resolve(
        [...messages.values()].filter((m) => m.attachmentFileIds.includes(file)).map(copy),
      ),
    getReadState: (conversation, user) =>
      Promise.resolve(readStates.get(`${conversation}:${user}`) ?? null),
    advanceReadState(next) {
      const key = `${next.conversationId}:${next.userId}`;
      const current = readStates.get(key);
      const forward =
        current === undefined ||
        compareKeys(
          { createdAt: next.lastReadMessageAt, id: next.lastReadMessageId },
          { createdAt: current.lastReadMessageAt, id: current.lastReadMessageId },
        ) > 0;
      if (forward) readStates.set(key, { ...next });
      return Promise.resolve(readStates.get(key) ?? next);
    },
    countUnread(conversation, user) {
      const state = readStates.get(`${conversation}:${user}`);
      const count = inConversation(conversation).filter(
        (m) =>
          m.senderId !== user &&
          m.deletedAt === null &&
          (state === undefined ||
            compareKeys(m, { createdAt: state.lastReadMessageAt, id: state.lastReadMessageId }) >
              0),
      ).length;
      return Promise.resolve(count);
    },
  };

  return Object.assign(repo, { dump: () => ({ conversations, messages, revisions }) });
}
