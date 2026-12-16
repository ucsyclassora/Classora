import { describe, expect, it } from 'vitest';
import { encodeCursor } from '../domain/pagination';
import {
  getAssignmentReadPort,
  getLearningJobHandlers,
  getLearningNotificationSource,
  DUE_SOON_JOB,
} from '../server';
import { createLearningServerOps } from './ops-learning';
import {
  createAssignmentRepository,
  createGradeRepository,
  createLessonRepository,
  createSubmissionRepository,
} from './supabase-learning-repository';

type Response = { data: unknown; error: { message: string; code?: string } | null; count?: number };
const OK: Response = { data: [], error: null };

/** Records every builder call; `tables[name]` is a queue so successive queries can answer differently. */
function fakeClient(responses: Record<string, Response | Response[]> = {}) {
  const log: { table: string; calls: [string, unknown[]][] }[] = [];
  const rpcs: { fn: string; args: Record<string, unknown> }[] = [];
  const answer = (key: string): Response => {
    const r = responses[key];
    return Array.isArray(r) ? (r.shift() ?? OK) : (r ?? OK);
  };
  const rpc = (fn: string, args: Record<string, unknown>) => {
    rpcs.push({ fn, args });
    return Promise.resolve(answer(`rpc:${fn}`));
  };
  const client = {
    from(table: string) {
      const entry = { table, calls: [] as [string, unknown[]][] };
      log.push(entry);
      const b: unknown = new Proxy(
        {},
        {
          get(_t, prop) {
            if (prop === 'then')
              return (resolve: (r: Response) => unknown) => resolve(answer(table));
            return (...args: unknown[]) => {
              entry.calls.push([String(prop), args]);
              return b;
            };
          },
        },
      );
      return b;
    },
    rpc,
    schema: () => ({ rpc }),
  };
  return { client: client as never, log, rpcs };
}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const AT = '2026-12-01T10:00:00.123+00:00';
const ISO = '2026-12-01T10:00:00.123Z';
const lessonRow = (n: number) => ({
  id: id(n),
  academic_year_id: id(100),
  subject_id: id(101),
  title: `L${n}`,
  body: null,
  status: 'published',
  published_at: AT,
  created_by: id(1),
  created_at: AT,
  updated_at: AT,
  deleted_at: null,
  lesson_resources: [
    { position: 1, kind: 'file', file_id: id(900), url: null, title: 'F' },
    { position: 0, kind: 'url', file_id: null, url: 'https://example.org', title: 'U' },
  ],
});

describe('lesson repository', () => {
  it('maps rows, orders resources by position and normalises timestamps', async () => {
    const { client } = fakeClient({ lessons: { data: [lessonRow(5)], error: null } });
    const r = await createLessonRepository(client).findById(id(5) as never);
    expect(r?.createdAt).toBe(ISO);
    expect(r?.resources.map((x) => x.kind)).toEqual(['url', 'file']);
  });

  it('pages with two plain filters (never .or), newest first, and returns a cursor only when more exist', async () => {
    const { client, log } = fakeClient({
      lessons: [
        { data: [lessonRow(3)], error: null },
        { data: [lessonRow(2), lessonRow(1)], error: null },
      ],
    });
    const cursor = encodeCursor({ k: ISO, i: id(4) });
    const r = await createLessonRepository(client).list(
      { academicYearId: id(100) as never, statuses: ['published'] },
      { limit: 2, cursor },
    );
    expect(r.ok && r.value.items.map((x) => x.lesson.title)).toEqual(['L3', 'L2']);
    expect(r.ok && r.value.nextCursor).toBe(encodeCursor({ k: ISO, i: id(2) }));
    const names = log.flatMap((e) => e.calls.map(([n]) => n));
    expect(names).not.toContain('or');
    expect(log[0]?.calls).toContainEqual(['eq', ['created_at', ISO]]);
    expect(log[0]?.calls).toContainEqual(['lt', ['id', id(4)]]);
    expect(log[1]?.calls).toContainEqual(['lt', ['created_at', ISO]]);
  });

  it('rejects a forged cursor before any query is built', async () => {
    const { client, log } = fakeClient();
    const r = await createLessonRepository(client).list(
      { academicYearId: id(100) as never, statuses: ['published'] },
      { limit: 2, cursor: encodeCursor({ k: 'now(),id.neq.x', i: 'x' }) },
    );
    expect(!r.ok && r.error.code).toBe('VALIDATION_FAILED');
    expect(log).toHaveLength(0);
  });

  it('saves a lesson and its resources through one atomic function', async () => {
    const { client, rpcs } = fakeClient({ lessons: { data: [lessonRow(5)], error: null } });
    const repo = createLessonRepository(client);
    const record = await repo.findById(id(5) as never);
    await repo.update(record!);
    expect(rpcs[0]?.fn).toBe('learning_save_lesson');
    expect(rpcs[0]?.args.p_resources).toEqual([
      { position: 0, kind: 'url', title: 'U', url: 'https://example.org' },
      { position: 1, kind: 'file', title: 'F', fileId: id(900) },
    ]);
  });
});

