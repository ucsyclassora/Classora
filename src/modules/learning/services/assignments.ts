import {
  ok,
  type AcademicYearId,
  type AppError,
  type Assignment,
  type AssignmentId,
  type AuthContext,
  type LessonId,
  type PageQuery,
  type Result,
  type SubjectId,
} from '@/shared/contracts';
import type { AssignmentCreate, AssignmentReopen, AssignmentUpdate } from '../contracts/schemas';
import { conflict, invalid } from '../domain/errors';
import type { Page } from '../domain/pagination';
import { computeWindow, type AcceptanceWindow } from '../domain/window';
import type { LearningDeps } from '../ports/deps';
import type { AssignmentRecord } from '../ports/records';
import {
  assertWritable,
  auditOrFail,
  canReadSubject,
  eligibleSubjectIds,
  hasPermission,
  isoNow,
  notFound,
  requireApproved,
  requirePermission,
  yearAccessFor,
} from './shared';

export interface AssignmentView {
  readonly assignment: Assignment;
  /** Derived from SERVER time on every read (never stored, never client-supplied). */
  readonly window: AcceptanceWindow;
}

export interface AssignmentService {
  list(
    ctx: AuthContext,
    query: {
      academicYearId: AcademicYearId;
      subjectId?: SubjectId;
      status?: Assignment['status'];
      page: PageQuery;
    },
  ): Promise<Result<Page<AssignmentView>, AppError>>;
  get(ctx: AuthContext, id: AssignmentId): Promise<Result<AssignmentView, AppError>>;
  create(ctx: AuthContext, input: AssignmentCreate): Promise<Result<AssignmentView, AppError>>;
  update(
    ctx: AuthContext,
    id: AssignmentId,
    patch: AssignmentUpdate,
  ): Promise<Result<AssignmentView, AppError>>;
  publish(ctx: AuthContext, id: AssignmentId): Promise<Result<AssignmentView, AppError>>;
  close(ctx: AuthContext, id: AssignmentId): Promise<Result<AssignmentView, AppError>>;
  reopen(
    ctx: AuthContext,
    id: AssignmentId,
    input: AssignmentReopen,
  ): Promise<Result<AssignmentView, AppError>>;
}

