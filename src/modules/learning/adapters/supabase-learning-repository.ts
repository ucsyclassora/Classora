import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  err,
  ok,
  type AcademicYearId,
  type AssignmentId,
  type Subject,
  type SubjectId,
  type SubmissionId,
  type SubmissionVersionId,
  type UserId,
} from '@/shared/contracts';
import { encodeCursor } from '../domain/pagination';
import type { SubjectDirectoryPort } from '../ports/deps';
import type { GradeRecord, LessonRecord } from '../ports/records';
import type {
  AssignmentRepository,
  GradeRepository,
  LearningStatsReader,
  LessonRepository,
  SubmissionRepository,
} from '../ports/repositories';
import { cursorPosition, keysetPage, rows, type DbResponse, type KeysetQuery } from './keyset';
import type { LearningServerOps } from './ops-learning';
import {
  ASSIGNMENT_COLUMNS,
  GRADE_COLUMNS,
  GradePrivateRow,
  GradeRow,
  HEADER_COLUMNS,
  HeaderRow,
  LESSON_COLUMNS,
  VERSION_COLUMNS,
  VersionRow,
  toAssignmentRecord,
  toGradeRecord,
  toHeader,
  toLessonRecord,
  toVersion,
} from './rows';

/**
 * Supabase adapters. Every read and every staff authoring write uses the CALLER'S user-scoped client, so RLS
 * (migration 0018) applies. Submission and grade writes go through `LearningServerOps` (ops.* functions).
 */
const failIf = (res: DbResponse, what: string): void => {
  if (res.error !== null) throw new Error(`learning: ${what} failed`);
};
const first = (res: DbResponse, what: string): unknown => rows(res, what)[0];
const countOf = (res: DbResponse, what: string): number => {
  if (res.error !== null || typeof res.count !== 'number')
    throw new Error(`learning: ${what} failed`);
  return res.count;
};
const integer = (res: DbResponse, what: string): number => {
  failIf(res, what);
  return z.number().int().parse(res.data);
};

export function createLessonRepository(db: SupabaseClient): LessonRepository {
  const resourcesJson = (record: LessonRecord) =>
    record.resources.map((r) => ({
      position: r.position,
      kind: r.kind,
      title: r.title,
      ...(r.kind === 'file' ? { fileId: r.fileId } : { url: r.url }),
    }));
  const save = async (record: LessonRecord): Promise<void> => {
    failIf(
      await db.rpc('learning_save_lesson', {
        p_id: record.lesson.id,
        p_title: record.lesson.title,
        p_body: record.lesson.body,
        p_status: record.lesson.status,
        p_published_at: record.lesson.publishedAt,
        p_deleted_at: record.deletedAt,
        p_resources: resourcesJson(record),
      }),
      'lesson update',
    );
  };
  return {
    async insert(record) {
      const l = record.lesson;
      failIf(
        await db.from('lessons').insert({
          id: l.id,
          academic_year_id: l.academicYearId,
          subject_id: l.subjectId,
          title: l.title,
          body: l.body,
          status: l.status,
          published_at: l.publishedAt,
          created_by: l.createdBy,
          created_at: record.createdAt,
          updated_at: record.updatedAt,
        }),
        'lesson insert',
      );
      if (record.resources.length > 0) await save(record);
    },
    async findById(id, options) {
      let q = db.from('lessons').select(LESSON_COLUMNS).eq('id', id);
      if (options?.includeDeleted !== true) q = q.is('deleted_at', null);
      const row = first(await q, 'lesson lookup');
      return row === undefined ? null : toLessonRecord(row);
    },
    list(filter, page) {
      const build = () => {
        let q = db
          .from('lessons')
          .select(LESSON_COLUMNS)
          .eq('academic_year_id', filter.academicYearId)
          .is('deleted_at', null)
          .in('status', [...filter.statuses]);
        if (filter.subjectIds !== undefined) q = q.in('subject_id', [...filter.subjectIds]);
        return q as unknown as KeysetQuery;
      };
      return keysetPage(build, 'created_at', page, toLessonRecord, (r) => ({
        k: r.createdAt,
        i: r.lesson.id,
      }));
    },
    update: save,
  };
}

