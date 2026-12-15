import 'server-only';
import { z } from 'zod';
import { UserId, type AcademicYearId } from '@/shared/contracts';
import { getServiceClient } from '@/platform/supabase/service-client';
import type { NotificationDirectory, NotificationRecord } from '../ports';

/**
 * Service-role pieces of the notifications module (IR-6: allow-listed `ops-*.ts` file).
 * Scope is deliberately tiny: one idempotent insert via `ops.insert_notification`, and two facts about OTHER users
 * (approved? / members of a year) that a user-scoped client cannot see. Never reads notification content.
 */
export async function insertNotificationAsServer(record: NotificationRecord): Promise<boolean> {
  const res = await getServiceClient().schema('ops').rpc('insert_notification', {
    p_id: record.id,
    p_recipient: record.recipientId,
    p_type: record.type,
    p_entity_type: record.entityType,
    p_entity_id: record.entityId,
    p_payload: record.payload,
    p_dedupe_key: record.dedupeKey,
    p_created_at: record.createdAt,
  });
  const data = res.data as unknown;
  if (res.error !== null || typeof data !== 'boolean')
    throw new Error('notifications: insert failed');
  return data;
}

const IdRows = z.array(z.object({ user_id: z.string().uuid() }));

/** Recipients of an announcement: current year members (class) or current enrollees (subject). Ids only. */
export async function listAnnouncementAudience(
  yearId: string,
  audience: 'class' | 'subject',
  subjectId: string | null,
): Promise<UserId[]> {
  const base =
    audience === 'subject' && subjectId !== null
      ? getServiceClient().from('subject_enrollments').select('user_id').eq('subject_id', subjectId)
      : getServiceClient()
          .from('academic_year_memberships')
          .select('user_id')
          .eq('academic_year_id', yearId);
  const { data, error } = await base.is('ended_at', null);
  if (error !== null) throw new Error('notifications: audience lookup failed');
  return [...new Set(IdRows.parse(data).map((r) => r.user_id))].map((id) => UserId.parse(id));
}

export function createServerNotificationDirectory(): NotificationDirectory {
  return {
    async isApproved(user) {
      const { data, error } = await getServiceClient()
        .from('profiles')
        .select('account_status')
        .eq('id', user)
        .maybeSingle();
      if (error !== null) throw new Error('notifications: directory failure');
      return (data as { account_status?: string } | null)?.account_status === 'approved';
    },
    async listYearMemberIds(year: AcademicYearId) {
      const { data, error } = await getServiceClient()
        .from('academic_year_memberships')
        .select('user_id')
        .eq('academic_year_id', year)
        .is('ended_at', null);
      if (error !== null) throw new Error('notifications: directory failure');
      return IdRows.parse(data).map((r) => UserId.parse(r.user_id));
    },
  };
}

const PreferenceRows = z.array(
  z.object({ category: z.string(), channel: z.string(), enabled: z.boolean() }),
);

/**
 * Saved preferences of ANY user (service role, migration 0023). Needed when delivering to another user: the user-scoped
 * client only sees its own rows under RLS, which used to make other users' opt-outs invisible.
 */
export async function getNotificationPreferencesAsServer(
  user: UserId,
): Promise<z.infer<typeof PreferenceRows>> {
  const res = await getServiceClient()
    .schema('ops')
    .rpc('get_notification_preferences', { p_user: user });
  if (res.error !== null) throw new Error('notifications: preference lookup failed');
  return PreferenceRows.parse(res.data as unknown);
}
