import {
  ok,
  type AcademicYearId,
  type AppError,
  type AuthContext,
  type Lesson,
  type LessonId,
  type LessonResource,
  type PageQuery,
  type Result,
  type SubjectId,
} from '@/shared/contracts';
import type { LessonCreate, LessonUpdate, ResourceInput } from '../contracts/schemas';
import { conflict, invalid } from '../domain/errors';
import type { Page } from '../domain/pagination';
import { validateResourceUrl } from '../domain/url';
import type { LearningDeps } from '../ports/deps';
import type { LessonRecord } from '../ports/records';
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

export const MAX_RESOURCES_PER_LESSON = 50;

export interface LessonView {
  readonly lesson: Lesson;
  readonly resources: readonly LessonResource[];
}

const view = (r: LessonRecord): LessonView => ({ lesson: r.lesson, resources: r.resources });

export interface LessonService {
  list(
    ctx: AuthContext,
    query: { academicYearId: AcademicYearId; subjectId?: SubjectId; page: PageQuery },
  ): Promise<Result<Page<Lesson>, AppError>>;
  get(ctx: AuthContext, id: LessonId): Promise<Result<LessonView, AppError>>;
  create(ctx: AuthContext, input: LessonCreate): Promise<Result<LessonView, AppError>>;
  update(
    ctx: AuthContext,
    id: LessonId,
    patch: LessonUpdate,
  ): Promise<Result<LessonView, AppError>>;
  remove(ctx: AuthContext, id: LessonId): Promise<Result<void, AppError>>;
  publish(ctx: AuthContext, id: LessonId): Promise<Result<LessonView, AppError>>;
  unpublish(ctx: AuthContext, id: LessonId): Promise<Result<LessonView, AppError>>;
  addResource(
    ctx: AuthContext,
    id: LessonId,
    input: ResourceInput,
  ): Promise<Result<LessonView, AppError>>;
  removeResource(
    ctx: AuthContext,
    id: LessonId,
    position: number,
  ): Promise<Result<LessonView, AppError>>;
}

