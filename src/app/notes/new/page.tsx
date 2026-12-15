import { AcademicYearId } from '@/shared/contracts';
import { NoteEditor, NotesFailure, resolveNotesForPage } from '@/modules/notes';
import { createNoteAction } from '../actions';

export const dynamic = 'force-dynamic';
const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export default async function NewNotePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const sp = await searchParams;
  const rt = await resolveNotesForPage();
  if (!rt.ok) return <NotesFailure code={rt.error.code} />;
  const requested = AcademicYearId.safeParse(first(sp.yearId));
  const yearId = requested.success ? requested.data : await rt.value.service.activeYearId();
  if (yearId === null) return <NotesFailure code="NOT_FOUND" />;
  return <NoteEditor note={null} archived={false} candidates={[]} save={createNoteAction.bind(null, yearId)} />;
}
