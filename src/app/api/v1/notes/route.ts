import { notesHandlers } from '@/modules/notes';
import { withApi } from '@/platform/http';

export const dynamic = 'force-dynamic';

export const GET = withApi(notesHandlers.listNotes);
export const POST = withApi(notesHandlers.createNote);
