import 'server-only';
import { headers } from 'next/headers';
import { getAuthorizationService } from '@/platform/authz/server';
import { getAuditService } from '@/platform/audit/server';
import { createServerSupabaseClient, getOps } from '@/platform/supabase/server';
import { createSupabaseClassroomRepository } from './adapters/supabase-classroom-repository';
import type { ClassroomRuntime } from './runtime-types';
import { createClassroomPort, createClassroomService } from './service';

async function syntheticRequest(): Promise<Request> {
  return new Request('http://classora.internal/', { headers: new Headers(await headers()) });
}

/** Per-request composition root for the classroom module (user-scoped Supabase client: RLS applies). */
export async function getClassroomRuntime(): Promise<ClassroomRuntime> {
  const repo = createSupabaseClassroomRepository(await createServerSupabaseClient());
  return {
    service: createClassroomService({ repo, ops: getOps(), audit: getAuditService() }),
    async authContext() {
      return (await getAuthorizationService()).getContext(await syntheticRequest());
    },
  };
}

/**
 * ClassroomPort for other modules (Members 3–5). Runs on the caller's user-scoped client, so facts about OTHER users
 * fail closed under RLS (see CONTRACT_PROPOSAL.md: privileged read functions are needed for cross-user checks).
 */
export async function getClassroomPort() {
  return createClassroomPort(createSupabaseClassroomRepository(await createServerSupabaseClient()));
}
