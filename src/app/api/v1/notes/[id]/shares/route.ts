import { notesHandlers } from '@/modules/notes';
import { withApi } from '@/platform/http';

export const dynamic = 'force-dynamic';

export const PUT = withApi(notesHandlers.putNoteShares);