describe('assignment repository', () => {
  it('treats an update that RLS filtered out as a failure', async () => {
    const { client } = fakeClient({ assignments: { data: [], error: null } });
    const record = {
      assignment: { id: id(2), maxScore: 10 },
      createdBy: id(1),
      createdAt: ISO,
      updatedAt: ISO,
      reopenedAt: null,
    };
    await expect(createAssignmentRepository(client).update(record as never)).rejects.toThrow(
      'no row',
    );
  });

  it('never leaks database text in its errors', async () => {
    const { client } = fakeClient({
      assignments: { data: null, error: { message: 'secret sql detail', code: '23505' } },
    });
    await expect(createAssignmentRepository(client).findById(id(2) as never)).rejects.toThrow(
      /^learning: assignment lookup failed$/,
    );
  });
});

const appendInput = {
  assignmentId: id(2),
  studentId: id(3),
  academicYearId: id(100),
  subjectId: id(101),
  newSubmissionId: id(10),
  newVersionId: id(11),
  expectedLatestVersionNo: 0,
  body: 'a',
  fileIds: [id(900)],
  submittedAt: ISO,
  isLate: false,
  idempotencyKey: id(500),
  requestFingerprint: 'fp',
} as never;

describe('submission writes', () => {
  it('reports a stale append', async () => {
    const { client } = fakeClient({
      'rpc:learning_append_version': {
        data: { ok: true, data: { outcome: 'stale' } },
        error: null,
      },
    });
    const repo = createSubmissionRepository(
      client,
      createLearningServerOps(() => client),
    );
    expect(await repo.appendVersion(appendInput)).toEqual({ ok: false, error: 'stale' });
  });

  it('uses the DATABASE clock and late flag, and acts for the session student', async () => {
    const { client, rpcs } = fakeClient({
      'rpc:learning_append_version': {
        data: {
          ok: true,
          data: {
            outcome: 'ok',
            submissionId: id(10),
            versionNo: 1,
            submittedAt: AT,
            isLate: true,
          },
        },
        error: null,
      },
    });
    const repo = createSubmissionRepository(
      client,
      createLearningServerOps(() => client),
    );
    const r = await repo.appendVersion({
      ...(appendInput as object),
      submittedAt: '2000-01-01T00:00:00.000Z',
    } as never);
    expect(r.ok && r.value.version).toMatchObject({ versionNo: 1, submittedAt: ISO, isLate: true });
    expect(rpcs[0]?.args.p_actor).toBe(id(3));
  });

  it('fails closed when the database refuses', async () => {
    const { client } = fakeClient({
      'rpc:learning_append_version': {
        data: { ok: false, code: 'ARCHIVE_READ_ONLY', message: 'm' },
        error: null,
      },
    });
    const repo = createSubmissionRepository(
      client,
      createLearningServerOps(() => client),
    );
    await expect(repo.appendVersion(appendInput)).rejects.toThrow('ARCHIVE_READ_ONLY');
  });

  it('looks up a replay through the auth.uid() function and returns ordered file ids', async () => {
    const { client, rpcs } = fakeClient({
      'rpc:learning_version_by_key': {
        data: {
          id: id(11),
          submission_id: id(10),
          version_no: 1,
          body: null,
          submitted_at: AT,
          is_late: false,
          request_fingerprint: 'fp',
          file_ids: [id(901), id(900)],
        },
        error: null,
      },
    });
    const repo = createSubmissionRepository(
      client,
      createLearningServerOps(() => client),
    );
    const r = await repo.findVersionByIdempotencyKey(id(3) as never, id(2) as never, id(500));
    expect(r?.version.fileIds).toEqual([id(901), id(900)]);
    expect(rpcs[0]?.args).toEqual({ p_assignment: id(2), p_key: id(500) });
  });
});

