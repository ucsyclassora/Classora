import {
  appError,
  err,
  ok,
  type AcademicYear,
  type AcademicYearId,
  type AppError,
  type AuthContext,
  type Note,
  type NoteId,
  type PageQuery,
  type Result,
  type SubjectId,
  type UserId,
} from '@/shared/contracts';
import { requireApproved } from '@/platform/authz';
import type { NoteCreate, NoteSharesPut, NoteUpdate } from '../contracts/schemas';
import type { NoteDeps, NoteRecord, NoteScope, Page } from '../ports';

export interface NoteView {
  /** `sharedWith` is populated for the owner only. */
  readonly note: Note;
  readonly isOwner: boolean;
  /** True for non-owners and for notes of a non-active year. */
  readonly readOnly: boolean;
}

export interface NoteService {
  list(
    ctx: AuthContext,
    query: {
      academicYearId: AcademicYearId;
      scope: NoteScope['kind'];
      subjectId?: SubjectId;
      page: PageQuery;
    },
  ): Promise<Result<Page<NoteView>, AppError>>;
  get(ctx: AuthContext, id: NoteId): Promise<Result<NoteView, AppError>>;
  create(ctx: AuthContext, input: NoteCreate): Promise<Result<NoteView, AppError>>;
  update(ctx: AuthContext, id: NoteId, patch: NoteUpdate): Promise<Result<NoteView, AppError>>;
  remove(ctx: AuthContext, id: NoteId): Promise<Result<void, AppError>>;
  setShares(
    ctx: AuthContext,
    id: NoteId,
    input: NoteSharesPut,
  ): Promise<Result<NoteView, AppError>>;
  /** Active year id for page defaults (null when none). */
  activeYearId(): Promise<AcademicYearId | null>;
  /** Members the owner can pick when sharing (empty until a member directory port is wired). Never includes the caller. */
  shareCandidates(
    ctx: AuthContext,
    academicYearId: AcademicYearId,
  ): Promise<readonly { id: string; label: string }[]>;
}

const notFound = (): Result<never, AppError> => err(appError('NOT_FOUND', 'resource.not_found'));
const forbidden = (): Result<never, AppError> => err(appError('FORBIDDEN', 'auth.forbidden'));
const issue = (code: AppError['code'], path: string, i: string): Result<never, AppError> =>
  err(appError(code, `notes.error.${i}`, { details: [{ path, issue: i }] }));

type Access = { kind: 'none' } | { kind: 'member' | 'former'; year: AcademicYear };

