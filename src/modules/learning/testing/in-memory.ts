/**
 * Deterministic in-memory adapters for the learning repositories. TEST/DEV-SEAM ONLY: they are not exported from the
 * module's public index and are never wired into a production composition. Stored data is cloned on the way in and
 * out (and returned versions are deep-frozen) so a caller can never mutate persisted state by accident — this is
 * what lets the tests prove version immutability.
 */
import {
  err,
  ok,
  type AcademicYearId,
  type AssignmentId,
  type GradeId,
  type PageQuery,
  type Submission,
  type SubmissionVersion,
  type SubmissionVersionId,
  type UserId,
} from '@/shared/contracts';
import { paginateDescending, type Page } from '../domain/pagination';
import type { AppError, Result } from '@/shared/contracts';
import type {
  AppendRevisionInput,
  AppendVersionInput,
  AssignmentRepository,
  GradeRepository,
  LearningStatsReader,
  LessonRepository,
  SubmissionRepository,
} from '../ports/repositories';
import type {
  AssignmentRecord,
  GradeRecord,
  LessonRecord,
  SubmissionHeader,
  SubmissionVersionRecord,
} from '../ports/records';

const clone = <T>(value: T): T => structuredClone(value);
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value as Record<string, unknown>)) deepFreeze(v);
  }
  return value;
}

export function createInMemoryLessonRepository(): LessonRepository {
  const rows = new Map<string, LessonRecord>();
  return {
    insert(record) {
      rows.set(record.lesson.id, clone(record));
      return Promise.resolve();
    },
    findById(id, options) {
      const row = rows.get(id);
      if (row === undefined || (row.deletedAt !== null && options?.includeDeleted !== true))
        return Promise.resolve(null);
      return Promise.resolve(clone(row));
    },
    list(filter, page) {
      const items = [...rows.values()].filter(
        (r) =>
          r.deletedAt === null &&
          r.lesson.academicYearId === filter.academicYearId &&
          filter.statuses.includes(r.lesson.status) &&
          (filter.subjectIds === undefined || filter.subjectIds.includes(r.lesson.subjectId)),
      );
      const result = paginateDescending(items, (r) => ({ k: r.createdAt, i: r.lesson.id }), page);
      return Promise.resolve(
        result.ok
          ? ok({ items: result.value.items.map(clone), nextCursor: result.value.nextCursor })
          : result,
      );
    },
    update(record) {
      rows.set(record.lesson.id, clone(record));
      return Promise.resolve();
    },
  };
}

export function createInMemoryAssignmentRepository(): AssignmentRepository {
  const rows = new Map<string, AssignmentRecord>();
  return {
    insert(record) {
      rows.set(record.assignment.id, clone(record));
      return Promise.resolve();
    },
    findById(id) {
      const row = rows.get(id);
      return Promise.resolve(row === undefined ? null : clone(row));
    },
    list(filter, page) {
      const items = [...rows.values()].filter(
        (r) =>
          r.assignment.academicYearId === filter.academicYearId &&
          filter.statuses.includes(r.assignment.status) &&
          (filter.subjectIds === undefined || filter.subjectIds.includes(r.assignment.subjectId)),
      );
      const result = paginateDescending(
        items,
        (r) => ({ k: r.createdAt, i: r.assignment.id }),
        page,
      );
      return Promise.resolve(
        result.ok
          ? ok({ items: result.value.items.map(clone), nextCursor: result.value.nextCursor })
          : result,
      );
    },
    update(record) {
      rows.set(record.assignment.id, clone(record));
      return Promise.resolve();
    },
    countByLesson(lessonId) {
      return Promise.resolve(
        [...rows.values()].filter((r) => r.assignment.lessonId === lessonId).length,
      );
    },
  };
}

