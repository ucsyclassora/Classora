/** PUBLIC API of the notes module. `src/app` and other modules import only from here (`@/modules/notes`). */
export * from './contracts/schemas';
export { createNoteService } from './services/notes';
export type { NoteService, NoteView } from './services/notes';
export type {
  MemberDirectoryPort,
  NoteDeps,
  NoteRecord,
  NoteRepository,
  NoteScope,
  NoteSubjectLookup,
  Page,
} from './ports';
export { notesHandlers } from './http/handlers';
export { registerNotesDeps, resolveNotes, resolveNotesForPage } from './runtime';
export type { NotesDepsFactory, NotesRuntime } from './runtime';
export { createNoteAttachmentService, type NoteAttachmentService } from './services/attachments';
export type { NoteAttachmentRecord, NoteAttachmentStore } from './ports';
// Composition root: importing this index registers the Supabase adapters once per process.
export {
  noteAttachmentResolver,
  resolveNoteAttachments,
  type NoteAttachmentRuntime,
} from './server';
export { NoteEditor, NotesFailure, NotesList } from './ui/NotesViews';
export type { NoteActionResult, NoteFormValues, NoteItem } from './ui/NotesViews';
