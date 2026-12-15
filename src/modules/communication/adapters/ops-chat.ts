import 'server-only';
import { z } from 'zod';
import type { ConversationId, FileId, MessageId, UserId } from '@/shared/contracts';
import { getServiceClient } from '@/platform/supabase/service-client';
import type { ConversationRecord, MessageRecord, ReadStateRecord } from '../ports';
import {
  ConversationRow,
  ReadStateRow,
  ServerMessageRow,
  toConversationRecord,
  toReadStateRecord,
  toServerMessageRecord,
  type ChatServerOps,
} from './chat-shared';

/**
 * Service-role half of the chat module (IR-6: allow-listed `ops-*.ts` file). Everything goes through `ops.*`
 * functions (migration 0014) except the approved-account check. Writes, id-addressed lookups the service needs
 * before it can decide access (moderation of a conversation the moderator is not in; idempotent retries), and nothing else.
 */
const rpc = async (fn: string, args: Record<string, unknown>): Promise<unknown> => {
  const res = await getServiceClient().schema('ops').rpc(fn, args);
  if (res.error !== null) throw new Error(`chat: ${fn} failed`);
  return res.data as unknown;
};

const MessageResult = z.object({ created: z.boolean(), message: ServerMessageRow });
const ConversationResult = z.object({ created: z.boolean(), conversation: ConversationRow });

const optionalMessage = (data: unknown): MessageRecord | null =>
  data === null || data === undefined ? null : toServerMessageRecord(ServerMessageRow.parse(data));

export function createChatServerOps(): ChatServerOps {
  return {
    async isApproved(user: UserId) {
      const { data, error } = await getServiceClient()
        .from('profiles')
        .select('account_status,anonymized_at')
        .eq('id', user)
        .maybeSingle();
      if (error !== null) throw new Error('chat: directory failure');
      const row = z
        .object({ account_status: z.string(), anonymized_at: z.string().nullable() })
        .nullable()
        .parse(data);
      return row !== null && row.account_status === 'approved' && row.anonymized_at === null;
    },

    async getConversation(id: ConversationId) {
      const data = await rpc('get_conversation', { p_id: id });
      return data === null ? null : toConversationRecord(ConversationRow.parse(data));
    },

    async findOrCreateConversation(candidate: ConversationRecord) {
      const result = ConversationResult.parse(
        await rpc('find_or_create_conversation', {
          p_id: candidate.id,
          p_type: candidate.type,
          p_year: candidate.academicYearId,
          p_subject: candidate.subjectId,
          p_low: candidate.userLow,
          p_high: candidate.userHigh,
        }),
      );
      return { record: toConversationRecord(result.conversation), created: result.created };
    },

    async getMessage(id: MessageId) {
      return optionalMessage(await rpc('get_message', { p_id: id }));
    },

    async findByClientMessageId(conversation, sender, clientMessageId) {
      return optionalMessage(
        await rpc('find_message_by_client_id', {
          p_conversation: conversation,
          p_sender: sender,
          p_client_message_id: clientMessageId,
        }),
      );
    },

    async insertMessageIfAbsent(candidate: MessageRecord) {
      const result = MessageResult.parse(
        await rpc('insert_message', {
          p_id: candidate.id,
          p_conversation: candidate.conversationId,
          p_sender: candidate.senderId,
          p_client_message_id: candidate.clientMessageId,
          p_fingerprint: candidate.payloadFingerprint,
          p_body: candidate.body,
          p_attachments: [...candidate.attachmentFileIds],
          p_created_at: candidate.createdAt,
        }),
      );
      return { record: toServerMessageRecord(result.message), created: result.created };
    },

    async editMessage(id: MessageId, body: string, editedAt: string) {
      return optionalMessage(
        await rpc('edit_message', { p_id: id, p_body: body, p_edited_at: editedAt }),
      );
    },

    async softDeleteMessage(id: MessageId, deletedAt: string, by: UserId) {
      return optionalMessage(
        await rpc('soft_delete_message', { p_id: id, p_deleted_at: deletedAt, p_by: by }),
      );
    },

    async findMessagesByAttachment(file: FileId) {
      const data = await rpc('find_messages_by_attachment', { p_file: file });
      return z.array(ServerMessageRow).parse(data).map(toServerMessageRecord);
    },

    async advanceReadState(next: ReadStateRecord) {
      const data = await rpc('advance_read_state', {
        p_conversation: next.conversationId,
        p_user: next.userId,
        p_message: next.lastReadMessageId,
        p_read_at: next.lastReadAt,
      });
      return toReadStateRecord(ReadStateRow.parse(data));
    },
  };
}