export function createInMemorySubmissionRepository(): SubmissionRepository {
  const headers = new Map<string, SubmissionHeader>(); // key: assignmentId:studentId
  const versions = new Map<string, SubmissionVersionRecord[]>(); // key: submissionId
  const key = (a: AssignmentId, s: UserId) => `${a}:${s}`;
  const listVersions = (submissionId: string): readonly SubmissionVersion[] =>
    (versions.get(submissionId) ?? []).map((r) => r.version);

  const toSubmission = (header: SubmissionHeader, includeVersions: boolean): Submission => ({
    ...header.submission,
    ...(includeVersions ? { versions: [...listVersions(header.submission.id)] } : {}),
  });

  return {
    findHeader(assignmentId, studentId) {
      const h = headers.get(key(assignmentId, studentId));
      return Promise.resolve(h === undefined ? null : clone(h));
    },
    listVersions(submissionId) {
      return Promise.resolve(listVersions(submissionId).map((v) => deepFreeze(clone(v))));
    },
    findVersionById(id: SubmissionVersionId) {
      for (const [submissionId, list] of versions) {
        const found = list.find((r) => r.version.id === id);
        if (found === undefined) continue;
        const header = [...headers.values()].find((h) => h.submission.id === submissionId);
        if (header !== undefined)
          return Promise.resolve({
            header: clone(header),
            version: deepFreeze(clone(found.version)),
          });
      }
      return Promise.resolve(null);
    },
    findVersionByIdempotencyKey(studentId, assignmentId, idempotencyKey) {
      const header = headers.get(key(assignmentId, studentId));
      if (header === undefined) return Promise.resolve(null);
      const found = (versions.get(header.submission.id) ?? []).find(
        (r) => r.idempotencyKey === idempotencyKey,
      );
      return Promise.resolve(found === undefined ? null : clone(found));
    },
    appendVersion(input: AppendVersionInput) {
      const k = key(input.assignmentId, input.studentId);
      const existing = headers.get(k);
      const latest = existing?.submission.latestVersionNo ?? 0;
      if (latest !== input.expectedLatestVersionNo) return Promise.resolve(err('stale' as const));
      const submissionId = existing?.submission.id ?? input.newSubmissionId;
      const version: SubmissionVersion = {
        id: input.newVersionId,
        submissionId,
        versionNo: latest + 1,
        body: input.body,
        fileIds: [...input.fileIds],
        submittedAt: input.submittedAt,
        isLate: input.isLate,
      };
      const header: SubmissionHeader = {
        submission: {
          id: submissionId,
          assignmentId: input.assignmentId,
          studentId: input.studentId,
          latestVersionNo: version.versionNo,
        },
        academicYearId: input.academicYearId,
        subjectId: input.subjectId,
      };
      headers.set(k, header);
      versions.set(submissionId, [
        ...(versions.get(submissionId) ?? []),
        {
          version: deepFreeze(clone(version)),
          idempotencyKey: input.idempotencyKey,
          requestFingerprint: input.requestFingerprint,
        },
      ]);
      return Promise.resolve(ok({ header: clone(header), version: deepFreeze(clone(version)) }));
    },
    listForAssignment(assignmentId, filter, page: PageQuery) {
      const items = [...headers.values()].filter(
        (h) =>
          h.submission.assignmentId === assignmentId &&
          (filter.studentId === undefined || h.submission.studentId === filter.studentId),
      );
      const lastSubmitted = (h: SubmissionHeader): string => {
        const list = listVersions(h.submission.id);
        return list[list.length - 1]?.submittedAt ?? '';
      };
      const result = paginateDescending(
        items,
        (h) => ({ k: lastSubmitted(h), i: h.submission.id }),
        page,
      );
      if (!result.ok) return Promise.resolve(result);
      return Promise.resolve(
        ok({
          items: result.value.items.map((h) => ({
            header: clone(h),
            submission: clone(toSubmission(h, true)),
          })),
          nextCursor: result.value.nextCursor,
        }),
      );
    },
    countForAssignment(assignmentId) {
      return Promise.resolve(
        [...headers.values()].filter((h) => h.submission.assignmentId === assignmentId).length,
      );
    },
  };
}

export function createInMemoryGradeRepository(): GradeRepository {
  const rows = new Map<string, GradeRecord>(); // key: submissionVersionId
  const byId = (id: GradeId): GradeRecord | undefined =>
    [...rows.values()].find((g) => g.id === id);
  return {
    findById(id) {
      const g = byId(id);
      return Promise.resolve(g === undefined ? null : clone(g));
    },
    findByVersion(id) {
      const g = rows.get(id);
      return Promise.resolve(g === undefined ? null : clone(g));
    },
    appendRevision(input: AppendRevisionInput) {
      const existing = rows.get(input.submissionVersionId);
      const current = existing?.revisions.length ?? 0;
      if (current !== input.expectedRevisionNo) return Promise.resolve(err('stale' as const));
      const revision = { ...input.revision, revisionNo: current + 1 };
      const next: GradeRecord =
        existing === undefined
          ? {
              id: input.newGradeId,
              submissionVersionId: input.submissionVersionId,
              versionNo: input.versionNo,
              submissionId: input.submissionId,
              assignmentId: input.assignmentId,
              academicYearId: input.academicYearId,
              studentId: input.studentId,
              revisions: [revision],
              releasedRevisionNo: null,
              releasedAt: null,
              releasedBy: null,
            }
          : { ...existing, revisions: [...existing.revisions, revision] };
      rows.set(input.submissionVersionId, clone(next));
      return Promise.resolve(ok(clone(next)));
    },
    release(input) {
      const g = byId(input.gradeId);
      if (g === undefined || g.revisions.length !== input.expectedCurrentRevisionNo)
        return Promise.resolve(err('stale' as const));
      const next: GradeRecord = {
        ...g,
        releasedRevisionNo: g.revisions.length,
        releasedAt: input.releasedAt,
        releasedBy: input.releasedBy,
      };
      rows.set(g.submissionVersionId, clone(next));
      return Promise.resolve(ok(clone(next)));
    },
    listForAssignmentAndStudent(assignmentId, studentId) {
      return Promise.resolve(
        [...rows.values()]
          .filter((g) => g.assignmentId === assignmentId && g.studentId === studentId)
          .map(clone),
      );
    },
    listForStudent(studentId, academicYearId: AcademicYearId) {
      return Promise.resolve(
        [...rows.values()]
          .filter((g) => g.studentId === studentId && g.academicYearId === academicYearId)
          .map(clone),
      );
    },
  };
}

