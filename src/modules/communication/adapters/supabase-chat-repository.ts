import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { ConversationId, UserId } from '@/shared/contracts';
import type { ChatRepository, MessageRecord } from '../ports';
import {
  CONVERSATION_COLUMNS,
  ConversationRow,
  ListedMessageRow,
  MESSAGE_COLUMNS,
  ReadStateRow,
  toConversationRecord,
  toMessageRecord,
  toReadStateRecord,
  type ChatServerOps,
} from './chat-shared';

/** Throwing is deliberate: the service has no error channel for persistence faults; `withApi` maps it to a 500. */
const must = <T>(res: { data: T | null; error: { message: string } | null }): T => {
  if (res.error !== null || res.data === null) throw new Error('chat: persistence failure');
  return res.data;
};

const newestFirst = (
  a: { created_at: string; id: string },
  b: { created_at: string; id: string },
): number => {
  const t = Date.parse(b.created_at) - Date.parse(a.created_at);
  if (t !== 0) return t;
  return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
};

/**
 * Listings, the message window, read pointer and unread count run on the CALLER'S user-scoped client: RLS
 * (private.can_access_conversation, D-028 windows) is the second layer behind the service's own access rule.
 * Id-addressed lookups and every write go through the service-role ops half (`server`, see ops-chat.ts).
 * Records from `listMessages` carry an EMPTY payloadFingerprint: clients cannot read that column and no caller needs it.
 */
export function createSupabaseChatRepository(
  supabase: SupabaseClient,
  server: ChatServerOps,
): ChatRepository {
  return {
    getConversation: (id) => server.getConversation(id),
    findOrCreateConversation: (candidate) => server.findOrCreateConversation(candidate),
    getMessage: (id) => server.getMessage(id),
    findByClientMessageId: (conversation, sender, clientMessageId) =>
      server.findByClientMessageId(conversation, sender, clientMessageId),
    insertMessageIfAbsent: (candidate) => server.insertMessageIfAbsent(candidate),
    editMessage: (id, body, editedAt) => server.editMessage(id, body, editedAt),
    softDeleteMessage: (id, deletedAt, by) => server.softDeleteMessage(id, deletedAt, by),
    findMessagesByAttachment: (file) => server.findMessagesByAttachment(file),
    advanceReadState: (next) => server.advanceReadState(next),

    async listGroupConversations(year) {
      const { data, error } = await supabase
        .from('conversations')
        .select(CONVERSATION_COLUMNS)
        .eq('academic_year_id', year)
        .in('type', ['class', 'subject'])
        .order('created_at', { ascending: true });
      return must({ data, error }).map((r) => toConversationRecord(ConversationRow.parse(r)));
    },

    async listPrivateConversations(year, user) {
      const { data, error } = await supabase
        .from('conversations')
        .select(CONVERSATION_COLUMNS)
        .eq('academic_year_id', year)
        .eq('type', 'private')
        .or(`user_low.eq.${user},user_high.eq.${user}`)
        .order('created_at', { ascending: true });
      return must({ data, error }).map((r) => toConversationRecord(ConversationRow.parse(r)));
    },

    async listMessages(conversation, { before, notAfter, limit }) {
      const base = () => {
        const q = supabase
          .from('messages')
          .select(MESSAGE_COLUMNS)
          .eq('conversation_id', conversation);
        return notAfter === undefined ? q : q.lte('created_at', notAfter);
      };
      const order = { ascending: false } as const;
      // Keyset "strictly before (createdAt, id)" as two plain filters (no PostgREST or() quoting rules to get wrong).
      // created_at is millisecond-precision by schema, so the equality leg is exact.
      const first =
        before === undefined
          ? await base().order('created_at', order).order('id', order).limit(limit)
          : await base()
              .lt('created_at', before.createdAt)
              .order('created_at', order)
              .order('id', order)
              .limit(limit);
      const rows = [...must({ data: first.data, error: first.error })];
      if (before !== undefined) {
        const tie = await base()
          .eq('created_at', before.createdAt)
          .lt('id', before.id)
          .order('id', order)
          .limit(limit);
        rows.push(...must({ data: tie.data, error: tie.error }));
      }
      const parsed = rows
        .map((r) => ListedMessageRow.parse(r))
        .sort(newestFirst)
        .slice(0, limit);

      const attachments = new Map<string, string[]>();
      if (parsed.length > 0) {
        const { data, error } = await supabase
          .from('message_attachments')
          .select('message_id,file_id,position')
          .in(
            'message_id',
            parsed.map((m) => m.id),
          )
          .order('position', { ascending: true });
        const links = z
          .array(z.object({ message_id: z.string().uuid(), file_id: z.string().uuid() }))
          .parse(must({ data, error }));
        for (const l of links)
          attachments.set(l.message_id, [...(attachments.get(l.message_id) ?? []), l.file_id]);
      }
      return parsed.map((r): MessageRecord =>
        toMessageRecord(r, {
          payloadFingerprint: '',
          attachmentFileIds: attachments.get(r.id) ?? [],
        }),
      );
    },

    async getReadState(conversation: ConversationId, user: UserId) {
      const { data, error } = await supabase
        .from('conversation_user_state')
        .select('conversation_id,user_id,last_read_message_id,last_read_message_at,last_read_at')
        .eq('conversation_id', conversation)
        .eq('user_id', user)
        .maybeSingle();
      if (error !== null) throw new Error('chat: persistence failure');
      return data === null ? null : toReadStateRecord(ReadStateRow.parse(data));
    },

    async countUnread(conversation: ConversationId, user: UserId) {
      const state = await supabase
        .from('conversation_user_state')
        .select('last_read_seq')
        .eq('conversation_id', conversation)
        .eq('user_id', user)
        .maybeSingle();
      if (state.error !== null) throw new Error('chat: persistence failure');
      const lastSeq =
        z.object({ last_read_seq: z.number() }).nullable().parse(state.data)?.last_read_seq ?? 0;
      const { count, error } = await supabase
        .from('messages')
        .select('id', { count: 'exact', head: true })
        .eq('conversation_id', conversation)
        .is('deleted_at', null)
        .neq('sender_id', user)
        .gt('seq', lastSeq);
      if (error !== null || count === null) throw new Error('chat: persistence failure');
      return count;
    },
  };
}
