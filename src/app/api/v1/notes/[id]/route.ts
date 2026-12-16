import { notesHandlers } from '@/modules/notes';
import { withApi } from '@/platform/http';

export const dynamic = 'force-dynamic';

export const GET = withApi(notesHandlers.getNote);
export const PATCH = withApi(notesHandlers.updateNote);
export const DELETE = withApi(notesHandlers.deleteNote);