export function createAssignmentRepository(db: SupabaseClient): AssignmentRepository {
  return {
    async insert(record) {
      const a = record.assignment;
      failIf(
        await db.from('assignments').insert({
          id: a.id,
          academic_year_id: a.academicYearId,
          subject_id: a.subjectId,
          lesson_id: a.lessonId,
          title: a.title,
          instructions: a.instructions,
          due_at: a.dueAt,
          max_score: a.maxScore,
          status: a.status,
          late_policy: a.latePolicy,
          created_by: record.createdBy,
          created_at: record.createdAt,
          updated_at: record.updatedAt,
          reopened_at: record.reopenedAt,
        }),
        'assignment insert',
      );
    },
    async findById(id) {
      const row = first(
        await db.from('assignments').select(ASSIGNMENT_COLUMNS).eq('id', id),
        'assignment lookup',
      );
      return row === undefined ? null : toAssignmentRecord(row);
    },
    list(filter, page) {
      const build = () => {
        let q = db
          .from('assignments')
          .select(ASSIGNMENT_COLUMNS)
          .eq('academic_year_id', filter.academicYearId)
          .in('status', [...filter.statuses]);
        if (filter.subjectIds !== undefined) q = q.in('subject_id', [...filter.subjectIds]);
        return q as unknown as KeysetQuery;
      };
      return keysetPage(build, 'created_at', page, toAssignmentRecord, (r) => ({
        k: r.createdAt,
        i: r.assignment.id,
      }));
    },
    async update(record) {
      const a = record.assignment;
      const res = await db
        .from('assignments')
        .update({
          lesson_id: a.lessonId,
          title: a.title,
          instructions: a.instructions,
          due_at: a.dueAt,
          max_score: a.maxScore,
          status: a.status,
          late_policy: a.latePolicy,
          reopened_at: record.reopenedAt,
          updated_at: record.updatedAt,
        })
        .eq('id', a.id)
        .select('id');
      // RLS turns a forbidden update into "0 rows": that must never look like success.
      if (rows(res, 'assignment update').length !== 1)
        throw new Error('learning: assignment update affected no row');
    },
    async countByLesson(lessonId) {
      return integer(
        await db.rpc('learning_count_by_lesson', { p_lesson: lessonId }),
        'lesson usage',
      );
    },
  };
}

const VersionByKey = z.object({
  id: z.string().uuid(),
  submission_id: z.string().uuid(),
  version_no: z.number().int(),
  body: z.string().nullable(),
  submitted_at: z.string(),
  is_late: z.boolean(),
  request_fingerprint: z.string(),
  file_ids: z.array(z.string().uuid()),
});

