import {
  appError,
  err,
  ok,
  type AppError,
  type AuditService,
  type AuthContext,
  type AuthorizationService,
  type ClassroomPort,
  type Conversation,
  type ConversationId,
  type EventBus,
  type FilesPort,
  type FindOrCreatePrivateConversation,
  type Message,
  type MessageId,
  type MessagePage,
  type ProfileSummary,
  type Result,
  type SendMessageRequest,
  type UserId,
} from '@/shared/contracts';
import { notFound } from '@/platform/authz';
import { hashRequest } from '@/platform/idempotency';
import { RATE_LIMIT_RULES, type RateLimiter } from '@/platform/rate-limit';
import { otherParticipantOf, resolveAccess, type ConversationAccess } from './access';
import { decodeCursor, encodeCursor } from './cursor';
import type {
  ChatRepository,
  ConversationDirectory,
  ConversationRecord,
  MessageRecord,
} from './ports';
import { isWithinEditWindow } from './rules';

export interface ChatServiceDeps {
  repo: ChatRepository;
  classroom: ClassroomPort;
  directory: ConversationDirectory;
  authz: Pick<AuthorizationService, 'requireApproved' | 'requirePermission' | 'assertYearWritable'>;
  files: FilesPort;
  audit: AuditService;
  events: EventBus;
  rateLimiter: RateLimiter;
  now: () => Date;
  newId: () => string;
}

const TYPE_ORDER = { class: 0, subject: 1, private: 2 } as const;

const invalid = (path: string, issue: string): AppError =>
  appError('VALIDATION_FAILED', 'validation.failed', { details: [{ path, issue }] });

