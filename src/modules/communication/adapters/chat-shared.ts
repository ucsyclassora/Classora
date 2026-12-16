/**
 * Row shapes and mapping shared by the chat adapters (user-scoped reads + service-role ops).
 * Timestamps are normalised to ISO-8601 with milliseconds ('Z'), the format every API cursor uses.
 */
import { z } from 'zod';
import {
  AcademicYearId,
  ConversationId,
  FileId,
  MessageId,
  SubjectId,
  UserId,
} from '@/shared/contracts';
import type { ConversationRecord, MessageRecord, ReadStateRecord } from '../ports';

export const iso = (v: string): string => new Date(v).toISOString();

const uuid = z.string().uuid();

export const ConversationRow = z.object({
  id: uuid,
  type: z.enum(['class', 'subject', 'private']),
  academic_year_id: uuid,
  subject_id: uuid.nullable(),
  user_low: uuid.nullable(),
  user_high: uuid.nullable(),
  created_at: z.string(),
});
export const CONVERSATION_COLUMNS =
  'id,type,academic_year_id,subject_id,user_low,user_high,created_at';

export const toConversationRecord = (r: z.infer<typeof ConversationRow>): ConversationRecord => ({
  id: ConversationId.parse(r.id),
  type: r.type,
  academicYearId: AcademicYearId.parse(r.academic_year_id),
  subjectId: r.subject_id === null ? null : SubjectId.parse(r.subject_id),
  userLow: r.user_low === null ? null : UserId.parse(r.user_low),
  userHigh: r.user_high === null ? null : UserId.parse(r.user_high),
  createdAt: iso(r.created_at),
});

/** Columns a CLIENT may select from `messages` (payload_fingerprint is not granted). */
export const MESSAGE_COLUMNS =
  'id,conversation_id,sender_id,client_message_id,body,created_at,edited_at,deleted_at,deleted_by';

export const ListedMessageRow = z.object({
  id: uuid,
  conversation_id: uuid,
  sender_id: uuid,
  client_message_id: z.string(),
  body: z.string(),
  created_at: z.string(),
  edited_at: z.string().nullable(),
  deleted_at: z.string().nullable(),
  deleted_by: uuid.nullable(),
});

/** What the ops functions return: the full row, fingerprint and attachment ids included. */
export const ServerMessageRow = ListedMessageRow.extend({
  payload_fingerprint: z.string(),
  attachment_file_ids: z.array(uuid),
});

export const toMessageRecord = (
  r: z.infer<typeof ListedMessageRow>,
  extra: { payloadFingerprint: string; attachmentFileIds: readonly string[] },
): MessageRecord => ({
  id: MessageId.parse(r.id),
  conversationId: ConversationId.parse(r.conversation_id),
  senderId: UserId.parse(r.sender_id),
  clientMessageId: r.client_message_id,
  payloadFingerprint: extra.payloadFingerprint,
  body: r.body,
  attachmentFileIds: extra.attachmentFileIds.map((f) => FileId.parse(f)),
  createdAt: iso(r.created_at),
  editedAt: r.edited_at === null ? null : iso(r.edited_at),
  deletedAt: r.deleted_at === null ? null : iso(r.deleted_at),
  deletedBy: r.deleted_by === null ? null : UserId.parse(r.deleted_by),
});

export const toServerMessageRecord = (r: z.infer<typeof ServerMessageRow>): MessageRecord =>
  toMessageRecord(r, {
    payloadFingerprint: r.payload_fingerprint,
    attachmentFileIds: r.attachment_file_ids,
  });

export const ReadStateRow = z.object({
  conversation_id: uuid,
  user_id: uuid,
  last_read_message_id: uuid,
  last_read_message_at: z.string(),
  last_read_at: z.string(),
});
export const toReadStateRecord = (r: z.infer<typeof ReadStateRow>): ReadStateRecord => ({
  conversationId: ConversationId.parse(r.conversation_id),
  userId: UserId.parse(r.user_id),
  lastReadMessageId: MessageId.parse(r.last_read_message_id),
  lastReadMessageAt: iso(r.last_read_message_at),
  lastReadAt: iso(r.last_read_at),
});

/**
 * The service-role half of the chat repository (implemented in ops-chat.ts, the only allow-listed file).
 * Every method is an ops.* function call or a one-row existence check; none of them grants access by itself —
 * the chat service decides access (resolveAccess) before any content reaches a client.
 */
export interface ChatServerOps {
  isApproved(user: UserId): Promise<boolean>;
  getConversation(id: ConversationId): Promise<ConversationRecord | null>;
  findOrCreateConversation(
    candidate: ConversationRecord,
  ): Promise<{ record: ConversationRecord; created: boolean }>;
  getMessage(id: MessageId): Promise<MessageRecord | null>;
  findByClientMessageId(
    conversation: ConversationId,
    sender: UserId,
    clientMessageId: string,
  ): Promise<MessageRecord | null>;
  insertMessageIfAbsent(
    candidate: MessageRecord,
  ): Promise<{ record: MessageRecord; created: boolean }>;
  editMessage(id: MessageId, body: string, editedAt: string): Promise<MessageRecord | null>;
  softDeleteMessage(id: MessageId, deletedAt: string, by: UserId): Promise<MessageRecord | null>;
  findMessagesByAttachment(file: FileId): Promise<MessageRecord[]>;
  advanceReadState(next: ReadStateRecord): Promise<ReadStateRecord>;
}
