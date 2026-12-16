import {
  appError,
  err,
  ok,
  type AcademicYearId,
  type AppError,
  type AssignmentId,
  type AuthContext,
  type Grade,
  type GradeId,
  type Instant,
  type Result,
  type SetGrade,
  type SubmissionVersionId,
} from '@/shared/contracts';
import { conflict, forbiddenBecause, invalid } from '../domain/errors';
import { assertScoreWithin } from '../domain/score';
import { hasForbiddenControlCharacters, normalizeText } from '../domain/text';
import type { LearningDeps } from '../ports/deps';
import type { GradeRecord, GradeRevisionRecord } from '../ports/records';
import {
  assertWritable,
  auditOrFail,
  isoNow,
  notFound,
  requireApproved,
  requirePermission,
  yearAccessFor,
} from './shared';

/** Staff view of one revision (module-local: the shared `Grade` carries only the current values). */
export interface GradeRevisionView {
  readonly revisionNo: number;
  readonly score: number;
  readonly maxScore: number;
  readonly feedback: string | null;
  readonly reason: string | null;
  readonly gradedBy: GradeRevisionRecord['gradedBy'];
  readonly gradedAt: Instant;
}

/**
 * What a STUDENT may receive (D-015): the released revision only; no draft revisions, no revision list and no
 * grader identity. Module-local because the shared `Grade` includes `gradedBy`.
 */
export interface StudentGradeView {
  readonly gradeId: GradeId;
  readonly assignmentId: AssignmentId;
  readonly submissionVersionId: SubmissionVersionId;
  readonly versionNo: number;
  readonly score: number;
  readonly maxScore: number;
  readonly feedback: string | null;
  readonly revisionNo: number;
  readonly releasedAt: Instant;
  /** Effective grade = the latest graded version that has a released grade (D-015). */
  readonly isEffective: boolean;
  /** The effective grade belongs to an older version than the student's latest submission. */
  readonly isStale: boolean;
}

export interface GradeService {
  setGrade(
    ctx: AuthContext,
    versionId: SubmissionVersionId,
    input: SetGrade,
  ): Promise<Result<Grade, AppError>>;
  getForVersion(
    ctx: AuthContext,
    versionId: SubmissionVersionId,
  ): Promise<Result<Grade | null, AppError>>;
  release(ctx: AuthContext, gradeId: GradeId): Promise<Result<Grade, AppError>>;
  listRevisions(
    ctx: AuthContext,
    gradeId: GradeId,
  ): Promise<Result<readonly GradeRevisionView[], AppError>>;
  myGradesForAssignment(
    ctx: AuthContext,
    assignmentId: AssignmentId,
  ): Promise<Result<readonly StudentGradeView[], AppError>>;
  myGrades(
    ctx: AuthContext,
    academicYearId: AcademicYearId,
  ): Promise<Result<readonly StudentGradeView[], AppError>>;
}

const currentRevision = (record: GradeRecord): GradeRevisionRecord => {
  const last = record.revisions[record.revisions.length - 1];
  if (last === undefined) throw new Error('grade without revisions'); // repository invariant
  return last;
};

/** Staff projection onto the shared `Grade` contract (current revision; `released` = current revision is the released one). */
export const toSharedGrade = (record: GradeRecord): Grade => {
  const rev = currentRevision(record);
  return {
    id: record.id,
    submissionVersionId: record.submissionVersionId,
    score: rev.score,
    maxScore: rev.maxScore,
    feedback: rev.feedback,
    released: record.releasedRevisionNo === rev.revisionNo,
    revisionNo: rev.revisionNo,
    gradedBy: rev.gradedBy,
    gradedAt: rev.gradedAt,
  };
};

