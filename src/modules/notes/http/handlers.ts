import { NoteId, appError, err, ok, type AppError, type Result } from '@/shared/contracts';
import { parseJsonBody, parseQuery, type ApiContext, type ApiOk } from '@/platform/http';
import { NoteCreate, NoteListQuery, NoteSharesPut, NoteUpdate } from '../contracts/schemas';
import { resolveNotes } from '../runtime';
import type { NoteService } from '../services/notes';
import type { AuthContext } from '@/shared/contracts';

/** Transport adapters for catalog endpoints N-1 … N-3 (mount instructions: INTEGRATION_NOTES.md). */
type Handler<T> = (api: ApiContext) => Promise<Result<ApiOk<T>, AppError>>;

function noteIdOf(request: Request): Result<NoteId, AppError> {
  const segments = new URL(request.url).pathname.split('/').filter(Boolean);
  const parsed = NoteId.safeParse(segments[segments.indexOf('notes') + 1]);
  return parsed.success ? ok(parsed.data) : err(appError('NOT_FOUND', 'resource.not_found'));
}

const withNotes =
  <T>(
    run: (
      rt: { ctx: AuthContext; service: NoteService },
      api: ApiContext,
    ) => Promise<Result<ApiOk<T>, AppError>>,
  ): Handler<T> =>
  async (api) => {
    const rt = await resolveNotes(api.request);
    return rt.ok ? run(rt.value, api) : rt;
  };
const lift = <T, U>(r: Result<T, AppError>, f: (v: T) => ApiOk<U>): Result<ApiOk<U>, AppError> =>
  r.ok ? ok(f(r.value)) : r;

export const notesHandlers = {
  listNotes: withNotes(async ({ ctx, service }, { request }) => {
    const q = parseQuery(request.url, NoteListQuery);
    if (!q.ok) return q;
    const { yearId, scope, subjectId, ...page } = q.value;
    const r = await service.list(ctx, {
      academicYearId: yearId,
      scope,
      ...(subjectId === undefined ? {} : { subjectId }),
      page,
    });
    return lift(r, (p) => ({ data: p.items, meta: { nextCursor: p.nextCursor } }));
  }),
  getNote: withNotes(async ({ ctx, service }, { request }) => {
    const id = noteIdOf(request);
    if (!id.ok) return id;
    return lift(await service.get(ctx, id.value), (data) => ({ data }));
  }),
  createNote: withNotes(async ({ ctx, service }, { request }) => {
    const body = await parseJsonBody(request, NoteCreate);
    if (!body.ok) return body;
    return lift(await service.create(ctx, body.value), (data) => ({ data, status: 201 }));
  }),
  updateNote: withNotes(async ({ ctx, service }, { request }) => {
    const id = noteIdOf(request);
    if (!id.ok) return id;
    const body = await parseJsonBody(request, NoteUpdate);
    if (!body.ok) return body;
    return lift(await service.update(ctx, id.value, body.value), (data) => ({ data }));
  }),
  deleteNote: withNotes(async ({ ctx, service }, { request }) => {
    const id = noteIdOf(request);
    if (!id.ok) return id;
    return lift(await service.remove(ctx, id.value), () => ({ noContent: true as const }));
  }),
  putNoteShares: withNotes(async ({ ctx, service }, { request }) => {
    const id = noteIdOf(request);
    if (!id.ok) return id;
    const body = await parseJsonBody(request, NoteSharesPut);
    if (!body.ok) return body;
    return lift(await service.setShares(ctx, id.value, body.value), (data) => ({ data }));
  }),
} as const;
