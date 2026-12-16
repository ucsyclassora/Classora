import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import {
  appError,
  err,
  isPermissionKey,
  ok,
  type AppError,
  type PermissionKey,
  type Profile,
  type ProfileSummary,
  type Result,
  type UpdateOwnProfile,
  type UserId,
  UserId as UserIdSchema,
} from '@/shared/contracts';
import { decodeCursor, encodeCursor } from '../domain/cursor';
import type { AccountListQuery, DirectoryQuery } from '../domain/schemas';
import type { AccountPage, AccountRecord } from '../domain/types';
import type { IdentityRepository } from '../ports';
import {
  PROFILE_COLUMNS,
  ProfileRow,
  dbUnavailable,
  escapeLike,
  rowToAccount,
  rowToProfile,
} from './mapping';

const DirectoryRow = z.object({
  id: UserIdSchema,
  display_name: z.string(),
  avatar_file_id: z.string().nullable(),
});

/**
 * Supabase adapter over tables that EXIST in migrations 001–008 only:
 * `profiles`, `admin_permission_grants` and the `public.member_directory()` function.
 * Uses the USER-SCOPED client: RLS decides what each caller can read (own row; all rows with `accounts.view`).
 * NOT exercised against a live database in this delivery (no Supabase available) — see the handoff report.
 */
export function createSupabaseIdentityRepository(supabase: SupabaseClient): IdentityRepository {
  return {
    async getProfile(userId: UserId): Promise<Result<Profile | null, AppError>> {
      const { data, error } = await supabase
        .from('profiles')
        .select(PROFILE_COLUMNS)
        .eq('id', userId)
        .maybeSingle();
      if (error !== null) return err(dbUnavailable());
      if (data === null) return ok(null);
      const row = ProfileRow.safeParse(data);
      return row.success ? ok(rowToProfile(row.data)) : err(appError('INTERNAL', 'error.internal'));
    },

    async updateProfile(userId, patch: UpdateOwnProfile) {
      const columns: Record<string, string> = {};
      if (patch.displayName !== undefined) columns.display_name = patch.displayName;
      if (patch.preferredLocale !== undefined) columns.preferred_locale = patch.preferredLocale;
      if (patch.themePreference !== undefined) columns.theme_preference = patch.themePreference;
      const { data, error } = await supabase
        .from('profiles')
        .update(columns)
        .eq('id', userId)
        .select(PROFILE_COLUMNS)
        .single();
      if (error !== null)
        return err(
          error.code === 'PGRST116' ? appError('NOT_FOUND', 'resource.not_found') : dbUnavailable(),
        );
      const row = ProfileRow.safeParse(data);
      return row.success ? ok(rowToProfile(row.data)) : err(appError('INTERNAL', 'error.internal'));
    },

    async listAccounts(query: AccountListQuery): Promise<Result<AccountPage, AppError>> {
      const cursor = decodeCursor(query.cursor);
      if (cursor === null) {
        return err(
          appError('VALIDATION_FAILED', 'validation.failed', {
            details: [{ path: 'cursor', issue: 'invalid_cursor' }],
          }),
        );
      }
      let q = supabase
        .from('profiles')
        .select(PROFILE_COLUMNS)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(query.limit + 1);
      if (query.status !== undefined) q = q.eq('account_status', query.status);
      if (query.role !== undefined) q = q.eq('role', query.role);
      if (query.q !== undefined) q = q.ilike('display_name', `%${escapeLike(query.q)}%`);
      if (cursor !== undefined) {
        // `cursor` was validated to a strict timestamp + uuid shape by decodeCursor, so interpolation is safe here.
        q = q.or(
          `created_at.lt.${cursor.createdAt},and(created_at.eq.${cursor.createdAt},id.lt.${cursor.id})`,
        );
      }
      const { data, error } = await q;
      if (error !== null) return err(dbUnavailable());
      const rows = z.array(ProfileRow).safeParse(data);
      if (!rows.success) return err(appError('INTERNAL', 'error.internal'));
      const page = rows.data.slice(0, query.limit);
      const last = page[page.length - 1];
      return ok({
        items: page.map(rowToAccount),
        nextCursor:
          rows.data.length > query.limit && last !== undefined
            ? encodeCursor({ createdAt: last.created_at, id: last.id })
            : null,
      });
    },

    async getAccount(userId): Promise<Result<AccountRecord | null, AppError>> {
      const { data, error } = await supabase
        .from('profiles')
        .select(PROFILE_COLUMNS)
        .eq('id', userId)
        .maybeSingle();
      if (error !== null) return err(dbUnavailable());
      if (data === null) return ok(null);
      const row = ProfileRow.safeParse(data);
      return row.success ? ok(rowToAccount(row.data)) : err(appError('INTERNAL', 'error.internal'));
    },

    async listActiveAdminGrants(adminId): Promise<Result<PermissionKey[], AppError>> {
      const { data, error } = await supabase
        .from('admin_permission_grants')
        .select('permission_key')
        .eq('admin_user_id', adminId)
        .is('revoked_at', null);
      if (error !== null) return err(dbUnavailable());
      const rows = z.array(z.object({ permission_key: z.string() })).safeParse(data);
      if (!rows.success) return err(appError('INTERNAL', 'error.internal'));
      return ok(rows.data.map((r) => r.permission_key).filter(isPermissionKey));
    },

    async listDirectory(query: DirectoryQuery): Promise<Result<ProfileSummary[], AppError>> {
      const res = await supabase.rpc('member_directory');
      if (res.error !== null) return err(dbUnavailable());
      const rows = z.array(DirectoryRow).safeParse(res.data as unknown);
      if (!rows.success) return err(appError('INTERNAL', 'error.internal'));
      const needle = query.q?.toLowerCase();
      const items = rows.data
        .filter((r) => needle === undefined || r.display_name.toLowerCase().includes(needle))
        .sort((a, b) => a.display_name.localeCompare(b.display_name) || a.id.localeCompare(b.id))
        .slice(0, query.limit)
        .map((r) => ({ id: r.id, displayName: r.display_name, avatarUrl: null }));
      return ok(items);
    },
  };
}
