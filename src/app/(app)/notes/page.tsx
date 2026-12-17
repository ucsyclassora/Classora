import { pageMetadata } from '@/shared/i18n/page-title';
import { AcademicYearId } from '@/shared/contracts';
import {
  NOTE_SCOPES,
  NotesFailure,
  NotesList,
  resolveNotesForPage,
  type NoteItem,
} from '@/modules/notes';

export const generateMetadata = () => pageMetadata('nav.notes');

export const dynamic = 'force-dynamic';
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function NotesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const rt = await resolveNotesForPage();
  if (!rt.ok) return <NotesFailure code={rt.error.code} />;
  const { ctx, service } = rt.value;
  const requested = AcademicYearId.safeParse(first(sp.yearId));
  const yearId = requested.success ? requested.data : await service.activeYearId();
  if (yearId === null) return <NotesFailure code="NO_ACTIVE_YEAR" />;
  const scopeParam = first(sp.scope);
  const scope = NOTE_SCOPES.find((s) => s === scopeParam) ?? 'mine';
  const list = await service.list(ctx, { academicYearId: yearId, scope, page: { limit: 50 } });
  if (!list.ok) return <NotesFailure code={list.error.code} />;
  const notes: NoteItem[] = list.value.items.map((v) => ({
    id: v.note.id,
    title: v.note.title,
    body: v.note.body,
    visibility: v.note.visibility,
    sharedWith: v.note.sharedWith ?? [],
    isOwner: v.isOwner,
    readOnly: v.readOnly,
  }));
  return <NotesList scope={scope} notes={notes} yearId={yearId} />;
}
