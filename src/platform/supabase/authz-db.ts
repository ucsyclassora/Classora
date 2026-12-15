import type { SupabaseClient } from '@supabase/supabase-js';
import { appError, err, ok, type AcademicYearId } from '@/shared/contracts';
import type { AuthzDb } from '../authz/service';

/**
 * Authorization data access over the USER-SCOPED client (RLS applies):
 *  - identity: `auth.getUser()` (verified with the Auth server, never decoded cookies alone),
 *  - context: `public.get_my_auth_context()` (role/status/permissions resolved by the database),
 *  - year status: `academic_years` (readable by approved users).
 * Role, status and permissions are NEVER read from JWT claims or user metadata.
 */
export function createSupabaseAuthzDb(supabase: SupabaseClient): AuthzDb {
  return {
    async getAuthenticatedUserId() {
      const { data, error } = await supabase.auth.getUser();
      if (error !== null || data.user === null)
        return err(appError('UNAUTHENTICATED', 'auth.unauthenticated'));
      return ok(data.user.id);
    },
    async loadAuthContextRow() {
      const res = await supabase.rpc('get_my_auth_context');
      if (res.error !== null) return err(appError('SERVICE_UNAVAILABLE', 'service.unavailable'));
      return ok(res.data as unknown);
    },
    async readYearStatus(year: AcademicYearId) {
      const { data, error } = await supabase
        .from('academic_years')
        .select('status')
        .eq('id', year)
        .maybeSingle();
      if (error !== null) return err(appError('SERVICE_UNAVAILABLE', 'service.unavailable'));
      const status = (data as { status?: unknown } | null)?.status;
      return ok(
        status === 'planned' || status === 'active' || status === 'archived' ? status : null,
      );
    },
  };
}