/** Aggregate read model computed over the same in-memory stores (so tests can assert dashboard numbers). */
export function createInMemoryStatsReader(parts: {
  lessons: LessonRepository;
  assignments: AssignmentRepository;
  submissions: SubmissionRepository;
  grades: GradeRepository;
}): LearningStatsReader {
  const all = { limit: 100 } as const;
  async function allPages<T>(
    fetch: (page: PageQuery) => Promise<Result<Page<T>, AppError>>,
  ): Promise<T[]> {
    const out: T[] = [];
    let cursor: string | undefined;
    for (;;) {
      const res = await fetch({ ...all, ...(cursor === undefined ? {} : { cursor }) });
      if (!res.ok) return out;
      out.push(...res.value.items);
      if (res.value.nextCursor === null) return out;
      cursor = res.value.nextCursor;
    }
  }
  const assignmentsOf = (year: AcademicYearId) =>
    allPages((page) =>
      parts.assignments.list(
        { academicYearId: year, statuses: ['draft', 'published', 'closed'] },
        page,
      ),
    );

  return {
    async countLessonsByStatus(year) {
      const rows = await allPages((page) =>
        parts.lessons.list({ academicYearId: year, statuses: ['draft', 'published'] }, page),
      );
      return {
        draft: rows.filter((r) => r.lesson.status === 'draft').length,
        published: rows.filter((r) => r.lesson.status === 'published').length,
      };
    },
    async countAssignmentsByStatus(year) {
      const rows = await assignmentsOf(year);
      const n = (s: 'draft' | 'published' | 'closed') =>
        rows.filter((r) => r.assignment.status === s).length;
      return { draft: n('draft'), published: n('published'), closed: n('closed') };
    },
    async assignmentProgress(year, limit) {
      const rows = (await assignmentsOf(year))
        .filter((r) => r.assignment.status !== 'draft')
        .slice(0, limit);
      const out = [];
      for (const r of rows) {
        const subs = await allPages((page) =>
          parts.submissions.listForAssignment(r.assignment.id, {}, page),
        );
        let graded = 0;
        let released = 0;
        for (const s of subs) {
          const latest = s.submission.versions?.[s.submission.versions.length - 1];
          const grade = latest === undefined ? null : await parts.grades.findByVersion(latest.id);
          if (grade !== null) graded += 1;
          if (grade?.releasedRevisionNo != null) released += 1;
        }
        out.push({
          assignmentId: r.assignment.id,
          submittedStudents: subs.length,
          latestVersionsGraded: graded,
          latestVersionsReleased: released,
        });
      }
      return out;
    },
    async gradingQueueCounts(year) {
      const rows = await allPages((p) => this.gradingQueue(year, {}, p));
      const n = (state: 'ungraded' | 'unreleased' | 'stale') =>
        rows.filter((r) => r.state === state).length;
      return { ungraded: n('ungraded'), unreleased: n('unreleased'), stale: n('stale') };
    },
    async gradingQueue(year, filter, page) {
      const assignments = (await assignmentsOf(year)).filter(
        (r) =>
          r.assignment.status !== 'draft' &&
          (filter.assignmentId === undefined || r.assignment.id === filter.assignmentId),
      );
      const queue: {
        assignmentId: AssignmentId;
        submissionId: Submission['id'];
        submissionVersionId: SubmissionVersionId;
        studentId: UserId;
        versionNo: number;
        submittedAt: SubmissionVersion['submittedAt'];
        isLate: boolean;
        state: 'ungraded' | 'unreleased' | 'stale';
      }[] = [];
      for (const r of assignments) {
        const subs = await allPages((p) =>
          parts.submissions.listForAssignment(r.assignment.id, {}, p),
        );
        for (const s of subs) {
          const versions = s.submission.versions ?? [];
          const latest = versions[versions.length - 1];
          if (latest === undefined) continue;
          const grade = await parts.grades.findByVersion(latest.id);
          let state: 'ungraded' | 'unreleased' | 'stale' | null = null;
          if (grade === null) {
            let olderGraded = false;
            for (const v of versions.slice(0, -1))
              if ((await parts.grades.findByVersion(v.id)) !== null) olderGraded = true;
            state = olderGraded ? 'stale' : 'ungraded';
          } else if (grade.releasedRevisionNo !== grade.revisions.length) {
            state = 'unreleased';
          }
          if (state === null) continue;
          queue.push({
            assignmentId: r.assignment.id,
            submissionId: s.submission.id,
            submissionVersionId: latest.id,
            studentId: s.submission.studentId,
            versionNo: latest.versionNo,
            submittedAt: latest.submittedAt,
            isLate: latest.isLate,
            state,
          });
        }
      }
      return paginateDescending(
        queue,
        (q) => ({ k: q.submittedAt, i: q.submissionVersionId }),
        page,
      );
    },
  };
}