export function createSubmissionRepository(
  db: SupabaseClient,
  server: LearningServerOps,
): SubmissionRepository {
  const listVersions = async (submissionId: SubmissionId) =>
    rows(
      await db
        .from('submission_versions')
        .select(VERSION_COLUMNS)
        .eq('submission_id', submissionId)
        .order('version_no'),
      'versions',
    ).map((r) => toVersion(VersionRow.parse(r)));

  return {
    async findHeader(assignmentId, studentId) {
      const row = first(
        await db
          .from('submissions')
          .select(HEADER_COLUMNS)
          .eq('assignment_id', assignmentId)
          .eq('student_id', studentId)
          .gt('latest_version_no', 0),
        'submission lookup',
      );
      return row === undefined ? null : toHeader(HeaderRow.parse(row));
    },
    listVersions,
    async findVersionById(id) {
      const row = first(
        await db
          .from('submission_versions')
          .select(`${VERSION_COLUMNS},submissions!inner(${HEADER_COLUMNS})`)
          .eq('id', id),
        'version lookup',
      );
      if (row === undefined) return null;
      const parsed = VersionRow.extend({ submissions: HeaderRow }).parse(row);
      return { header: toHeader(parsed.submissions), version: toVersion(parsed) };
    },
    async findVersionByIdempotencyKey(_studentId: UserId, assignmentId: AssignmentId, key: string) {
      // The function answers for auth.uid() only, so another student's key can never be probed.
      const res = await db.rpc('learning_version_by_key', {
        p_assignment: assignmentId,
        p_key: key,
      });
      failIf(res, 'replay lookup');
      if (res.data === null) return null;
      const r = VersionByKey.parse(res.data);
      return {
        version: toVersion({
          ...r,
          submitted_at: new Date(r.submitted_at).toISOString(),
          submission_files: r.file_ids.map((file_id, position) => ({ file_id, position })),
        }),
        idempotencyKey: key,
        requestFingerprint: r.request_fingerprint,
      };
    },
    async appendVersion(input) {
      const result = await server.appendVersion(input);
      if (result.outcome === 'stale') return err('stale' as const);
      const submissionId = result.submissionId as SubmissionId;
      return ok({
        header: {
          submission: {
            id: submissionId,
            assignmentId: input.assignmentId,
            studentId: input.studentId,
            latestVersionNo: result.versionNo,
          },
          academicYearId: input.academicYearId,
          subjectId: input.subjectId,
        },
        version: {
          id: input.newVersionId,
          submissionId,
          versionNo: result.versionNo,
          body: input.body,
          fileIds: [...input.fileIds],
          submittedAt: new Date(result.submittedAt).toISOString(),
          isLate: result.isLate,
        },
      });
    },
    listForAssignment(assignmentId, filter, page) {
      const build = () => {
        let q = db
          .from('submissions')
          .select(`${HEADER_COLUMNS},submission_versions(${VERSION_COLUMNS})`)
          .eq('assignment_id', assignmentId)
          .gt('latest_version_no', 0);
        if (filter.studentId !== undefined) q = q.eq('student_id', filter.studentId);
        return q as unknown as KeysetQuery;
      };
      const Row = HeaderRow.extend({ submission_versions: z.array(VersionRow) });
      const map = (row: unknown) => {
        const r = Row.parse(row);
        const header = toHeader(r);
        const versions = [...r.submission_versions]
          .sort((a, b) => a.version_no - b.version_no)
          .map(toVersion);
        return {
          header,
          submission: { ...header.submission, versions },
          submittedAt: r.last_submitted_at,
        };
      };
      return keysetPage(build, 'last_submitted_at', page, map, (x) => ({
        k: x.submittedAt,
        i: x.header.submission.id,
      })).then((res) =>
        res.ok
          ? ok({
              items: res.value.items.map(({ header, submission }) => ({ header, submission })),
              nextCursor: res.value.nextCursor,
            })
          : res,
      );
    },
    async countForAssignment(assignmentId) {
      return integer(
        await db.rpc('learning_count_submissions', { p_assignment: assignmentId }),
        'submission count',
      );
    },
  };
}

export function createGradeRepository(
  db: SupabaseClient,
  server: LearningServerOps,
): GradeRepository {
  const fetch = async (
    column: string,
    value: string,
    extra?: [string, string],
  ): Promise<GradeRecord[]> => {
    let q = db.from('grades').select(GRADE_COLUMNS).eq(column, value);
    if (extra !== undefined) q = q.eq(extra[0], extra[1]);
    const found = rows(await q, 'grade lookup')
      .map((r) => GradeRow.parse(r))
      .filter((g) => g.grade_revisions.length > 0);
    if (found.length === 0) return [];
    // Empty for students by construction: private notes and grader ids stay server-side of RLS.
    const hidden = rows(
      await db.rpc('learning_grade_private', { p_grades: found.map((g) => g.id) }),
      'grade lookup',
    ).map((r) => GradePrivateRow.parse(r));
    return found.map((g) => toGradeRecord(g, hidden));
  };
  const findById = async (id: string) => (await fetch('id', id))[0] ?? null;
  const reload = async (id: string): Promise<GradeRecord> => {
    const record = await findById(id);
    if (record === null) throw new Error('learning: grade reload failed');
    return record;
  };
  return {
    findById,
    async findByVersion(id: SubmissionVersionId) {
      return (await fetch('submission_version_id', id))[0] ?? null;
    },
    async appendRevision(input) {
      const result = await server.appendRevision(input);
      return result.outcome === 'stale' ? err('stale' as const) : ok(await reload(result.gradeId));
    },
    async release(input) {
      const result = await server.releaseGrade(
        input.releasedBy,
        input.gradeId,
        input.expectedCurrentRevisionNo,
      );
      return result.outcome === 'stale' ? err('stale' as const) : ok(await reload(result.gradeId));
    },
    listForAssignmentAndStudent(assignmentId, studentId) {
      return fetch('assignment_id', assignmentId, ['student_id', studentId]);
    },
    listForStudent(studentId, academicYearId) {
      return fetch('student_id', studentId, ['academic_year_id', academicYearId]);
    },
  };
}

const QueueRow = z.object({
  assignment_id: z.string().uuid(),
  submission_id: z.string().uuid(),
  submission_version_id: z.string().uuid(),
  student_id: z.string().uuid(),
  version_no: z.number().int(),
  submitted_at: z.string().transform((v) => new Date(v).toISOString()),
  is_late: z.boolean(),
  state: z.enum(['ungraded', 'unreleased', 'stale']),
});

