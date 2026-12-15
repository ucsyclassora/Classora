import { notFound } from 'next/navigation';
import { NoteId } from '@/shared/contracts';
import { NoteEditor, NotesFailure, resolveNotesForPage } from '@/modules/notes';
import { deleteNoteAction, setNoteSharesAction, updateNoteAction } from '../actions';

export const dynamic = 'force-dynamic';

export default async function NotePage({ params }: { params: Promise<{ noteId: string }> }) {
  const id = NoteId.safeParse((await params).noteId);
  if (!id.success) notFound();
  const rt = await resolveNotesForPage();
  if (!rt.ok) return <NotesFailure code={rt.error.code} />;
  const { ctx, service } = rt.value;
  const view = await service.get(ctx, id.data);
  if (!view.ok) {
    if (view.error.code === 'NOT_FOUND') notFound();
    return <NotesFailure code={view.error.code} />;
  }
  const n = view.value.note;
  const candidates = view.value.isOwner ? await service.shareCandidates(ctx, n.academicYearId) : [];
  return (
    <NoteEditor
      note={{ id: n.id, title: n.title, body: n.body, visibility: n.visibility, sharedWith: n.sharedWith ?? [], isOwner: view.value.isOwner, readOnly: view.value.readOnly }}
      archived={view.value.readOnly && view.value.isOwner}
      candidates={candidates}
      save={updateNoteAction.bind(null, id.data)}
      saveShares={setNoteSharesAction.bind(null, id.data)}
      remove={deleteNoteAction.bind(null, id.data)}
    />
  );
}
