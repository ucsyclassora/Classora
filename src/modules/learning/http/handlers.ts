import type { z } from 'zod';
import {
  AssignmentId,
  CreateSubmissionVersion,
  GradeId,
  LessonId,
  SetGrade,
  SubmissionVersionId,
  appError,
  err,
  ok,
  type AppError,
  type Result,
} from '@/shared/contracts';
import { parseJsonBody, parseQuery, type ApiContext, type ApiOk } from '@/platform/http';
import {
  AssignmentCreate,
  AssignmentListQuery,
  AssignmentReopen,
  AssignmentUpdate,
  LessonCreate,
  LessonListQuery,
  LessonUpdate,
  ResourceInput,
  ResourcePositionQuery,
  SubmissionListQuery,
} from '../contracts/schemas';
import { resolveLearning } from '../runtime';

/**
 * Transport adapters for catalog endpoints L-1 … L-12. They are NOT mounted by this module: `src/app/api/**` belongs
 * to Member 1's route tree. Mounting is one line per file, e.g.
 *   export const GET = withApi(learningHandlers.listLessons);
 * (see docs/proposals/member-3/INTEGRATION_NOTES.md for the full table). Each handler authenticates first, validates
 * with strict schemas, then calls the service — which performs every authorization decision.
 */

type Handler<T> = (api: ApiContext) => Promise<Result<ApiOk<T>, AppError>>;

/** Path ids are read from the URL (the `withApi` adapter passes no route params): the segment after `name`. */
function pathId<S extends z.ZodTypeAny>(
  request: Request,
  name: string,
  schema: S,
): Result<z.infer<S>, AppError> {
  const segments = new URL(request.url).pathname.split('/').filter(Boolean);
  const raw = segments[segments.indexOf(name) + 1];
  const parsed = schema.safeParse(raw);
  // A malformed id is indistinguishable from an unknown one.
  return parsed.success ? ok(parsed.data) : err(appError('NOT_FOUND', 'resource.not_found'));
}

const idempotencyKeyOf = (request: Request): string => request.headers.get('idempotency-key') ?? '';
const SUBMISSION_MAX_BYTES = 256 * 1024; // 50 000 Burmese characters are ~150 KB in UTF-8

const withRuntime =
  <T>(
    run: (
      rt: Extract<Awaited<ReturnType<typeof resolveLearning>>, { ok: true }>['value'],
      api: ApiContext,
    ) => Promise<Result<ApiOk<T>, AppError>>,
  ): Handler<T> =>
  async (api) => {
    const rt = await resolveLearning(api.request);
    return rt.ok ? run(rt.value, api) : rt;
  };

const data = <T>(value: T, status?: number): ApiOk<T> =>
  status === undefined ? { data: value } : { data: value, status };
const lift = <T, U>(r: Result<T, AppError>, f: (v: T) => ApiOk<U>): Result<ApiOk<U>, AppError> =>
  r.ok ? ok(f(r.value)) : r;

