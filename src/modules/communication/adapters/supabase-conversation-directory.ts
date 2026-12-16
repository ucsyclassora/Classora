import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  AcademicYearId,
  SubjectId,
  UserId,
  type ProfileSummary,
  type Subject,
} from '@/shared/contracts';
import type { ConversationDirectory, MembershipWindow } from '../ports';
import type { ChatServerOps } from './chat-shared';

const SummaryRow = z.object({ id: z.string().uuid(), display_name: z.string() });
const SubjectRow = z.object({
  id: z.string().uuid(),
  academic_year_id: z.string().uuid(),
  name: z.string(),
  code: z.string().nullable(),
  is_active: z.boolean(),
});

const must = <T>(res: { data: T | null; error: { message: string } | null }): T => {
  if (res.error !== null || res.data === null) throw new Error('chat: persistence failure');
  return res.data;
};

/**
 * One window from possibly several rows (leave and rejoin). Same rule as private.can_access_conversation:
 * any open interval means "still a member" (no end); otherwise the latest end wins.
 */
function windowOf(rows: readonly { start: string; end: string | null }[]): MembershipWindow | null {
  if (rows.length === 0) return null;
  const joinedAt = rows.map((r) => Date.parse(r.start)).reduce((a, b) => Math.min(a, b));
  const open = rows.some((r) => r.end === null);
  const ends = rows.flatMap((r) => (r.end === null ? [] : [Date.parse(r.end)]));
  return {
    joinedAt: new Date(joinedAt).toISOString(),
    endedAt: open ? null : new Date(ends.reduce((a, b) => Math.max(a, b))).toISOString(),
  };
}

/**
 * Reads run on the caller's user-scoped client (RLS: a member sees their OWN membership/enrolment rows, which is all
 * the chat service ever asks about). Only "is this other account approved" needs the service role (ops-chat.ts).
 */
export function createSupabaseConversationDirectory(
  supabase: SupabaseClient,
  server: Pick<ChatServerOps, 'isApproved'>,
): ConversationDirectory {
  return {
    isApproved: (user) => server.isApproved(user),

    async getProfileSummaries(users) {
      const out: ProfileSummary[] = [];
      for (let i = 0; i < users.length; i += 200) {
        // get_profile_summaries caps at 200 ids per call and returns safe fields only (anonymized => 'Former member').
        const res = await supabase.rpc('get_profile_summaries', { p_ids: users.slice(i, i + 200) });
        for (const r of z
          .array(SummaryRow)
          .parse(must({ data: res.data as unknown, error: res.error }))) {
          // Avatars become opaque app URLs once the files module serves them; until then none is exposed.
          out.push({ id: UserId.parse(r.id), displayName: r.display_name, avatarUrl: null });
        }
      }
      return out;
    },

    async getMembershipWindow(user, year) {
      const { data, error } = await supabase
        .from('academic_year_memberships')
        .select('joined_at,ended_at')
        .eq('user_id', user)
        .eq('academic_year_id', year);
      const rows = z
        .array(z.object({ joined_at: z.string(), ended_at: z.string().nullable() }))
        .parse(must({ data, error }));
      return windowOf(rows.map((r) => ({ start: r.joined_at, end: r.ended_at })));
    },

    async getEnrollmentWindow(user, subject) {
      const { data, error } = await supabase
        .from('subject_enrollments')
        .select('created_at,ended_at')
        .eq('user_id', user)
        .eq('subject_id', subject);
      const rows = z
        .array(z.object({ created_at: z.string(), ended_at: z.string().nullable() }))
        .parse(must({ data, error }));
      return windowOf(rows.map((r) => ({ start: r.created_at, end: r.ended_at })));
    },

    async listSubjects(year) {
      const { data, error } = await supabase
        .from('subjects')
        .select('id,academic_year_id,name,code,is_active')
        .eq('academic_year_id', year)
        .order('name', { ascending: true });
      return z
        .array(SubjectRow)
        .parse(must({ data, error }))
        .map((r): Subject => ({
          id: SubjectId.parse(r.id),
          academicYearId: AcademicYearId.parse(r.academic_year_id),
          name: r.name,
          code: r.code,
          isActive: r.is_active,
        }));
    },
  };
}
