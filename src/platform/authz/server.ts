import 'server-only';
import { createServerSupabaseClient } from '../supabase/server-client';
import { createSupabaseAuthzDb } from '../supabase/authz-db';
import { createAuthorizationService, type AuthorizationServiceImpl } from './service';

/** Request-scoped authorization service over the user-scoped client (cookies). Create one per request. */
export async function getAuthorizationService(): Promise<AuthorizationServiceImpl> {
  return createAuthorizationService(createSupabaseAuthzDb(await createServerSupabaseClient()));
}