export function createChatService(deps: ChatServiceDeps) {
  const { repo, classroom, directory, authz, files, audit, events, rateLimiter, now, newId } = deps;

  const access = async (
    ctx: AuthContext,
    conversationId: ConversationId,
  ): Promise<Result<ConversationAccess, AppError>> => {
    const approved = authz.requireApproved(ctx);
    if (!approved.ok) return approved;
    const found = await resolveAccess(deps, ctx.userId, conversationId);
    return found === null ? err(notFound()) : ok(found);
  };

  const profiles = async (ids: readonly UserId[]): Promise<Map<UserId, ProfileSummary>> => {
    const found = await directory.getProfileSummaries([...new Set(ids)]);
    return new Map(found.map((p) => [p.id, p]));
  };
  const profileOr = (map: Map<UserId, ProfileSummary>, id: UserId): ProfileSummary =>
    map.get(id) ?? { id, displayName: 'Former member', avatarUrl: null };

  /** Public shape. A deleted message carries no body and no attachments. */
  const present = async (
    ctx: AuthContext,
    records: readonly MessageRecord[],
  ): Promise<Message[]> => {
    const senders = await profiles(records.map((r) => r.senderId));
    return Promise.all(
      records.map(async (r) => {
        const deleted = r.deletedAt !== null;
        const attachments: Message['attachments'] = [];
        for (const fileId of deleted ? [] : r.attachmentFileIds) {
          const file = await files.describe(ctx, fileId);
          if (file.ok) {
            const { displayName, mimeType, sizeBytes } = file.value;
            attachments.push({ fileId, displayName, mimeType, sizeBytes });
          }
        }
        return {
          id: r.id,
          conversationId: r.conversationId,
          sender: profileOr(senders, r.senderId),
          body: deleted ? null : r.body,
          attachments,
          createdAt: r.createdAt,
          editedAt: deleted ? null : r.editedAt,
          deleted,
        };
      }),
    );
  };
  const presentOne = async (ctx: AuthContext, record: MessageRecord): Promise<Message> => {
    const [message] = await present(ctx, [record]);
    if (message === undefined) throw new Error('message presentation failed');
    return message;
  };

  const toConversation = async (
    ctx: AuthContext,
    record: ConversationRecord,
  ): Promise<Conversation> => {
    const other = otherParticipantOf(record, ctx.userId);
    return {
      id: record.id,
      type: record.type,
      academicYearId: record.academicYearId,
      subjectId: record.subjectId,
      otherParticipant: other === null ? null : profileOr(await profiles([other]), other),
      unreadCount: await repo.countUnread(record.id, ctx.userId),
    };
  };

  /** A message the caller can see, with the access that makes it visible. */
  const visibleMessage = async (
    ctx: AuthContext,
    messageId: MessageId,
  ): Promise<Result<{ record: MessageRecord; access: ConversationAccess }, AppError>> => {
    const approved = authz.requireApproved(ctx);
    if (!approved.ok) return approved;
    const record = await repo.getMessage(messageId);
    if (record === null) return err(notFound());
    const a = await access(ctx, record.conversationId);
    if (!a.ok) return a;
    const cutoff = a.value.readNotAfter;
    if (cutoff !== null && Date.parse(record.createdAt) > Date.parse(cutoff))
      return err(notFound());
    return ok({ record, access: a.value });
  };

  return {
    /**
     * System operation (year activated / subject added). Idempotent. Not exposed over HTTP:
     * Member 1 wires it, because no domain event exists for it yet.
     */
    async provisionYearConversations(
      academicYearId: ConversationRecord['academicYearId'],
    ): Promise<void> {
      if (!(await classroom.isYearWritable(academicYearId))) return;
      const base = {
        academicYearId,
        userLow: null,
        userHigh: null,
        createdAt: now().toISOString(),
      };
      await repo.findOrCreateConversation({
        ...base,
        id: newId() as ConversationId,
        type: 'class',
        subjectId: null,
      });
      for (const subject of await directory.listSubjects(academicYearId)) {
        if (!subject.isActive) continue;
        await repo.findOrCreateConversation({
          ...base,
          id: newId() as ConversationId,
          type: 'subject',
          subjectId: subject.id,
        });
      }
    },

    /** M-1: active-year conversations the caller belongs to. */
    async listConversations(ctx: AuthContext): Promise<Result<Conversation[], AppError>> {
      const approved = authz.requireApproved(ctx);
      if (!approved.ok) return approved;
      const year = await classroom.getActiveYear();
      if (year === null || !(await classroom.isCurrentMember(ctx.userId, year.id))) return ok([]);
      const records: ConversationRecord[] = [];
      for (const c of await repo.listGroupConversations(year.id)) {
        if (c.type === 'class') records.push(c);
        else if (c.subjectId !== null && (await classroom.isEnrolled(ctx.userId, c.subjectId))) {
          records.push(c);
        }
      }
      records.push(...(await repo.listPrivateConversations(year.id, ctx.userId)));
      records.sort((a, b) => TYPE_ORDER[a.type] - TYPE_ORDER[b.type]);
      return ok(await Promise.all(records.map((r) => toConversation(ctx, r))));
    },

    /** M-2: race-safe find-or-create. An ineligible target is indistinguishable from a missing one. */
    async openPrivateConversation(
      ctx: AuthContext,
      input: FindOrCreatePrivateConversation,
    ): Promise<Result<{ conversation: Conversation; created: boolean }, AppError>> {
      const approved = authz.requireApproved(ctx);
      if (!approved.ok) return approved;
      const other = input.otherUserId;
      if (other === ctx.userId) return err(invalid('otherUserId', 'self'));
      const year = await classroom.getActiveYear();
      if (year === null) return err(appError('PRECONDITION_FAILED', 'chat.no_active_year'));
      if (!(await classroom.isCurrentMember(ctx.userId, year.id))) {
        return err(appError('FORBIDDEN', 'auth.forbidden'));
      }
      if (
        !(await directory.isApproved(other)) ||
        !(await classroom.isCurrentMember(other, year.id))
      ) {
        return err(notFound());
      }
      const writable = await authz.assertYearWritable(year.id);
      if (!writable.ok) return writable;
      const [userLow, userHigh] = ctx.userId < other ? [ctx.userId, other] : [other, ctx.userId];
      const { record, created } = await repo.findOrCreateConversation({
        id: newId() as ConversationId,
        type: 'private',
        academicYearId: year.id,
        subjectId: null,
        userLow,
        userHigh,
        createdAt: now().toISOString(),
      });
      return ok({ conversation: await toConversation(ctx, record), created });
    },

    /** M-3: latest page first; items are returned oldest to newest. */
    async listMessages(
      ctx: AuthContext,
      conversationId: ConversationId,
      query: { before?: string | undefined; limit: number },
    ): Promise<Result<MessagePage, AppError>> {
      const a = await access(ctx, conversationId);
      if (!a.ok) return a;
      let before: { createdAt: string; id: string } | undefined;
      if (query.before !== undefined) {
        const decoded = decodeCursor(query.before);
        if (decoded === null) return err(invalid('before', 'invalid_cursor'));
        before = decoded;
      }
      const rows = await repo.listMessages(conversationId, {
        limit: query.limit + 1,
        ...(before === undefined ? {} : { before }),
        ...(a.value.readNotAfter === null ? {} : { notAfter: a.value.readNotAfter }),
      });
      const page = rows.slice(0, query.limit);
      const oldest = page[page.length - 1];
      return ok({
        items: await present(ctx, [...page].reverse()),
        nextBefore: rows.length > query.limit && oldest !== undefined ? encodeCursor(oldest) : null,
      });
    },

    /** M-4: idempotent on clientMessageId. */
    async sendMessage(
      ctx: AuthContext,
      conversationId: ConversationId,
      input: SendMessageRequest,
    ): Promise<Result<{ message: Message; created: boolean }, AppError>> {
      const a = await access(ctx, conversationId);
      if (!a.ok) return a;
      const attachmentIds = input.attachmentFileIds;
      const fingerprint = hashRequest({ body: input.body, files: [...attachmentIds].sort() });

      const replay = async (record: MessageRecord) =>
        record.payloadFingerprint === fingerprint
          ? ok({ message: await presentOne(ctx, record), created: false })
          : err(appError('IDEMPOTENCY_KEY_REUSED', 'idempotency.key_reused'));

      const existing = await repo.findByClientMessageId(
        conversationId,
        ctx.userId,
        input.clientMessageId,
      );
      if (existing !== null) return replay(existing);

      const writable = await authz.assertYearWritable(a.value.conversation.academicYearId);
      if (!writable.ok) return writable;
      if (!a.value.canSend) return err(appError('FORBIDDEN', 'chat.recipient_unavailable'));
      if (input.body.trim() === '') return err(invalid('body', 'blank'));
      if (new Set(attachmentIds).size !== attachmentIds.length) {
        return err(invalid('attachmentFileIds', 'duplicate'));
      }
      const limited = await rateLimiter.hit(RATE_LIMIT_RULES.messageSend, ctx.userId);
      if (!limited.ok) return limited;
      for (const fileId of attachmentIds) {
        const attachable = await files.assertAttachable(ctx, fileId, 'message_attachment');
        if (!attachable.ok) return attachable;
      }

      const { record, created } = await repo.insertMessageIfAbsent({
        id: newId() as MessageId,
        conversationId,
        senderId: ctx.userId,
        clientMessageId: input.clientMessageId,
        payloadFingerprint: fingerprint,
        body: input.body,
        attachmentFileIds: [...attachmentIds],
        createdAt: now().toISOString(),
        editedAt: null,
        deletedAt: null,
        deletedBy: null,
      });
      if (!created) return replay(record);
      await events.publish({
        type: 'message.created',
        conversationId,
        messageId: record.id,
        senderId: ctx.userId,
      });
      return ok({ message: await presentOne(ctx, record), created: true });
    },

    /** M-5 edit: sender only, 15-minute window, previous body kept server-side (D-017). */
    async editMessage(
      ctx: AuthContext,
      messageId: MessageId,
      body: string,
    ): Promise<Result<Message, AppError>> {
      const found = await visibleMessage(ctx, messageId);
      if (!found.ok) return found;
      const { record, access: a } = found.value;
      if (record.senderId !== ctx.userId) return err(appError('FORBIDDEN', 'auth.forbidden'));
      const writable = await authz.assertYearWritable(a.conversation.academicYearId);
      if (!writable.ok) return writable;
      if (!a.canSend) return err(appError('FORBIDDEN', 'chat.recipient_unavailable'));
      if (record.deletedAt !== null) return err(appError('CONFLICT', 'chat.message_deleted'));
      if (!isWithinEditWindow(record.createdAt, now())) {
        return err(appError('PRECONDITION_FAILED', 'chat.edit_window_closed'));
      }
      if (body.trim() === '') return err(invalid('body', 'blank'));
      if (body === record.body) return ok(await presentOne(ctx, record));
      const updated = await repo.editMessage(messageId, body, now().toISOString());
      if (updated === null) return err(appError('CONFLICT', 'chat.message_deleted'));
      return ok(await presentOne(ctx, updated));
    },

    /** M-5 delete: sender soft-delete. Repeating it returns the same tombstone. */
    async deleteMessage(
      ctx: AuthContext,
      messageId: MessageId,
    ): Promise<Result<Message, AppError>> {
      const found = await visibleMessage(ctx, messageId);
      if (!found.ok) return found;
      const { record, access: a } = found.value;
      if (record.senderId !== ctx.userId) return err(appError('FORBIDDEN', 'auth.forbidden'));
      const writable = await authz.assertYearWritable(a.conversation.academicYearId);
      if (!writable.ok) return writable;
      const deleted = await repo.softDeleteMessage(messageId, now().toISOString(), ctx.userId);
      return deleted === null ? err(notFound()) : ok(await presentOne(ctx, deleted));
    },

    /** M-6: class and subject chats only. Private messages are 404 for every moderator. */
    async moderateDeleteMessage(
      ctx: AuthContext,
      messageId: MessageId,
    ): Promise<Result<Message, AppError>> {
      const permitted = authz.requirePermission(ctx, 'chat.moderate');
      if (!permitted.ok) return permitted;
      const record = await repo.getMessage(messageId);
      const conversation =
        record === null ? null : await repo.getConversation(record.conversationId);
      if (record === null || conversation === null || conversation.type === 'private') {
        return err(notFound());
      }
      const writable = await authz.assertYearWritable(conversation.academicYearId);
      if (!writable.ok) return writable;
      if (record.deletedAt !== null) return ok(await presentOne(ctx, record));
      // Audit first: if it cannot be written, nothing is deleted (fail closed).
      await audit.record(ctx, {
        action: 'message.moderated_deleted',
        targetType: 'message',
        targetId: messageId,
        academicYearId: conversation.academicYearId,
        metadata: { conversation_id: conversation.id, message_id: messageId },
      });
      const deleted = await repo.softDeleteMessage(messageId, now().toISOString(), ctx.userId);
      return deleted === null ? err(notFound()) : ok(await presentOne(ctx, deleted));
    },

    /** M-7: own cursor only. */
    async markRead(
      ctx: AuthContext,
      conversationId: ConversationId,
      lastReadMessageId: MessageId,
    ): Promise<Result<{ unreadCount: number }, AppError>> {
      const a = await access(ctx, conversationId);
      if (!a.ok) return a;
      const writable = await authz.assertYearWritable(a.value.conversation.academicYearId);
      if (!writable.ok) return writable;
      const message = await repo.getMessage(lastReadMessageId);
      if (message === null || message.conversationId !== conversationId) return err(notFound());
      await repo.advanceReadState({
        conversationId,
        userId: ctx.userId,
        lastReadMessageId,
        lastReadMessageAt: message.createdAt,
        lastReadAt: now().toISOString(),
      });
      return ok({ unreadCount: await repo.countUnread(conversationId, ctx.userId) });
    },
  };
}

export type ChatService = ReturnType<typeof createChatService>;
