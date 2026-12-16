import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { FileId, UserId } from '@/shared/contracts';
import { getServiceClient } from '@/platform/supabase/service-client';

/** Service-role half of notes (IR-6): one read-only reference check (migration 0022). Never reads note content. */
export function createNotesServerOps(client: () => SupabaseClient = getServiceClient) {
  return {
    async canReadFile(user: UserId, file: FileId): Promise<boolean> {
      const res = await client()
        .schema('ops')
        .rpc('notes_file_readable', { p_user: user, p_file: file });
      if (res.error !== null) throw new Error('notes: notes_file_readable failed');
      return (res.data as unknown) === true;
    },
  };
}
export type NotesServerOps = ReturnType<typeof createNotesServerOps>;