export function createLessonService(deps: LearningDeps): LessonService {
  /** Load a lesson the caller may SEE; hidden and missing are indistinguishable (NOT_FOUND). */
  async function loadVisible(
    ctx: AuthContext,
    id: LessonId,
  ): Promise<Result<LessonRecord, AppError>> {
    const record = await deps.lessons.findById(id);
    if (record === null) return notFound();
    const manage = hasPermission(ctx, 'lessons.manage');
    if (manage) return ok(record);
    if (record.lesson.status !== 'published') return notFound();
    if (!(await canReadSubject(deps, ctx, record.lesson.academicYearId, record.lesson.subjectId)))
      return notFound();
    return ok(record);
  }

  async function loadForManage(
    ctx: AuthContext,
    id: LessonId,
  ): Promise<Result<LessonRecord, AppError>> {
    const allowed = requirePermission(ctx, 'lessons.manage');
    if (!allowed.ok) return allowed;
    const record = await deps.lessons.findById(id);
    if (record === null) return notFound();
    return ok(record);
  }

  const save = async (record: LessonRecord): Promise<LessonRecord> => {
    await deps.lessons.update(record);
    return record;
  };

  return {
    async list(ctx, query) {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      const manage = hasPermission(ctx, 'lessons.manage');
      if (manage) {
        const filter = {
          academicYearId: query.academicYearId,
          statuses: ['draft', 'published'] as const,
          ...(query.subjectId === undefined ? {} : { subjectIds: [query.subjectId] }),
        };
        const page = await deps.lessons.list(filter, query.page);
        return page.ok
          ? ok({ items: page.value.items.map((r) => r.lesson), nextCursor: page.value.nextCursor })
          : page;
      }
      const access = await yearAccessFor(deps, ctx, query.academicYearId);
      if (access.kind === 'none') return notFound();
      const eligible = await eligibleSubjectIds(deps, ctx, access);
      const subjectIds =
        query.subjectId === undefined ? eligible : eligible.filter((s) => s === query.subjectId);
      if (query.subjectId !== undefined && subjectIds.length === 0) return notFound();
      const page = await deps.lessons.list(
        { academicYearId: query.academicYearId, subjectIds, statuses: ['published'] },
        query.page,
      );
      return page.ok
        ? ok({ items: page.value.items.map((r) => r.lesson), nextCursor: page.value.nextCursor })
        : page;
    },

    async get(ctx, id) {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      const loaded = await loadVisible(ctx, id);
      return loaded.ok ? ok(view(loaded.value)) : loaded;
    },

    async create(ctx, input) {
      const allowed = requirePermission(ctx, 'lessons.manage');
      if (!allowed.ok) return allowed;
      const writable = await assertWritable(deps, input.academicYearId);
      if (!writable.ok) return writable;
      const subject = await deps.subjects.getSubject(input.subjectId);
      if (subject === null || subject.academicYearId !== input.academicYearId) {
        return invalid('subject_year_mismatch', 'subjectId');
      }
      const now = isoNow(deps);
      const record: LessonRecord = {
        lesson: {
          id: deps.newId() as LessonId,
          academicYearId: input.academicYearId,
          subjectId: input.subjectId,
          title: input.title,
          body: input.body ?? null,
          status: 'draft',
          publishedAt: null,
          createdBy: ctx.userId,
        },
        resources: [],
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      await deps.lessons.insert(record);
      return ok(view(record));
    },

    async update(ctx, id, patch) {
      const loaded = await loadForManage(ctx, id);
      if (!loaded.ok) return loaded;
      const writable = await assertWritable(deps, loaded.value.lesson.academicYearId);
      if (!writable.ok) return writable;
      const lesson: Lesson = {
        ...loaded.value.lesson,
        ...(patch.title === undefined ? {} : { title: patch.title }),
        ...(patch.body === undefined ? {} : { body: patch.body }),
      };
      return ok(view(await save({ ...loaded.value, lesson, updatedAt: isoNow(deps) })));
    },

    async remove(ctx, id) {
      const loaded = await loadForManage(ctx, id);
      if (!loaded.ok) return loaded;
      const writable = await assertWritable(deps, loaded.value.lesson.academicYearId);
      if (!writable.ok) return writable;
      if ((await deps.assignments.countByLesson(id)) > 0) return conflict('lesson_in_use');
      const now = isoNow(deps);
      await save({ ...loaded.value, deletedAt: now, updatedAt: now });
      return ok(undefined);
    },

    async publish(ctx, id) {
      const loaded = await loadForManage(ctx, id);
      if (!loaded.ok) return loaded;
      const record = loaded.value;
      const writable = await assertWritable(deps, record.lesson.academicYearId);
      if (!writable.ok) return writable;
      if (record.lesson.status === 'published') return ok(view(record)); // safe re-call
      if (record.lesson.title.trim() === '') return invalid('empty_patch', 'title');
      // Re-validate every resource at publish time (a file may have been quarantined/removed meanwhile).
      for (const [index, resource] of record.resources.entries()) {
        const path = `resources.${index}`;
        if (resource.kind === 'url') {
          if (!validateResourceUrl(resource.url).ok) return invalid('resource_unavailable', path);
        } else {
          const attachable = await deps.files.assertAttachable(
            ctx,
            resource.fileId,
            'lesson_resource',
          );
          if (!attachable.ok) return invalid('resource_unavailable', path);
        }
      }
      const now = isoNow(deps);
      const next = await save({
        ...record,
        lesson: { ...record.lesson, status: 'published', publishedAt: now },
        updatedAt: now,
      });
      const audited = await auditOrFail(deps, ctx, {
        action: 'lesson.published',
        targetType: 'lesson',
        targetId: id,
        academicYearId: record.lesson.academicYearId,
        metadata: { subjectId: record.lesson.subjectId },
      });
      return audited.ok ? ok(view(next)) : audited;
    },

    async unpublish(ctx, id) {
      const loaded = await loadForManage(ctx, id);
      if (!loaded.ok) return loaded;
      const record = loaded.value;
      const writable = await assertWritable(deps, record.lesson.academicYearId);
      if (!writable.ok) return writable;
      if (record.lesson.status === 'draft') return ok(view(record));
      const next = await save({
        ...record,
        lesson: { ...record.lesson, status: 'draft', publishedAt: null },
        updatedAt: isoNow(deps),
      });
      const audited = await auditOrFail(deps, ctx, {
        action: 'lesson.unpublished',
        targetType: 'lesson',
        targetId: id,
        academicYearId: record.lesson.academicYearId,
        metadata: { subjectId: record.lesson.subjectId },
      });
      return audited.ok ? ok(view(next)) : audited;
    },

    async addResource(ctx, id, input) {
      const loaded = await loadForManage(ctx, id);
      if (!loaded.ok) return loaded;
      const record = loaded.value;
      const writable = await assertWritable(deps, record.lesson.academicYearId);
      if (!writable.ok) return writable;
      if (record.resources.length >= MAX_RESOURCES_PER_LESSON)
        return invalid('too_many_resources', 'resources');
      const position = record.resources.length;
      let resource: LessonResource;
      if (input.kind === 'url') {
        const checked = validateResourceUrl(input.url);
        if (!checked.ok) return checked;
        resource = { kind: 'url', url: checked.value.url, title: input.title, position };
      } else {
        // Confused-deputy guard: the ACTOR must be allowed to attach this exact file (never trust a bare file id).
        const attachable = await deps.files.assertAttachable(ctx, input.fileId, 'lesson_resource');
        if (!attachable.ok) return attachable;
        resource = { kind: 'file', fileId: input.fileId, title: input.title, position };
      }
      return ok(
        view(
          await save({
            ...record,
            resources: [...record.resources, resource],
            updatedAt: isoNow(deps),
          }),
        ),
      );
    },

    async removeResource(ctx, id, position) {
      const loaded = await loadForManage(ctx, id);
      if (!loaded.ok) return loaded;
      const record = loaded.value;
      const writable = await assertWritable(deps, record.lesson.academicYearId);
      if (!writable.ok) return writable;
      if (!record.resources.some((r) => r.position === position)) return notFound();
      const remaining = record.resources
        .filter((r) => r.position !== position)
        .map((r, index): LessonResource => ({ ...r, position: index }));
      return ok(view(await save({ ...record, resources: remaining, updatedAt: isoNow(deps) })));
    },
  };
}