export function createNoteService(deps: NoteDeps): NoteService {
  async function accessTo(ctx: AuthContext, yearId: AcademicYearId): Promise<Access> {
    const year = await deps.classroom.getYear(yearId);
    if (year === null || year.status === 'planned') return { kind: 'none' };
    if (year.status === 'active') {
      return (await deps.classroom.isCurrentMember(ctx.userId, yearId))
        ? { kind: 'member', year }
        : { kind: 'none' };
    }
    return (await deps.classroom.wasMember(ctx.userId, yearId))
      ? { kind: 'former', year }
      : { kind: 'none' };
  }

  const view = (ctx: AuthContext, r: NoteRecord, year: AcademicYear | null): NoteView => {
    const isOwner = r.note.ownerId === ctx.userId;
    const { sharedWith, ...rest } = r.note;
    return {
      note: isOwner ? { ...rest, sharedWith: [...sharedWith] } : { ...rest },
      isOwner,
      readOnly: !isOwner || year === null || year.status !== 'active',
    };
  };

  /**
   * THE read rule. Owner always (within the year-membership rule); otherwise only 'class' notes for members of that
   * year or 'shared' notes naming the caller. Role/permission is never consulted: Owner and admins get no special access.
   */
  async function canRead(
    ctx: AuthContext,
    r: NoteRecord,
  ): Promise<{ allowed: boolean; year: AcademicYear | null }> {
    const access = await accessTo(ctx, r.note.academicYearId);
    if (access.kind === 'none') return { allowed: false, year: null };
    if (r.note.ownerId === ctx.userId) return { allowed: true, year: access.year };
    const allowed =
      r.note.visibility === 'class' ||
      (r.note.visibility === 'shared' && r.note.sharedWith.includes(ctx.userId));
    return { allowed, year: access.year };
  }

  async function loadReadable(
    ctx: AuthContext,
    id: NoteId,
  ): Promise<Result<{ record: NoteRecord; year: AcademicYear | null }, AppError>> {
    const record = await deps.notes.findById(id);
    if (record === null || record.deletedAt !== null) return notFound();
    const read = await canRead(ctx, record);
    return read.allowed ? ok({ record, year: read.year }) : notFound();
  }

  async function loadOwned(ctx: AuthContext, id: NoteId): Promise<Result<NoteRecord, AppError>> {
    const loaded = await loadReadable(ctx, id);
    if (!loaded.ok) return loaded;
    return loaded.value.record.note.ownerId === ctx.userId ? ok(loaded.value.record) : forbidden();
  }

  const save = async (r: NoteRecord): Promise<NoteRecord> => {
    await deps.notes.update(r);
    return r;
  };
  const audit = async (
    ctx: AuthContext,
    action: 'note.shared' | 'note.share_revoked' | 'note.visibility_changed',
    r: NoteRecord,
    metadata: Record<string, string | number | boolean | null>,
  ): Promise<Result<void, AppError>> => {
    try {
      // Ids, enums and counts only. Titles, bodies and recipient lists never enter the audit log.
      await deps.audit.record(ctx, {
        action,
        targetType: 'note',
        targetId: r.note.id,
        academicYearId: r.note.academicYearId,
        metadata,
      });
      return ok(undefined);
    } catch {
      return err(appError('INTERNAL', 'error.internal'));
    }
  };

  return {
    async activeYearId() {
      return (await deps.classroom.getActiveYear())?.id ?? null;
    },

    async shareCandidates(ctx, academicYearId) {
      if (deps.directory === undefined) return [];
      if ((await accessTo(ctx, academicYearId)).kind !== 'member') return [];
      return (await deps.directory.listMembers(academicYearId))
        .filter((m) => m.id !== ctx.userId)
        .map((m) => ({ id: m.id, label: m.label }));
    },

    async list(ctx, query) {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      const access = await accessTo(ctx, query.academicYearId);
      if (access.kind === 'none') return notFound();
      const scope: NoteScope =
        query.scope === 'mine'
          ? { kind: 'mine', ownerId: ctx.userId }
          : query.scope === 'shared'
            ? { kind: 'shared', recipientId: ctx.userId }
            : { kind: 'class' };
      const page = await deps.notes.list(
        {
          academicYearId: query.academicYearId,
          scope,
          ...(query.subjectId === undefined ? {} : { subjectId: query.subjectId }),
        },
        query.page,
      );
      if (!page.ok) return page;
      const items = page.value.items
        .filter((r) => r.deletedAt === null)
        // Defense in depth: even if an adapter over-returns, the service re-applies the read rule.
        .filter(
          (r) =>
            r.note.ownerId === ctx.userId ||
            r.note.visibility === 'class' ||
            r.note.sharedWith.includes(ctx.userId),
        )
        .filter((r) =>
          query.scope === 'mine' ? r.note.ownerId === ctx.userId : r.note.ownerId !== ctx.userId,
        )
        .map((r) => view(ctx, r, access.year));
      return ok({ items, nextCursor: page.value.nextCursor });
    },

    async get(ctx, id) {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      const loaded = await loadReadable(ctx, id);
      return loaded.ok ? ok(view(ctx, loaded.value.record, loaded.value.year)) : loaded;
    },

    async create(ctx, input) {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      const access = await accessTo(ctx, input.academicYearId);
      if (access.kind === 'none') return notFound();
      const writable = await deps.authz.assertYearWritable(input.academicYearId);
      if (!writable.ok) return writable;
      const subjectId = input.subjectId ?? null;
      if (subjectId !== null) {
        const subject = await deps.subjects.getSubject(subjectId);
        if (subject === null || subject.academicYearId !== input.academicYearId)
          return issue('VALIDATION_FAILED', 'subjectId', 'subject_year_mismatch');
      }
      const now = deps.now().toISOString();
      const record: NoteRecord = {
        note: {
          id: deps.newId() as NoteId,
          ownerId: ctx.userId, // never taken from the request
          academicYearId: input.academicYearId,
          subjectId,
          title: input.title,
          body: input.body,
          visibility: input.visibility,
          sharedWith: [],
        },
        createdAt: now,
        updatedAt: now,
        deletedAt: null,
      };
      await deps.notes.insert(record);
      if (input.visibility !== 'private') {
        const audited = await audit(ctx, 'note.visibility_changed', record, {
          from: 'private',
          to: input.visibility,
        });
        if (!audited.ok) return audited;
      }
      return ok(view(ctx, record, access.year));
    },

    async update(ctx, id, patch) {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      const owned = await loadOwned(ctx, id);
      if (!owned.ok) return owned;
      const record = owned.value;
      const writable = await deps.authz.assertYearWritable(record.note.academicYearId);
      if (!writable.ok) return writable;
      const from = record.note.visibility;
      const to = patch.visibility ?? from;
      // Leaving 'shared' drops every named recipient: access never survives a visibility change implicitly.
      const revoked = from === 'shared' && to !== 'shared' ? record.note.sharedWith.length : 0;
      const next = await save({
        ...record,
        note: {
          ...record.note,
          ...(patch.title === undefined ? {} : { title: patch.title }),
          ...(patch.body === undefined ? {} : { body: patch.body }),
          visibility: to,
          sharedWith: revoked > 0 || to !== 'shared' ? [] : record.note.sharedWith,
        },
        updatedAt: deps.now().toISOString(),
      });
      if (to !== from) {
        const a = await audit(ctx, 'note.visibility_changed', next, { from, to });
        if (!a.ok) return a;
      }
      if (revoked > 0) {
        const a = await audit(ctx, 'note.share_revoked', next, { count: revoked });
        if (!a.ok) return a;
      }
      const year = await deps.classroom.getYear(next.note.academicYearId);
      return ok(view(ctx, next, year));
    },

    async remove(ctx, id) {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      const owned = await loadOwned(ctx, id);
      if (!owned.ok) return owned;
      const writable = await deps.authz.assertYearWritable(owned.value.note.academicYearId);
      if (!writable.ok) return writable;
      const now = deps.now().toISOString();
      await save({ ...owned.value, deletedAt: now, updatedAt: now });
      return ok(undefined);
    },

    async setShares(ctx, id, input) {
      const approved = requireApproved(ctx);
      if (!approved.ok) return approved;
      const owned = await loadOwned(ctx, id);
      if (!owned.ok) return owned;
      const record = owned.value;
      const writable = await deps.authz.assertYearWritable(record.note.academicYearId);
      if (!writable.ok) return writable;
      if (record.note.visibility !== 'shared')
        return issue('CONFLICT', '(root)', 'note_not_shared');
      const next: UserId[] = [...new Set(input.userIds)];
      for (const [index, userId] of next.entries()) {
        const eligible =
          userId !== ctx.userId &&
          (await deps.classroom.isCurrentMember(userId, record.note.academicYearId));
        if (!eligible)
          return issue('VALIDATION_FAILED', `userIds.${index}`, 'recipient_not_eligible');
      }
      const previous = record.note.sharedWith;
      const added = next.filter((u) => !previous.includes(u)).length;
      const removed = previous.filter((u) => !next.includes(u)).length;
      const saved = await save({
        ...record,
        note: { ...record.note, sharedWith: next },
        updatedAt: deps.now().toISOString(),
      });
      if (added > 0) {
        const a = await audit(ctx, 'note.shared', saved, { count: added });
        if (!a.ok) return a;
      }
      if (removed > 0) {
        const a = await audit(ctx, 'note.share_revoked', saved, { count: removed });
        if (!a.ok) return a;
      }
      const year = await deps.classroom.getYear(saved.note.academicYearId);
      return ok(view(ctx, saved, year));
    },
  };
}
