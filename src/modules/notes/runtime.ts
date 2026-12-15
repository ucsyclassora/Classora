import 'server-only';
import { headers } from 'next/headers';
import {
  appError,
  err,
  ok,
  type AppError,
  type AuthContext,
  type AuthorizationService,
  type Result,
} from '@/shared/contracts';
import { getAuthorizationService } from '@/platform/authz/server';
import type { NoteDeps } from './ports';
import { createNoteService, type NoteService } from './services/notes';

/** Same seam as learning: Member 1 registers a request-scoped factory; until then SERVICE_UNAVAILABLE (no fallback storage). */
export type NotesDepsFactory = (input: {
  readonly authz: AuthorizationService;
}) => NoteDeps | Promise<NoteDeps>;
const SLOT = Symbol.for('classora.notes.depsFactory');
type Holder = { [SLOT]?: NotesDepsFactory };

export function registerNotesDeps(factory: NotesDepsFactory): void {
  (globalThis as Holder)[SLOT] = factory;
}

export interface NotesRuntime {
  readonly ctx: AuthContext;
  readonly service: NoteService;
}

export async function resolveNotes(request: Request): Promise<Result<NotesRuntime, AppError>> {
  const authz = await getAuthorizationService();
  const ctx = await authz.getContext(request);
  if (!ctx.ok) return ctx;
  const factory = (globalThis as Holder)[SLOT];
  if (factory === undefined) {
    return err(
      appError('SERVICE_UNAVAILABLE', 'notes.error.persistence_not_wired', {
        details: [{ path: '(root)', issue: 'persistence_not_wired' }],
      }),
    );
  }
  return ok({ ctx: ctx.value, service: createNoteService(await factory({ authz })) });
}

export async function resolveNotesForPage(): Promise<Result<NotesRuntime, AppError>> {
  return resolveNotes(
    new Request('http://classora.internal/', { headers: new Headers(await headers()) }),
  );
}
