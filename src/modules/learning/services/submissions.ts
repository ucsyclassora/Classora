import {
  appError,
  err,
  ok,
  type AppError,
  type AssignmentId,
  type AuthContext,
  type CreateSubmissionVersion,
  type PageQuery,
  type Result,
  type Submission,
  type SubmissionId,
  type SubmissionVersion,
  type SubmissionVersionId,
  type UserId,
} from '@/shared/contracts';
import { IdempotencyKey } from '../contracts/schemas';
import { conflict, invalid, issueMessageKey } from '../domain/errors';
import type { Page } from '../domain/pagination';
import { hasForbiddenControlCharacters, normalizeText } from '../domain/text';
import { computeWindow, type AcceptanceWindow } from '../domain/window';
import type { LearningDeps } from '../ports/deps';
import type { AssignmentRecord, SubmissionHeader } from '../ports/records';
import {
  assertWritable,
  auditOrFail,
  isoNow,
  notFound,
  requireApproved,
  requirePermission,
  sha256Hex,
  yearAccessFor,
} from './shared';

export interface SubmissionReceipt {
  readonly submission: Submission;
  readonly version: SubmissionVersion;
  /** True when an idempotent retry returned the original receipt instead of creating a version. */
  readonly replayed: boolean;
}

export interface MySubmissionView {
  readonly submission: Submission | null;
  readonly window: AcceptanceWindow;
}

export interface SubmissionService {
  submit(
    ctx: AuthContext,
    assignmentId: AssignmentId,
    input: CreateSubmissionVersion,
    idempotencyKey: string,
  ): Promise<Result<SubmissionReceipt, AppError>>;
  getMine(
    ctx: AuthContext,
    assignmentId: AssignmentId,
  ): Promise<Result<MySubmissionView, AppError>>;
  listForAssignment(
    ctx: AuthContext,
    assignmentId: AssignmentId,
    query: { studentId?: UserId; page: PageQuery },
  ): Promise<Result<Page<Submission>, AppError>>;
}