const gradeRow = {
  id: id(20),
  submission_version_id: id(11),
  submission_id: id(10),
  assignment_id: id(2),
  academic_year_id: id(100),
  student_id: id(3),
  version_no: 1,
  released_revision_no: 1,
  released_at: AT,
  grade_revisions: [{ revision_no: 1, score: 80, max_score: 100, feedback: 'ok', graded_at: AT }],
};

describe('grade repository', () => {
  it('never selects the private columns and withholds them when the caller may not read them', async () => {
    const { client, log } = fakeClient({
      grades: { data: [gradeRow], error: null },
      'rpc:learning_grade_private': OK,
    });
    const record = await createGradeRepository(
      client,
      createLearningServerOps(() => client),
    ).findById(id(20) as never);
    const select = String(log[0]?.calls.find(([n]) => n === 'select')?.[1][0]);
    expect(select).not.toMatch(/reason|graded_by|released_by/);
    expect(record?.revisions[0]).toMatchObject({
      score: 80,
      reason: null,
      gradedBy: '00000000-0000-0000-0000-000000000000',
    });
  });

  it('merges private fields for graders', async () => {
    const { client } = fakeClient({
      grades: { data: [gradeRow], error: null },
      'rpc:learning_grade_private': {
        data: [
          {
            grade_id: id(20),
            revision_no: 1,
            reason: 'note',
            graded_by: id(1),
            released_by: id(1),
          },
        ],
        error: null,
      },
    });
    const record = await createGradeRepository(
      client,
      createLearningServerOps(() => client),
    ).findById(id(20) as never);
    expect(record?.revisions[0]).toMatchObject({ reason: 'note', gradedBy: id(1) });
    expect(record?.releasedBy).toBe(id(1));
  });
});

describe('ports exported for the merge owner', () => {
  it('returns audience ids only and describes assignments, failing closed with null', async () => {
    const { client, rpcs } = fakeClient({
      'rpc:learning_assignment_audience': { data: [id(3), id(4)], error: null },
      'rpc:learning_describe_assignment': [
        { data: id(100), error: null },
        { data: null, error: null },
      ],
    });
    const ops = createLearningServerOps(() => client);
    expect(
      await getLearningNotificationSource(ops).assignmentAudience(id(2) as never, id(101) as never),
    ).toEqual([id(3), id(4)]);
    const port = getAssignmentReadPort(ops);
    expect(await port.describeForUser(id(3) as never, id(2) as never)).toEqual({
      academicYearId: id(100),
    });
    expect(await port.describeForUser(id(4) as never, id(2) as never)).toBeNull();
    expect(rpcs.map((r) => r.fn)).toContain('learning_describe_assignment');
  });

  it('runs the due-soon job through one idempotent database function and rejects a bad payload', async () => {
    const { client, rpcs } = fakeClient({
      'rpc:learning_notify_due_soon': { data: 2, error: null },
    });
    const handlers = await getLearningJobHandlers(createLearningServerOps(() => client));
    const job = {
      id: id(1),
      job_type: DUE_SOON_JOB,
      dedupe_key: 'd',
      attempts: 1,
      payload: { assignmentId: id(2), dueAt: AT },
    };
    await handlers[DUE_SOON_JOB]!(job);
    expect(rpcs[0]).toEqual({
      fn: 'learning_notify_due_soon',
      args: { p_assignment: id(2), p_due: AT },
    });
    await expect(handlers[DUE_SOON_JOB]!({ ...job, payload: {} })).rejects.toThrow();
  });
});
