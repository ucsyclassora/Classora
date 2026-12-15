import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import { AcademicYearId, UserId, type AssignmentId, type SubjectId } from '@/shared/contracts';
import { getServiceClient } from '@/platform/supabase/service-client';
import type { AppendRevisionInput, AppendVersionInput } from '../ports/repositories';

/**
 * Service-role half of learning (IR-6: allow-listed `ops-*.ts` file). Only `ops.learning_*` functions (migration 0018),
 * each of which re-checks the actor inside its own transaction. No table is read or written directly.
 */
const Envelope = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), data: z.record(z.string(), z.unknown()) }),
  z.object({ ok: z.literal(false), code: z.string(), message: z.string() }),
]);

const VersionResult = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('stale') }),
  z.object({
    outcome: z.literal('ok'),
    submissionId: z.string().uuid(),
    versionNo: z.number().int(),
    submittedAt: z.string(),
    isLate: z.boolean(),
  }),
]);
const GradeResult = z.discriminatedUnion('outcome', [
  z.object({ outcome: z.literal('stale') }),
  z.object({ outcome: z.literal('ok'), gradeId: z.string().uuid() }),
]);

export function createLearningServerOps(client: () => SupabaseClient = getServiceClient) {
  const rpc = async (fn: string, args: Record<string, unknown>): Promise<unknown> => {
    const res = await client().schema('ops').rpc(fn, args);
    if (res.error !== null) throw new Error(`learning: ${fn} failed`);
    return res.data as unknown;
  };

  /** A refusal here means state or rights changed after the service's own checks: fail closed. */
  const enveloped = async (fn: string, args: Record<string, unknown>): Promise<unknown> => {
    const envelope = Envelope.parse(await rpc(fn, args));
    if (!envelope.ok) throw new Error(`learning: ${fn} refused (${envelope.code})`);
    return envelope.data;
  };

  return {
    /** Reference read for the files module (migration 0022): may `user` open `file` through a learning row? */
    async canReadFile(
      user: string,
      kind: 'lesson_resource' | 'submission_version',
      file: string,
    ): Promise<boolean> {
      return (
        (await rpc('learning_file_readable', { p_user: user, p_kind: kind, p_file: file })) === true
      );
    },

    async appendVersion(input: AppendVersionInput) {
      return VersionResult.parse(
        await enveloped('learning_append_version', {
          p_actor: input.studentId,
          p_assignment: input.assignmentId,
          p_new_submission: input.newSubmissionId,
          p_new_version: input.newVersionId,
          p_expected_latest: input.expectedLatestVersionNo,
          p_body: input.body,
          p_file_ids: [...input.fileIds],
          p_key: input.idempotencyKey,
          p_fingerprint: input.requestFingerprint,
        }),
      );
    },

    async appendRevision(input: AppendRevisionInput) {
      return GradeResult.parse(
        await enveloped('learning_append_revision', {
          p_actor: input.revision.gradedBy,
          p_new_grade: input.newGradeId,
          p_version: input.submissionVersionId,
          p_expected_revision: input.expectedRevisionNo,
          p_score: input.revision.score,
          p_feedback: input.revision.feedback,
          p_reason: input.revision.reason,
        }),
      );
    },

    async releaseGrade(actor: string, gradeId: string, expectedRevisionNo: number) {
      return GradeResult.parse(
        await enveloped('learning_release_grade', {
          p_actor: actor,
          p_grade: gradeId,
          p_expected_revision: expectedRevisionNo,
        }),
      );
    },

    /** Ids only. */
    async assignmentAudience(assignment: AssignmentId, subject: SubjectId): Promise<UserId[]> {
      const data = await rpc('learning_assignment_audience', {
        p_assignment: assignment,
        p_subject: subject,
      });
      return z
        .array(z.string().uuid())
        .parse(data ?? [])
        .map((id) => UserId.parse(id));
    },

    async describeAssignment(
      user: UserId,
      assignment: AssignmentId,
    ): Promise<{ academicYearId: AcademicYearId } | null> {
      const data = await rpc('learning_describe_assignment', {
        p_user: user,
        p_assignment: assignment,
      });
      return data === null || data === undefined
        ? null
        : { academicYearId: AcademicYearId.parse(data) };
    },

    async notifyDueSoon(assignmentId: string, dueAt: string): Promise<number> {
      return z
        .number()
        .int()
        .parse(await rpc('learning_notify_due_soon', { p_assignment: assignmentId, p_due: dueAt }));
    },
  };
}

export type LearningServerOps = ReturnType<typeof createLearningServerOps>;