export function createSubmissionService(deps: LearningDeps): SubmissionService {
  const withVersions = async (header: SubmissionHeader): Promise<Submission> => ({
    ...header.submission,
    versions: [...(await deps.submissions.listVersions(header.submission.id))],
  });

  /** The student's view of an assignment: published/closed, in a year and subject the caller belongs to. */
  async function loadForStudent(
    ctx: AuthContext,
    assignmentId: AssignmentId,
  ): Promise<Result<{ record: AssignmentRecord; current: boolean }, AppError>> {
    const record = await deps.assignments.findById(assignmentId);
    if (record === null || record.assignment.status === 'draft') return notFound();
    const access = await yearAccessFor(deps, ctx, record.assignment.academicYearId);
    if (access.kind === 'none') return notFound();
    if (
      access.kind === 'current' &&
      !(await deps.classroom.isEnrolled(ctx.userId, record.assignment.subjectId))
    ) {
      return notFound();
    }
    return ok({ record, current: access.kind === 'current' });
  }

  /** D-014: after a RELEASED grade on the latest version, a new version needs the assignment to have been reopened since. */
  async function isLockedByReleasedGrade(
    record: AssignmentRecord,
    header: SubmissionHeader,
  ): Promise<boolean> {
    const versions = await deps.submissions.listVersions(header.submission.id);
    const latest = versions[versions.length - 1];
    if (latest === undefined) return false;
    const grade = await deps.grades.findByVersion(latest.id);
    if (grade === null || grade.releasedRevisionNo === null || grade.releasedAt === null)
      return false;
    if (record.reopenedAt === null) return true;
    return Date.parse(grade.releasedAt) > Date.parse(record.reopenedAt);
  }

  return {
    async submit(ctx, assignmentId, input, idempotencyKey) {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      if (!IdempotencyKey.safeParse(idempotencyKey).success)
        return invalid('idempotency_key_invalid', 'Idempotency-Key');

      const loaded = await loadForStudent(ctx, assignmentId);
      if (!loaded.ok) return loaded;
      const { record } = loaded.value;
      const a = record.assignment;

      // Normalize + validate content BEFORE it can reach a fingerprint or storage.
      const body = input.body === undefined ? null : normalizeText(input.body);
      if (body !== null && hasForbiddenControlCharacters(body))
        return invalid('control_characters', 'body');
      const fileIds = input.fileIds;
      if (new Set(fileIds).size !== fileIds.length) return invalid('duplicate_files', 'fileIds');

      const fingerprint = await sha256Hex(JSON.stringify({ a: assignmentId, b: body, f: fileIds }));

      // Idempotent replay is answered before any window/year check so a retry after a timeout always gets its receipt.
      const prior = await deps.submissions.findVersionByIdempotencyKey(
        ctx.userId,
        assignmentId,
        idempotencyKey,
      );
      if (prior !== null) {
        if (prior.requestFingerprint !== fingerprint) {
          return err(appError('IDEMPOTENCY_KEY_REUSED', issueMessageKey('idempotency_key_reused')));
        }
        const header = await deps.submissions.findHeader(assignmentId, ctx.userId);
        if (header === null) return notFound();
        return ok({
          submission: await withVersions(header),
          version: prior.version,
          replayed: true,
        });
      }

      const writable = await assertWritable(deps, a.academicYearId); // ARCHIVE_READ_ONLY for archived years
      if (!writable.ok) return writable;

      const window = computeWindow(a, deps.now());
      if (window.state === 'not_accepting') {
        return conflict(window.reason === 'past_due' ? 'past_due' : 'assignment_closed');
      }
      if ((body === null || body.trim() === '') && fileIds.length === 0)
        return invalid('submission_empty', 'body');

      // Confused-deputy guard: every attached file must be attachable by THIS user as a submission file.
      for (const [index, fileId] of fileIds.entries()) {
        const attachable = await deps.files.assertAttachable(ctx, fileId, 'submission');
        if (!attachable.ok) return invalid('resource_unavailable', `fileIds.${index}`);
      }

      const header = await deps.submissions.findHeader(assignmentId, ctx.userId);
      const latestNo = header?.submission.latestVersionNo ?? 0;
      if (latestNo >= deps.policy.maxSubmissionVersions) return conflict('max_versions_reached');
      if (header !== null && (await isLockedByReleasedGrade(record, header)))
        return conflict('resubmission_locked');

      const appended = await deps.submissions.appendVersion({
        assignmentId,
        studentId: ctx.userId,
        academicYearId: a.academicYearId,
        subjectId: a.subjectId,
        newSubmissionId: deps.newId() as SubmissionId,
        newVersionId: deps.newId() as SubmissionVersionId,
        expectedLatestVersionNo: latestNo,
        body,
        fileIds,
        submittedAt: isoNow(deps),
        isLate: window.state === 'open_late',
        idempotencyKey,
        requestFingerprint: fingerprint,
      });
      if (!appended.ok) return conflict('stale_version'); // concurrent submit: retry with the same key
      return ok({
        submission: await withVersions(appended.value.header),
        version: appended.value.version,
        replayed: false,
      });
    },

    async getMine(ctx, assignmentId) {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      const loaded = await loadForStudent(ctx, assignmentId);
      if (!loaded.ok) return loaded;
      const header = await deps.submissions.findHeader(assignmentId, ctx.userId); // own rows only, by construction
      return ok({
        submission: header === null ? null : await withVersions(header),
        window: computeWindow(loaded.value.record.assignment, deps.now()),
      });
    },

    async listForAssignment(ctx, assignmentId, query) {
      const allowed = requirePermission(ctx, 'submissions.view_all');
      if (!allowed.ok) return allowed;
      const record = await deps.assignments.findById(assignmentId);
      if (record === null) return notFound();
      const page = await deps.submissions.listForAssignment(
        assignmentId,
        query.studentId === undefined ? {} : { studentId: query.studentId },
        query.page,
      );
      if (!page.ok) return page;
      // Bulk read is logged (catalog L-9): more than one page worth of access. IDs/counts only, never content.
      if (query.page.cursor !== undefined || page.value.nextCursor !== null) {
        const audited = await auditOrFail(deps, ctx, {
          action: 'submissions.exported',
          targetType: 'assignment',
          targetId: assignmentId,
          academicYearId: record.assignment.academicYearId,
          metadata: { count: page.value.items.length, paged: true },
        });
        if (!audited.ok) return audited;
      }
      return ok({
        items: page.value.items.map((x) => x.submission),
        nextCursor: page.value.nextCursor,
      });
    },
  };
}
