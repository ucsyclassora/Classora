import { pageMetadata } from '@/shared/i18n/page-title';
import { notFound } from 'next/navigation';
import { NoteId } from '@/shared/contracts';
import { AttachmentField, AttachmentList } from '@/modules/files';
import { NoteEditor, NotesFailure, resolveNotesForPage } from '@/modules/notes';
import { deleteNoteAction, setNoteSharesAction, updateNoteAction } from '../actions';

export const generateMetadata = () => pageMetadata('nav.notes');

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
      note={{
        id: n.id,
        title: n.title,
        body: n.body,
        visibility: n.visibility,
        sharedWith: n.sharedWith ?? [],
        isOwner: view.value.isOwner,
        readOnly: view.value.readOnly,
      }}
      archived={view.value.readOnly && view.value.isOwner}
      candidates={candidates}
      save={updateNoteAction.bind(null, id.data)}
      saveShares={setNoteSharesAction.bind(null, id.data)}
      remove={deleteNoteAction.bind(null, id.data)}
      attachments={
        view.value.isOwner && !view.value.readOnly ? (
          // A private note takes private files only; a shared or class note never takes private ones (spec R8).
          <AttachmentField
            key={n.visibility}
            target={{ targetType: 'note', targetId: id.data }}
            purpose="note_attachment"
            sharedTarget={n.visibility !== 'private'}
            allowedSharings={n.visibility === 'private' ? ['only_me'] : ['class']}
          />
        ) : (
          <AttachmentList target={{ targetType: 'note', targetId: id.data }} />
        )
      }
    />
  );
}