export function createStatsReader(db: SupabaseClient): LearningStatsReader {
  const count = async (
    table: 'lessons' | 'assignments',
    year: AcademicYearId,
    status: string,
  ): Promise<number> => {
    let q = db
      .from(table)
      .select('id', { count: 'exact', head: true })
      .eq('academic_year_id', year)
      .eq('status', status);
    if (table === 'lessons') q = q.is('deleted_at', null);
    return countOf(await q, 'count');
  };
  return {
    async countLessonsByStatus(year) {
      return {
        draft: await count('lessons', year, 'draft'),
        published: await count('lessons', year, 'published'),
      };
    },
    async countAssignmentsByStatus(year) {
      return {
        draft: await count('assignments', year, 'draft'),
        published: await count('assignments', year, 'published'),
        closed: await count('assignments', year, 'closed'),
      };
    },
    async assignmentProgress(year, limit) {
      const Row = z.object({
        assignment_id: z.string().uuid(),
        submitted_students: z.number().int(),
        latest_graded: z.number().int(),
        latest_released: z.number().int(),
      });
      return rows(
        await db.rpc('learning_assignment_progress', { p_year: year, p_limit: limit }),
        'progress',
      ).map((raw) => {
        const r = Row.parse(raw);
        return {
          assignmentId: r.assignment_id as AssignmentId,
          submittedStudents: r.submitted_students,
          latestVersionsGraded: r.latest_graded,
          latestVersionsReleased: r.latest_released,
        };
      });
    },
    async gradingQueueCounts(year) {
      const out = { ungraded: 0, unreleased: 0, stale: 0 };
      const Row = z.object({
        state: z.enum(['ungraded', 'unreleased', 'stale']),
        total: z.number().int(),
      });
      for (const raw of rows(
        await db.rpc('learning_grading_counts', { p_year: year }),
        'queue counts',
      )) {
        const r = Row.parse(raw);
        out[r.state] = r.total;
      }
      return out;
    },
    async gradingQueue(year, filter, page) {
      const position = cursorPosition(page.cursor);
      if (!position.ok) return position;
      const found = rows(
        await db.rpc('learning_grading_queue', {
          p_year: year,
          p_assignment: filter.assignmentId ?? null,
          p_after_at: position.value?.k ?? null,
          p_after_id: position.value?.i ?? null,
          p_limit: page.limit + 1,
        }),
        'grading queue',
      ).map((r) => QueueRow.parse(r));
      const items = found.slice(0, page.limit).map((r) => ({
        assignmentId: r.assignment_id as AssignmentId,
        submissionId: r.submission_id as SubmissionId,
        submissionVersionId: r.submission_version_id as SubmissionVersionId,
        studentId: r.student_id as UserId,
        versionNo: r.version_no,
        submittedAt: r.submitted_at,
        isLate: r.is_late,
        state: r.state,
      }));
      const last = items[items.length - 1];
      return ok({
        items,
        nextCursor:
          found.length > page.limit && last !== undefined
            ? encodeCursor({ k: last.submittedAt, i: last.submissionVersionId })
            : null,
      });
    },
  };
}

const SubjectRow = z.object({
  id: z.string().uuid(),
  academic_year_id: z.string().uuid(),
  name: z.string(),
  code: z.string().nullable(),
  is_active: z.boolean(),
});
const toSubject = (raw: unknown): Subject => {
  const r = SubjectRow.parse(raw);
  return {
    id: r.id as SubjectId,
    academicYearId: r.academic_year_id as AcademicYearId,
    name: r.name,
    code: r.code,
    isActive: r.is_active,
  };
};

/** Subject facts under the caller's RLS (classroom's policy decides what is visible). Read-only. */
export function createSubjectDirectory(db: SupabaseClient): SubjectDirectoryPort {
  const COLUMNS = 'id,academic_year_id,name,code,is_active';
  return {
    async getSubject(id) {
      const row = first(await db.from('subjects').select(COLUMNS).eq('id', id), 'subject lookup');
      return row === undefined ? null : toSubject(row);
    },
    async listSubjects(year) {
      return rows(
        await db.from('subjects').select(COLUMNS).eq('academic_year_id', year).order('name'),
        'subject list',
      ).map(toSubject);
    },
  };
}