export const learningHandlers = {
  // L-1
  listLessons: withRuntime(async ({ ctx, services }, { request }) => {
    const q = parseQuery(request.url, LessonListQuery);
    if (!q.ok) return q;
    const { yearId, subjectId, ...page } = q.value;
    const r = await services.lessons.list(ctx, {
      academicYearId: yearId,
      ...(subjectId === undefined ? {} : { subjectId }),
      page,
    });
    return lift(r, (p) => ({ data: p.items, meta: { nextCursor: p.nextCursor } }));
  }),
  getLesson: withRuntime(async ({ ctx, services }, { request }) => {
    const id = pathId(request, 'lessons', LessonId);
    if (!id.ok) return id;
    return lift(await services.lessons.get(ctx, id.value), (v) => data(v));
  }),
  // L-2
  createLesson: withRuntime(async ({ ctx, services }, { request }) => {
    const body = await parseJsonBody(request, LessonCreate);
    if (!body.ok) return body;
    return lift(await services.lessons.create(ctx, body.value), (v) => data(v, 201));
  }),
  updateLesson: withRuntime(async ({ ctx, services }, { request }) => {
    const id = pathId(request, 'lessons', LessonId);
    if (!id.ok) return id;
    const body = await parseJsonBody(request, LessonUpdate);
    if (!body.ok) return body;
    return lift(await services.lessons.update(ctx, id.value, body.value), (v) => data(v));
  }),
  deleteLesson: withRuntime(async ({ ctx, services }, { request }) => {
    const id = pathId(request, 'lessons', LessonId);
    if (!id.ok) return id;
    return lift(await services.lessons.remove(ctx, id.value), () => ({ noContent: true as const }));
  }),
  // L-3
  publishLesson: withRuntime(async ({ ctx, services }, { request }) => {
    const id = pathId(request, 'lessons', LessonId);
    if (!id.ok) return id;
    return lift(await services.lessons.publish(ctx, id.value), (v) => data(v));
  }),
  unpublishLesson: withRuntime(async ({ ctx, services }, { request }) => {
    const id = pathId(request, 'lessons', LessonId);
    if (!id.ok) return id;
    return lift(await services.lessons.unpublish(ctx, id.value), (v) => data(v));
  }),
  // L-4
  addLessonResource: withRuntime(async ({ ctx, services }, { request }) => {
    const id = pathId(request, 'lessons', LessonId);
    if (!id.ok) return id;
    const body = await parseJsonBody(request, ResourceInput);
    if (!body.ok) return body;
    return lift(await services.lessons.addResource(ctx, id.value, body.value), (v) => data(v, 201));
  }),
  removeLessonResource: withRuntime(async ({ ctx, services }, { request }) => {
    const id = pathId(request, 'lessons', LessonId);
    if (!id.ok) return id;
    const q = parseQuery(request.url, ResourcePositionQuery);
    if (!q.ok) return q;
    return lift(await services.lessons.removeResource(ctx, id.value, q.value.position), (v) =>
      data(v),
    );
  }),
  // L-5
  listAssignments: withRuntime(async ({ ctx, services }, { request }) => {
    const q = parseQuery(request.url, AssignmentListQuery);
    if (!q.ok) return q;
    const { yearId, subjectId, status, ...page } = q.value;
    const r = await services.assignments.list(ctx, {
      academicYearId: yearId,
      ...(subjectId === undefined ? {} : { subjectId }),
      ...(status === undefined ? {} : { status }),
      page,
    });
    return lift(r, (p) => ({ data: p.items, meta: { nextCursor: p.nextCursor } }));
  }),
  getAssignment: withRuntime(async ({ ctx, services }, { request }) => {
    const id = pathId(request, 'assignments', AssignmentId);
    if (!id.ok) return id;
    return lift(await services.assignments.get(ctx, id.value), (v) => data(v));
  }),
  createAssignment: withRuntime(async ({ ctx, services }, { request }) => {
    const body = await parseJsonBody(request, AssignmentCreate);
    if (!body.ok) return body;
    return lift(await services.assignments.create(ctx, body.value), (v) => data(v, 201));
  }),
  updateAssignment: withRuntime(async ({ ctx, services }, { request }) => {
    const id = pathId(request, 'assignments', AssignmentId);
    if (!id.ok) return id;
    const body = await parseJsonBody(request, AssignmentUpdate);
    if (!body.ok) return body;
    return lift(await services.assignments.update(ctx, id.value, body.value), (v) => data(v));
  }),
  // L-6
  publishAssignment: withRuntime(async ({ ctx, services }, { request }) => {
    const id = pathId(request, 'assignments', AssignmentId);
    if (!id.ok) return id;
    return lift(await services.assignments.publish(ctx, id.value), (v) => data(v));
  }),
  closeAssignment: withRuntime(async ({ ctx, services }, { request }) => {
    const id = pathId(request, 'assignments', AssignmentId);
    if (!id.ok) return id;
    return lift(await services.assignments.close(ctx, id.value), (v) => data(v));
  }),
  reopenAssignment: withRuntime(async ({ ctx, services }, { request }) => {
    const id = pathId(request, 'assignments', AssignmentId);
    if (!id.ok) return id;
    const body = await parseJsonBody(request, AssignmentReopen);
    if (!body.ok) return body;
    return lift(await services.assignments.reopen(ctx, id.value, body.value), (v) => data(v));
  }),
  // L-7 (Idempotency-Key required)
  submitVersion: withRuntime(async ({ ctx, services }, { request }) => {
    const id = pathId(request, 'assignments', AssignmentId);
    if (!id.ok) return id;
    const body = await parseJsonBody(request, CreateSubmissionVersion, {
      maxBytes: SUBMISSION_MAX_BYTES,
    });
    if (!body.ok) return body;
    const r = await services.submissions.submit(
      ctx,
      id.value,
      body.value,
      idempotencyKeyOf(request),
    );
    return lift(r, (v) => data(v, v.replayed ? 200 : 201));
  }),
  // L-8: own versions plus the student's RELEASED grades (additive field, see API proposal).
  getMySubmission: withRuntime(async ({ ctx, services }, { request }) => {
    const id = pathId(request, 'assignments', AssignmentId);
    if (!id.ok) return id;
    const mine = await services.submissions.getMine(ctx, id.value);
    if (!mine.ok) return mine;
    const grades = await services.grades.myGradesForAssignment(ctx, id.value);
    if (!grades.ok) return grades;
    return ok(data({ ...mine.value, grades: grades.value }));
  }),
  // L-9
  listSubmissions: withRuntime(async ({ ctx, services }, { request }) => {
    const id = pathId(request, 'assignments', AssignmentId);
    if (!id.ok) return id;
    const q = parseQuery(request.url, SubmissionListQuery);
    if (!q.ok) return q;
    const { studentId, ...page } = q.value;
    const r = await services.submissions.listForAssignment(ctx, id.value, {
      ...(studentId === undefined ? {} : { studentId }),
      page,
    });
    return lift(r, (p) => ({ data: p.items, meta: { nextCursor: p.nextCursor } }));
  }),
  // L-10
  setGrade: withRuntime(async ({ ctx, services }, { request }) => {
    const id = pathId(request, 'submission-versions', SubmissionVersionId);
    if (!id.ok) return id;
    const body = await parseJsonBody(request, SetGrade);
    if (!body.ok) return body;
    return lift(await services.grades.setGrade(ctx, id.value, body.value), (v) => data(v));
  }),
  // L-11
  releaseGrade: withRuntime(async ({ ctx, services }, { request }) => {
    const id = pathId(request, 'grades', GradeId);
    if (!id.ok) return id;
    return lift(await services.grades.release(ctx, id.value), (v) => data(v));
  }),
  // L-12
  listGradeRevisions: withRuntime(async ({ ctx, services }, { request }) => {
    const id = pathId(request, 'grades', GradeId);
    if (!id.ok) return id;
    return lift(await services.grades.listRevisions(ctx, id.value), (v) => data(v));
  }),
} as const;
