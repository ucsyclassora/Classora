import {
  MAX_ATTACHMENTS_PER_TARGET,
  appError,
  err,
  ok,
  type AppError,
  type AttachmentId,
  type AttachmentView,
  type AuthContext,
  type AuthorizationService,
  type FileId,
  type FilesPort,
  type NoteId,
  type Result,
} from '@/shared/contracts';
import type { NoteAttachmentStore } from '../ports';
import type { NoteService } from './notes';

export interface NoteAttachmentService {
  list(ctx: AuthContext, noteId: NoteId): Promise<Result<AttachmentView[], AppError>>;
  attach(ctx: AuthContext, noteId: NoteId, fileId: FileId): Promise<Result<void, AppError>>;
  /** NOT_FOUND when the id is not an active note attachment the caller can see. */
  detach(ctx: AuthContext, attachmentId: AttachmentId): Promise<Result<void, AppError>>;
}

const notAllowed = (issue: string): Result<never, AppError> =>
  err(
    appError('ATTACHMENT_NOT_ALLOWED', 'validation.failed', {
      details: [{ path: 'fileId', issue }],
    }),
  );

export function createNoteAttachmentService(deps: {
  readonly notes: Pick<NoteService, 'get'>;
  readonly store: NoteAttachmentStore;
  readonly files: FilesPort;
  readonly authz: Pick<AuthorizationService, 'assertYearWritable'>;
}): NoteAttachmentService {
  /** Owner-only, writable-year gate shared by attach and detach. */
  async function ownedWritable(ctx: AuthContext, noteId: NoteId) {
    const view = await deps.notes.get(ctx, noteId);
    if (!view.ok) return view;
    if (!view.value.isOwner) return err(appError('FORBIDDEN', 'auth.forbidden'));
    const writable = await deps.authz.assertYearWritable(view.value.note.academicYearId);
    return writable.ok ? ok(view.value.note) : writable;
  }

  return {
    async list(ctx, noteId) {
      const view = await deps.notes.get(ctx, noteId);
      if (!view.ok) return view;
      const out: AttachmentView[] = [];
      for (const link of await deps.store.listActive(noteId)) {
        // The files module decides again: a deleted or private file is simply not listed for this viewer.
        const file = await deps.files.describe(ctx, link.fileId);
        if (!file.ok) continue;
        out.push({
          id: link.id,
          fileId: link.fileId,
          targetType: 'note',
          targetId: noteId,
          academicYearId: link.academicYearId,
          attachedBy: link.attachedBy,
          attachedAt: link.attachedAt,
          displayName: file.value.displayName,
          mimeType: file.value.mimeType,
          sizeBytes: file.value.sizeBytes,
          downloadPath: `/api/v1/files/${link.fileId}/download`,
          canDetach: view.value.isOwner && !view.value.readOnly,
        });
      }
      return ok(out);
    },

    async attach(ctx, noteId, fileId) {
      const note = await ownedWritable(ctx, noteId);
      if (!note.ok) return note;
      const attachable = await deps.files.assertAttachable(ctx, fileId, 'note_attachment');
      if (!attachable.ok) return attachable;
      const file = await deps.files.describe(ctx, fileId);
      if (!file.ok) return file;
      if (note.value.visibility !== 'private' && file.value.visibility === 'private') {
        return notAllowed('private_file_on_shared_note');
      }
      const active = await deps.store.listActive(noteId);
      if (active.some((a) => a.fileId === fileId)) return ok(undefined); // replay of the same attach
      if (active.length >= MAX_ATTACHMENTS_PER_TARGET) return notAllowed('too_many_attachments');
      const inserted = await deps.store.insert({
        noteId,
        academicYearId: note.value.academicYearId,
        fileId,
      });
      return inserted === 'rejected' ? notAllowed('rejected') : ok(undefined);
    },

    async detach(ctx, attachmentId) {
      const link = await deps.store.findActive(attachmentId);
      if (link === null) return err(appError('NOT_FOUND', 'resource.not_found'));
      const note = await ownedWritable(ctx, link.noteId);
      if (!note.ok) return note;
      return (await deps.store.remove(attachmentId))
        ? ok(undefined)
        : err(appError('NOT_FOUND', 'resource.not_found'));
    },
  };
}
