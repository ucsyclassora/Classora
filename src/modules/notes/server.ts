import 'server-only';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  appError,
  err,
  ok,
  type AppError,
  type AuthContext,
  type ClassroomPort,
  type FileReferenceResolver,
  type Result,
  type Subject,
} from '@/shared/contracts';
import { getAuditService } from '@/platform/audit/server';
import { getAuthorizationService } from '@/platform/authz/server';
import { createServerSupabaseClient } from '@/platform/supabase/server';
import { getClassroomPort } from '@/modules/classroom';
import { getFilesPort } from '@/modules/files-server';
import { createNotesServerOps } from './adapters/ops-notes';
import { createSupabaseNoteAttachmentStore } from './adapters/supabase-note-attachments';
import { createSupabaseNoteRepository } from './adapters/supabase-note-repository';
import type { NoteDeps } from './ports';
import { registerNotesDeps, resolveNotes, type NotesDepsFactory } from './runtime';
import { createNoteAttachmentService, type NoteAttachmentService } from './services/attachments';

const Candidate = z.object({ id: z.string().uuid(), display_name: z.string() });

/**
 * Member picker + cross-user membership facts. Classroom RLS hides other users' memberships, so both come from
 * `public.notes_share_candidates` (0019), which only answers a current member of the active year.
 */
export function createShareDirectory(db: SupabaseClient, base: ClassroomPort) {
  const cache = new Map<string, Promise<readonly { id: string; label: string }[]>>();
  const load = (year: string) => {
    let hit = cache.get(year);
    if (hit === undefined) {
      hit = (async () => {
        const res = await db.rpc('notes_share_candidates', { p_year: year });
        if (res.error !== null) throw new Error('notes: share candidates failed');
        return z
          .array(Candidate)
          .parse(res.data as unknown)
          .map((c) => ({ id: c.id, label: c.display_name }));
      })();
      cache.set(year, hit);
    }
    return hit;
  };
  const classroom: ClassroomPort = {
    ...base,
    isCurrentMember: async (user, year) =>
      (await base.isCurrentMember(user, year)) || (await load(year)).some((m) => m.id === user),
  };
  return {
    classroom,
    directory: {
      listMembers: async (year) => (await load(year)) as { id: never; label: string }[],
    } satisfies NonNullable<NoteDeps['directory']>,
  };
}

const SubjectRow = z.object({
  id: z.string().uuid(),
  academic_year_id: z.string().uuid(),
  name: z.string(),
});

const factory: NotesDepsFactory = async ({ authz }) => {
  const db = await createServerSupabaseClient();
  const { classroom, directory } = createShareDirectory(db, await getClassroomPort());
  return {
    notes: createSupabaseNoteRepository(db),
    classroom,
    directory,
    subjects: {
      async getSubject(id) {
        const res = await db
          .from('subjects')
          .select('id,academic_year_id,name')
          .eq('id', id)
          .limit(1);
        if (res.error !== null) throw new Error('notes: subject read failed');
        const row = (res.data as unknown[])[0];
        if (row === undefined) return null;
        const s = SubjectRow.parse(row);
        return { id: s.id, academicYearId: s.academic_year_id, name: s.name } as Subject;
      },
    },
    authz,
    audit: getAuditService(),
    now: () => new Date(),
    newId: () => randomUUID(),
  };
};

declare global {
  var __classoraNotesRegistered: boolean | undefined;
}

/** Once per process, when the module index is first imported (same pattern as learning). */
if (globalThis.__classoraNotesRegistered !== true) {
  registerNotesDeps(factory);
  globalThis.__classoraNotesRegistered = true;
}

export interface NoteAttachmentRuntime {
  readonly ctx: AuthContext;
  readonly attachments: NoteAttachmentService;
}

/** Composition for `/api/v1/attachments` (target type `note`). */
export async function resolveNoteAttachments(
  request: Request,
): Promise<Result<NoteAttachmentRuntime, AppError>> {
  const rt = await resolveNotes(request);
  if (!rt.ok)
    return err(
      rt.error.code === 'SERVICE_UNAVAILABLE'
        ? appError('SERVICE_UNAVAILABLE', 'service.unavailable')
        : rt.error,
    );
  return ok({
    ctx: rt.value.ctx,
    attachments: createNoteAttachmentService({
      notes: rt.value.service,
      store: createSupabaseNoteAttachmentStore(await createServerSupabaseClient()),
      files: await getFilesPort(),
      authz: await getAuthorizationService(),
    }),
  });
}

/** Lets `files` authorise a download through a note (registered once by the composition root). */
export const noteAttachmentResolver: FileReferenceResolver = {
  referenceType: 'note_attachment',
  canReadViaReference: (user, file) => createNotesServerOps().canReadFile(user, file),
};
