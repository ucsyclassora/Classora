import { z } from 'zod';
import { AcademicYearId, ConversationId, FileId, MessageId, SubjectId, UserId } from './ids';
import { ProfileSummary } from './identity';
import { Instant } from './primitives';

export const CONVERSATION_TYPES = ['class', 'subject', 'private'] as const;
export const Conversation = z.object({
  id: ConversationId,
  type: z.enum(CONVERSATION_TYPES),
  academicYearId: AcademicYearId,
  subjectId: SubjectId.nullable(),
  /** Private conversations only. */
  otherParticipant: ProfileSummary.nullable(),
  unreadCount: z.number().int(),
});
export type Conversation = z.infer<typeof Conversation>;

export const Message = z.object({
  id: MessageId,
  conversationId: ConversationId,
  sender: ProfileSummary,
  /** null when deleted */
  body: z.string().nullable(),
  attachments: z.array(
    z.object({
      fileId: FileId,
      displayName: z.string(),
      mimeType: z.string(),
      sizeBytes: z.number().int(),
    }),
  ),
  createdAt: Instant,
  editedAt: Instant.nullable(),
  deleted: z.boolean(),
});
export type Message = z.infer<typeof Message>;

export const SendMessageRequest = z
  .object({
    clientMessageId: z.string().uuid(),
    body: z.string().min(1).max(4000),
    attachmentFileIds: z.array(FileId).max(5).default([]),
  })
  .strict();
export type SendMessageRequest = z.infer<typeof SendMessageRequest>;

/** Default page size 30. */
export const MessagePage = z.object({ items: z.array(Message), nextBefore: z.string().nullable() });
export type MessagePage = z.infer<typeof MessagePage>;

export const FindOrCreatePrivateConversation = z.object({ otherUserId: UserId }).strict();
export type FindOrCreatePrivateConversation = z.infer<typeof FindOrCreatePrivateConversation>;

/** Realtime payload: a signal only — never a message body. */
export const RealtimeMessageSignal = z.object({
  type: z.enum(['message.created', 'message.updated']),
  conversationId: ConversationId,
  messageId: MessageId,
  createdAt: Instant,
});
export type RealtimeMessageSignal = z.infer<typeof RealtimeMessageSignal>;
