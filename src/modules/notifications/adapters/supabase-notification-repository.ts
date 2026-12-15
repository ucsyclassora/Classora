import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  NotificationId,
  UserId,
  NOTIFICATION_TYPES,
  type UserId as UserIdT,
} from '@/shared/contracts';
import type { NotificationRecord, NotificationRepository } from '../ports';
import { CHANNELS, type Preference } from '../schemas';
import { getNotificationPreferencesAsServer } from './ops-notification-writer';

const iso = (v: string): string => new Date(v).toISOString();

const Row = z.object({
  id: z.string().uuid(),
  recipient_id: z.string().uuid(),
  type: z.enum(NOTIFICATION_TYPES),
  entity_type: z.string().nullable(),
  entity_id: z.string().uuid().nullable(),
  payload: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  dedupe_key: z.string(),
  read_at: z.string().nullable(),
  created_at: z.string(),
});
const COLUMNS = 'id,recipient_id,type,entity_type,entity_id,payload,dedupe_key,read_at,created_at';

const toRecord = (r: z.infer<typeof Row>): NotificationRecord => ({
  id: NotificationId.parse(r.id),
  recipientId: UserId.parse(r.recipient_id),
  type: r.type,
  entityType: r.entity_type,
  entityId: r.entity_id,
  payload: r.payload,
  dedupeKey: r.dedupe_key,
  createdAt: iso(r.created_at),
  readAt: r.read_at === null ? null : iso(r.read_at),
});

const PrefRow = z.object({
  category: z.enum(NOTIFICATION_TYPES),
  channel: z.enum(CHANNELS),
  enabled: z.boolean(),
});

/** Throwing is deliberate: the service layer has no error channel for persistence faults; `withApi` maps it to a 500. */
const must = <T>(res: { data: T | null; error: { message: string } | null }): T => {
  if (res.error !== null || res.data === null)
    throw new Error('notifications: persistence failure');
  return res.data;
};

/**
 * Reads, read-state and preferences run on the CALLER'S user-scoped client: RLS (owner-only) is the authority.
 * Inserting a notification for ANOTHER user needs the service role, so it is injected (`insert`), see ops-notification-writer.ts.
 */
export function createSupabaseNotificationRepository(
  supabase: SupabaseClient,
  insert: (record: NotificationRecord) => Promise<boolean>,
): NotificationRepository {
  return {
    insertIfAbsent: insert,

    async list(recipient, { before, limit }) {
      let q = supabase.from('notifications').select(COLUMNS).eq('recipient_id', recipient);
      if (before !== null) {
        // Strictly older than (createdAt, id): created_at is ms-precision by schema, so this comparison is exact.
        q = q.or(
          `created_at.lt.${before.createdAt},and(created_at.eq.${before.createdAt},id.lt.${before.id})`,
        );
      }
      const { data, error } = await q
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(limit);
      return must({ data, error }).map((r) => toRecord(Row.parse(r)));
    },

    async countUnread(recipient) {
      const { count, error } = await supabase
        .from('notifications')
        .select('id', { count: 'exact', head: true })
        .eq('recipient_id', recipient)
        .is('read_at', null);
      if (error !== null || count === null) throw new Error('notifications: persistence failure');
      return count;
    },

    async markRead(recipient: UserIdT, ids, at) {
      const { data, error } = await supabase
        .from('notifications')
        .update({ read_at: at })
        .eq('recipient_id', recipient)
        .is('read_at', null)
        .in('id', [...ids])
        .select('id');
      return must({ data, error }).length;
    },

    async markAllRead(recipient: UserIdT, at) {
      const { data, error } = await supabase
        .from('notifications')
        .update({ read_at: at })
        .eq('recipient_id', recipient)
        .is('read_at', null)
        .select('id');
      return must({ data, error }).length;
    },

    // Server-side read on purpose: delivery to ANOTHER user must honour THAT user's opt-outs (RLS would hide them).
    async getPreferences(recipient: UserIdT): Promise<Preference[]> {
      return (await getNotificationPreferencesAsServer(recipient)).map((r) => PrefRow.parse(r));
    },

    async upsertPreferences(recipient: UserIdT, items) {
      if (items.length === 0) return;
      const { error } = await supabase.from('notification_preferences').upsert(
        items.map((p) => ({
          user_id: recipient,
          category: p.category,
          channel: p.channel,
          enabled: p.enabled,
        })),
        { onConflict: 'user_id,category,channel' },
      );
      if (error !== null) throw new Error('notifications: persistence failure');
    },
  };
}