export function createGradeService(deps: LearningDeps): GradeService {
  function releasedViews(
    records: readonly GradeRecord[],
    latestVersionNo: number,
  ): StudentGradeView[] {
    const releasable = records.filter(
      (r) => r.releasedRevisionNo !== null && r.releasedAt !== null,
    );
    const effectiveVersion = releasable.reduce((max, r) => Math.max(max, r.versionNo), 0);
    return releasable
      .map((r): StudentGradeView | null => {
        const rev = r.revisions.find((x) => x.revisionNo === r.releasedRevisionNo);
        if (rev === undefined || r.releasedAt === null) return null;
        return {
          gradeId: r.id,
          assignmentId: r.assignmentId,
          submissionVersionId: r.submissionVersionId,
          versionNo: r.versionNo,
          score: rev.score,
          maxScore: rev.maxScore,
          feedback: rev.feedback,
          revisionNo: rev.revisionNo,
          releasedAt: r.releasedAt,
          isEffective: r.versionNo === effectiveVersion,
          isStale: r.versionNo === effectiveVersion && effectiveVersion < latestVersionNo,
        };
      })
      .filter((v): v is StudentGradeView => v !== null)
      .sort((a, b) => a.versionNo - b.versionNo);
  }

  async function assertCanReadOwn(
    ctx: AuthContext,
    assignmentId: AssignmentId,
  ): Promise<Result<void, AppError>> {
    const record = await deps.assignments.findById(assignmentId);
    if (record === null || record.assignment.status === 'draft') return notFound();
    const access = await yearAccessFor(deps, ctx, record.assignment.academicYearId);
    return access.kind === 'none' ? notFound() : ok(undefined);
  }

  return {
    async setGrade(ctx, versionId, input) {
      const allowed = requirePermission(ctx, 'grades.manage');
      if (!allowed.ok) return allowed;
      const target = await deps.submissions.findVersionById(versionId);
      if (target === null) return notFound();
      const assignment = await deps.assignments.findById(target.header.submission.assignmentId);
      if (assignment === null) return notFound();
      // Nobody — not even the Owner — grades their own work.
      if (target.header.submission.studentId === ctx.userId)
        return forbiddenBecause('self_grading_forbidden');
      const writable = await assertWritable(deps, assignment.assignment.academicYearId);
      if (!writable.ok) return writable;

      // The max-score snapshot is the assignment's, never client-supplied.
      const score = assertScoreWithin(input.score, assignment.assignment.maxScore);
      if (!score.ok) return score;
      const feedback = input.feedback === undefined ? null : normalizeText(input.feedback);
      const reason = input.reason === undefined ? null : normalizeText(input.reason);
      if (feedback !== null && hasForbiddenControlCharacters(feedback))
        return invalid('control_characters', 'feedback');
      if (reason !== null && hasForbiddenControlCharacters(reason))
        return invalid('control_characters', 'reason');

      const existing = await deps.grades.findByVersion(versionId);
      const expectedRevisionNo = existing === null ? 0 : currentRevision(existing).revisionNo;
      if (existing !== null && (reason === null || reason.trim() === '')) {
        return invalid('revision_reason_required', 'reason');
      }

      const appended = await deps.grades.appendRevision({
        newGradeId: deps.newId() as GradeId,
        submissionVersionId: versionId,
        versionNo: target.version.versionNo,
        submissionId: target.header.submission.id,
        assignmentId: assignment.assignment.id,
        academicYearId: assignment.assignment.academicYearId,
        studentId: target.header.submission.studentId,
        expectedRevisionNo,
        revision: {
          score: score.value,
          maxScore: assignment.assignment.maxScore,
          feedback,
          reason,
          gradedBy: ctx.userId,
          gradedAt: isoNow(deps),
        },
      });
      if (!appended.ok) return conflict('stale_revision');
      const record = appended.value;
      const rev = currentRevision(record);
      // Audit carries ids/counts only: score and feedback text live in the revision row, never in the audit log.
      const audited = await auditOrFail(deps, ctx, {
        action: rev.revisionNo === 1 ? 'grade.created' : 'grade.changed',
        targetType: 'grade',
        targetId: record.id,
        academicYearId: record.academicYearId,
        metadata: {
          revisionNo: rev.revisionNo,
          versionNo: record.versionNo,
          hasFeedback: feedback !== null,
        },
      });
      return audited.ok ? ok(toSharedGrade(record)) : audited;
    },

    async getForVersion(ctx, versionId) {
      const allowed = requirePermission(ctx, 'grades.manage');
      if (!allowed.ok) return allowed;
      const record = await deps.grades.findByVersion(versionId);
      return ok(record === null ? null : toSharedGrade(record));
    },

    async release(ctx, gradeId) {
      const allowed = requirePermission(ctx, 'grades.release');
      if (!allowed.ok) return allowed;
      const record = await deps.grades.findById(gradeId);
      if (record === null) return notFound();
      const writable = await assertWritable(deps, record.academicYearId);
      if (!writable.ok) return writable;
      const rev = currentRevision(record);
      if (record.releasedRevisionNo === rev.revisionNo) return ok(toSharedGrade(record)); // safe re-call
      const released = await deps.grades.release({
        gradeId,
        expectedCurrentRevisionNo: rev.revisionNo,
        releasedAt: isoNow(deps),
        releasedBy: ctx.userId,
      });
      if (!released.ok) return conflict('stale_revision'); // revised while the staff member was deciding
      const audited = await auditOrFail(deps, ctx, {
        action: 'grade.released',
        targetType: 'grade',
        targetId: gradeId,
        academicYearId: record.academicYearId,
        metadata: { revisionNo: rev.revisionNo, versionNo: record.versionNo },
      });
      if (!audited.ok) return audited;
      // The event carries NO score or feedback; Member 5 builds a "a grade is available" notification from ids only.
      await deps.events.publish({
        type: 'grade.released',
        submissionVersionId: record.submissionVersionId,
        studentId: record.studentId,
      });
      return ok(toSharedGrade(released.value));
    },

    async listRevisions(ctx, gradeId) {
      const allowed = requirePermission(ctx, 'grades.manage');
      if (!allowed.ok) return allowed;
      const record = await deps.grades.findById(gradeId);
      if (record === null) return notFound();
      return ok(record.revisions.map((r): GradeRevisionView => ({ ...r })));
    },

    async myGradesForAssignment(ctx, assignmentId) {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      const visible = await assertCanReadOwn(ctx, assignmentId);
      if (!visible.ok) return visible;
      const header = await deps.submissions.findHeader(assignmentId, ctx.userId);
      const records = await deps.grades.listForAssignmentAndStudent(assignmentId, ctx.userId);
      return ok(releasedViews(records, header?.submission.latestVersionNo ?? 0));
    },

    async myGrades(ctx, academicYearId) {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      const access = await yearAccessFor(deps, ctx, academicYearId);
      if (access.kind === 'none') return err(appError('NOT_FOUND', 'resource.not_found'));
      const records = await deps.grades.listForStudent(ctx.userId, academicYearId);
      const byAssignment = new Map<AssignmentId, GradeRecord[]>();
      for (const r of records)
        byAssignment.set(r.assignmentId, [...(byAssignment.get(r.assignmentId) ?? []), r]);
      const out: StudentGradeView[] = [];
      for (const [assignmentId, list] of byAssignment) {
        const header = await deps.submissions.findHeader(assignmentId, ctx.userId);
        out.push(...releasedViews(list, header?.submission.latestVersionNo ?? 0));
      }
      return ok(out);
    },
  };
}
