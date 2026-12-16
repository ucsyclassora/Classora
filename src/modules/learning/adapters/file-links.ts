import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';

/** A file referenced by a lesson or a submission version, as visible to the CALLER (RLS of migration 0018). */
export interface LearningFileLink {
  readonly fileId: string;
  readonly academicYearId: string;
  /** Set for submission versions only. */
  readonly submittedAt: string | null;
}

const uuid = z.string().uuid();
const LessonLink = z.object({
  file_id: uuid,
  academic_year_id: uuid,
  lessons: z.object({ deleted_at: z.string().nullable() }),
});
const SubmissionLink = z.object({
  file_id: uuid,
  academic_year_id: uuid,
  submission_versions: z.object({ submitted_at: z.string() }),
});

const rows = (res: { data: unknown; error: unknown }): unknown[] => {
  if (res.error !== null || !Array.isArray(res.data))
    throw new Error('learning: file links read failed');
  return res.data as unknown[];
};

export async function listLearningFileLinks(
  db: SupabaseClient,
  target: 'lesson' | 'submission_version',
  targetId: string,
): Promise<LearningFileLink[]> {
  if (target === 'lesson') {
    const res = await db
      .from('lesson_resources')
      .select('file_id,academic_year_id,lessons!inner(deleted_at)')
      .eq('lesson_id', targetId)
      .eq('kind', 'file')
      .order('position', { ascending: true })
      .limit(50);
    return rows(res)
      .map((r) => LessonLink.parse(r))
      .filter((r) => r.lessons.deleted_at === null)
      .map((r) => ({ fileId: r.file_id, academicYearId: r.academic_year_id, submittedAt: null }));
  }
  const res = await db
    .from('submission_files')
    .select('file_id,academic_year_id,submission_versions!inner(submitted_at)')
    .eq('submission_version_id', targetId)
    .order('position', { ascending: true })
    .limit(10);
  return rows(res)
    .map((r) => SubmissionLink.parse(r))
    .map((r) => ({
      fileId: r.file_id,
      academicYearId: r.academic_year_id,
      submittedAt: new Date(r.submission_versions.submitted_at).toISOString(),
    }));
}