export function createAssignmentService(deps: LearningDeps): AssignmentService {
  const toView = (r: AssignmentRecord): AssignmentView => ({
    assignment: r.assignment,
    window: computeWindow(r.assignment, deps.now()),
  });

  async function loadVisible(
    ctx: AuthContext,
    id: AssignmentId,
  ): Promise<Result<AssignmentRecord, AppError>> {
    const record = await deps.assignments.findById(id);
    if (record === null) return notFound();
    if (hasPermission(ctx, 'assignments.manage')) return ok(record);
    if (record.assignment.status === 'draft') return notFound();
    if (
      !(await canReadSubject(
        deps,
        ctx,
        record.assignment.academicYearId,
        record.assignment.subjectId,
      ))
    ) {
      return notFound();
    }
    return ok(record);
  }

  async function loadForManage(
    ctx: AuthContext,
    id: AssignmentId,
  ): Promise<Result<AssignmentRecord, AppError>> {
    const allowed = requirePermission(ctx, 'assignments.manage');
    if (!allowed.ok) return allowed;
    const record = await deps.assignments.findById(id);
    return record === null ? notFound() : ok(record);
  }

  /** A linked lesson must exist and share the assignment's year AND subject (server-side consistency). */
  async function checkLessonLink(
    lessonId: LessonId,
    academicYearId: AcademicYearId,
    subjectId: SubjectId,
  ): Promise<Result<void, AppError>> {
    const lesson = await deps.lessons.findById(lessonId);
    if (lesson === null || lesson.lesson.academicYearId !== academicYearId) {
      return invalid('lesson_subject_mismatch', 'lessonId');
    }
    return lesson.lesson.subjectId === subjectId
      ? ok(undefined)
      : invalid('lesson_subject_mismatch', 'lessonId');
  }

  const save = async (record: AssignmentRecord): Promise<AssignmentRecord> => {
    await deps.assignments.update(record);
    return record;
  };

  return {
    async list(ctx, query) {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      const manage = hasPermission(ctx, 'assignments.manage');
      let subjectIds: readonly SubjectId[] | undefined;
      let statuses: readonly Assignment['status'][] = ['draft', 'published', 'closed'];
      if (query.subjectId !== undefined) subjectIds = [query.subjectId];
      if (!manage) {
        statuses = ['published', 'closed'];
        const access = await yearAccessFor(deps, ctx, query.academicYearId);
        if (access.kind === 'none') return notFound();
        const eligible = await eligibleSubjectIds(deps, ctx, access);
        subjectIds =
          query.subjectId === undefined ? eligible : eligible.filter((s) => s === query.subjectId);
        if (query.subjectId !== undefined && subjectIds.length === 0) return notFound();
      }
      if (query.status !== undefined) statuses = statuses.filter((s) => s === query.status);
      const page = await deps.assignments.list(
        {
          academicYearId: query.academicYearId,
          statuses,
          ...(subjectIds === undefined ? {} : { subjectIds }),
        },
        query.page,
      );
      if (!page.ok) return page;
      return ok({ items: page.value.items.map(toView), nextCursor: page.value.nextCursor });
    },

    async get(ctx, id) {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      const loaded = await loadVisible(ctx, id);
      return loaded.ok ? ok(toView(loaded.value)) : loaded;
    },

    async create(ctx, input) {
      const allowed = requirePermission(ctx, 'assignments.manage');
      if (!allowed.ok) return allowed;
      const writable = await assertWritable(deps, input.academicYearId);
      if (!writable.ok) return writable;
      const subject = await deps.subjects.getSubject(input.subjectId);
      if (subject === null || subject.academicYearId !== input.academicYearId) {
        return invalid('subject_year_mismatch', 'subjectId');
      }
      const lessonId = input.lessonId ?? null;
      if (lessonId !== null) {
        const linked = await checkLessonLink(lessonId, input.academicYearId, input.subjectId);
        if (!linked.ok) return linked;
      }
      const now = isoNow(deps);
      const record: AssignmentRecord = {
        assignment: {
          id: deps.newId() as AssignmentId,
          academicYearId: input.academicYearId,
          subjectId: input.subjectId,
          lessonId,
          title: input.title,
          instructions: input.instructions ?? null,
          dueAt: input.dueAt ?? null,
          maxScore: input.maxScore,
          status: 'draft',
          latePolicy: input.latePolicy,
        },
        createdBy: ctx.userId,
        createdAt: now,
        updatedAt: now,
        reopenedAt: null,
      };
      await deps.assignments.insert(record);
      return ok(toView(record));
    },

    async update(ctx, id, patch) {
      const loaded = await loadForManage(ctx, id);
      if (!loaded.ok) return loaded;
      const record = loaded.value;
      const current = record.assignment;
      const writable = await assertWritable(deps, current.academicYearId);
      if (!writable.ok) return writable;

      if (patch.lessonId !== undefined && current.status !== 'draft')
        return conflict('frozen_field');
      if (
        current.status === 'closed' &&
        (patch.dueAt !== undefined || patch.latePolicy !== undefined)
      ) {
        return conflict('frozen_field'); // a closed assignment changes its due date only through /reopen
      }
      if (patch.maxScore !== undefined && patch.maxScore !== current.maxScore) {
        // maxScore is immutable after the first submission: existing grades were bounded by it.
        if ((await deps.submissions.countForAssignment(id)) > 0)
          return conflict('max_score_frozen');
      }
      if (patch.lessonId !== undefined && patch.lessonId !== null) {
        const linked = await checkLessonLink(
          patch.lessonId,
          current.academicYearId,
          current.subjectId,
        );
        if (!linked.ok) return linked;
      }
      const assignment: Assignment = {
        ...current,
        ...(patch.title === undefined ? {} : { title: patch.title }),
        ...(patch.instructions === undefined ? {} : { instructions: patch.instructions }),
        ...(patch.dueAt === undefined ? {} : { dueAt: patch.dueAt }),
        ...(patch.maxScore === undefined ? {} : { maxScore: patch.maxScore }),
        ...(patch.latePolicy === undefined ? {} : { latePolicy: patch.latePolicy }),
        ...(patch.lessonId === undefined ? {} : { lessonId: patch.lessonId }),
      };
      return ok(toView(await save({ ...record, assignment, updatedAt: isoNow(deps) })));
    },

    async publish(ctx, id) {
      const loaded = await loadForManage(ctx, id);
      if (!loaded.ok) return loaded;
      const record = loaded.value;
      const writable = await assertWritable(deps, record.assignment.academicYearId);
      if (!writable.ok) return writable;
      if (record.assignment.status === 'published') return ok(toView(record)); // safe re-call, no duplicate event
      if (record.assignment.status === 'closed') return conflict('invalid_transition');
      if (record.assignment.title.trim() === '') return invalid('empty_patch', 'title');
      const next = await save({
        ...record,
        assignment: { ...record.assignment, status: 'published' },
        updatedAt: isoNow(deps),
      });
      const a = next.assignment;
      const audited = await auditOrFail(deps, ctx, {
        action: 'assignment.published',
        targetType: 'assignment',
        targetId: a.id,
        academicYearId: a.academicYearId,
        metadata: { subjectId: a.subjectId },
      });
      if (!audited.ok) return audited;
      await deps.events.publish({
        type: 'assignment.published',
        assignmentId: a.id,
        academicYearId: a.academicYearId,
        subjectId: a.subjectId,
        dueAt: a.dueAt,
      });
      return ok(toView(next));
    },

    async close(ctx, id) {
      const loaded = await loadForManage(ctx, id);
      if (!loaded.ok) return loaded;
      const record = loaded.value;
      const writable = await assertWritable(deps, record.assignment.academicYearId);
      if (!writable.ok) return writable;
      if (record.assignment.status === 'closed') return ok(toView(record)); // safe re-call
      if (record.assignment.status === 'draft') return conflict('invalid_transition');
      const next = await save({
        ...record,
        assignment: { ...record.assignment, status: 'closed' },
        updatedAt: isoNow(deps),
      });
      const audited = await auditOrFail(deps, ctx, {
        action: 'assignment.closed',
        targetType: 'assignment',
        targetId: id,
        academicYearId: next.assignment.academicYearId,
        metadata: { subjectId: next.assignment.subjectId },
      });
      return audited.ok ? ok(toView(next)) : audited;
    },

    async reopen(ctx, id, input) {
      const loaded = await loadForManage(ctx, id);
      if (!loaded.ok) return loaded;
      const record = loaded.value;
      const writable = await assertWritable(deps, record.assignment.academicYearId);
      if (!writable.ok) return writable;
      if (record.assignment.status !== 'closed') return conflict('invalid_transition');
      const now = isoNow(deps);
      const next = await save({
        ...record,
        assignment: {
          ...record.assignment,
          status: 'published',
          ...(input.dueAt === undefined ? {} : { dueAt: input.dueAt }),
        },
        reopenedAt: now,
        updatedAt: now,
      });
      const audited = await auditOrFail(deps, ctx, {
        action: 'assignment.reopened',
        targetType: 'assignment',
        targetId: id,
        academicYearId: next.assignment.academicYearId,
        metadata: { subjectId: next.assignment.subjectId, dueChanged: input.dueAt !== undefined },
      });
      return audited.ok ? ok(toView(next)) : audited;
    },
  };
}
