import 'server-only';
import { headers } from 'next/headers';
import {
  ok,
  type AppError,
  type AuthContext,
  type AuthorizationService,
  type Result,
} from '@/shared/contracts';
import { getAuthorizationService } from '@/platform/authz/server';
import { unavailable } from './domain/errors';
import type { LearningDeps } from './ports/deps';
import { createLearningServices, type LearningServices } from './services';

/**
 * Composition seam. Member 1 (composition root) registers ONE factory that builds request-scoped dependencies:
 * the user-scoped Supabase repositories (RLS applies), Member 2's ClassroomPort, Member 4's FilesPort, the audit
 * service and the event bus. Until a factory is registered the module answers SERVICE_UNAVAILABLE — it never
 * silently falls back to in-memory storage.
 */
export type LearningDepsFactory = (input: {
  readonly authz: AuthorizationService;
}) => LearningDeps | Promise<LearningDeps>;

const SLOT = Symbol.for('classora.learning.depsFactory');
type Holder = { [SLOT]?: LearningDepsFactory };

export function registerLearningDeps(factory: LearningDepsFactory): void {
  (globalThis as Holder)[SLOT] = factory;
}

export interface LearningRuntime {
  readonly ctx: AuthContext;
  readonly deps: LearningDeps;
  readonly services: LearningServices;
}

/** Authenticates FIRST (so anonymous callers get UNAUTHENTICATED, not a "not wired" message), then builds services. */
export async function resolveLearning(
  request: Request,
): Promise<Result<LearningRuntime, AppError>> {
  const authz = await getAuthorizationService();
  const ctx = await authz.getContext(request);
  if (!ctx.ok) return ctx;
  const factory = (globalThis as Holder)[SLOT];
  if (factory === undefined) return unavailable();
  const deps = await factory({ authz });
  return ok({ ctx: ctx.value, deps, services: createLearningServices(deps) });
}

/** Server Components / Server Actions: rebuild a Request carrying the incoming cookies and headers. */
export async function resolveLearningForPage(): Promise<Result<LearningRuntime, AppError>> {
  const incoming = await headers();
  return resolveLearning(
    new Request('http://classora.internal/', { headers: new Headers(incoming) }),
  );
}
