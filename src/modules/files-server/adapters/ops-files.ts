import 'server-only';
import { z } from 'zod';
import { FileId, FolderId } from '@/shared/contracts';
import { getServiceClient } from '@/platform/supabase/service-client';
import type { ShareTarget, StoredGrant } from '@/modules/files';
import {
  DriveObjectRow,
  FileRow,
  FilesStoreError,
  FolderRow,
  GrantRow,
  SessionRow,
  TargetRow,
  VersionRow,
  toDriveObject,
  toStoredFile,
  toStoredFolder,
  toStoredGrant,
  toStoredSession,
  toStoredVersion,
  type FilesServerOps,
} from './files-shared';

/**
 * Service-role half of the files module (IR-6: allow-listed `ops-*.ts` file). Every call is an `ops.files_*`
 * function from migration 0016, plus the approved-account lookup. Returned data is validated with zod and mapped;
 * errors carry only the function name and SQLSTATE (never rows, ciphertext or Drive ids).
 */
const rpc = async (fn: string, args: Record<string, unknown>): Promise<unknown> => {
  const res = await getServiceClient().schema('ops').rpc(fn, args);
  if (res.error !== null)
    throw new FilesStoreError(fn, res.error.code === '' ? null : res.error.code);
  return res.data as unknown;
};

const nullable = <T>(data: unknown, parse: (v: unknown) => T): T | null =>
  data === null || data === undefined ? null : parse(data);

const none = z.unknown();
const num = z.number().or(z.string().regex(/^\d+$/).transform(Number));
const iso = (v: string | null | undefined): string | null =>
  v === null || v === undefined ? null : v;

const targetArgs = (t: ShareTarget) => ({ p_kind: t.kind, p_id: t.id });
const grantPayload = (g: StoredGrant) => ({
  id: g.id,
  grantee_user_id: g.granteeUserId,
  access: g.access,
  granted_by: g.grantedBy,
  granted_at: g.grantedAt,
  expires_at: g.expiresAt,
});

export function createFilesServerOps(): FilesServerOps {
  return {
    // --- files -------------------------------------------------------------------------------------------------
    async insertFile(f) {
      none.parse(
        await rpc('files_insert_file', {
          p: {
            id: f.id,
            owner_id: f.ownerId,
            folder_id: f.folderId,
            academic_year_id: f.academicYearId,
            purpose: f.purpose,
            display_name: f.displayName,
            visibility: f.visibility,
            storage_target: f.storageTarget ?? 'owner_drive',
            created_at: f.createdAt,
            updated_at: f.updatedAt,
          },
        }),
      );
    },
    async getFile(id) {
      return nullable(await rpc('files_get_file', { p_id: id }), (d) =>
        toStoredFile(FileRow.parse(d)),
      );
    },
    async updateFile(id, patch) {
      const p: Record<string, unknown> = {};
      if ('displayName' in patch) p.display_name = patch.displayName;
      if ('folderId' in patch) p.folder_id = patch.folderId ?? null;
      if ('visibility' in patch) p.visibility = patch.visibility;
      if ('deletedAt' in patch) p.deleted_at = iso(patch.deletedAt);
      if ('deletedBy' in patch) p.deleted_by = patch.deletedBy ?? null;
      await rpc('files_update_file', { p_id: id, p_patch: p });
    },
    async countFilesInFolder(folderId) {
      return num.parse(await rpc('files_count_in_folder', { p_folder: folderId }));
    },
    // --- versions ----------------------------------------------------------------------------------------------
    async insertVersion(v) {
      none.parse(
        await rpc('files_insert_version', {
          p: {
            id: v.id,
            file_id: v.fileId,
            version_no: v.versionNo,
            mime_type: v.mimeType,
            size_bytes: v.sizeBytes,
            upload_state: v.uploadState,
            created_by: v.createdBy,
            created_at: v.createdAt,
          },
        }),
      );
    },
    async getVersion(id) {
      return nullable(await rpc('files_get_version', { p_id: id }), (d) =>
        toStoredVersion(VersionRow.parse(d)),
      );
    },
    async listVersions(fileId) {
      const rows = z.array(VersionRow).parse(await rpc('files_list_versions', { p_file: fileId }));
      return rows.map(toStoredVersion);
    },
    async updateVersion(id, patch) {
      const p: Record<string, unknown> = {};
      if ('uploadState' in patch) p.upload_state = patch.uploadState;
      if ('mimeType' in patch) p.mime_type = patch.mimeType;
      if ('sizeBytes' in patch) p.size_bytes = patch.sizeBytes;
      await rpc('files_update_version', { p_id: id, p_patch: p });
    },
    async getDriveObject(versionId) {
      return nullable(await rpc('files_get_drive_object', { p_version: versionId }), (d) =>
        toDriveObject(DriveObjectRow.parse(d)),
      );
    },
    async sumCompleteBytes(userId) {
      return num.parse(await rpc('files_sum_complete_bytes', { p_user: userId }));
    },
    async commitVerifiedUpload(a) {
      await rpc('files_commit_verified_upload', {
        p: {
          version_id: a.versionId,
          session_id: a.sessionId,
          detected_mime_type: a.detectedMimeType,
          size_bytes: a.sizeBytes,
          drive_file_id: a.driveObject.driveFileId,
          drive_md5: a.driveObject.driveMd5,
          drive_size_bytes: a.driveObject.driveSizeBytes,
          verified_at: a.driveObject.verifiedAt,
          updated_at: a.updatedAt,
        },
      });
    },
    // --- upload sessions ---------------------------------------------------------------------------------------
    async insertSession(s) {
      none.parse(
        await rpc('files_insert_session', {
          p: {
            id: s.id,
            file_version_id: s.fileVersionId,
            file_id: s.fileId,
            created_by: s.createdBy,
            session_uri_ciphertext: s.sessionUriCiphertext,
            key_id: s.keyId,
            expected_size_bytes: s.expectedSizeBytes,
            expected_mime_type: s.expectedMimeType,
            state: s.state,
            expires_at: s.expiresAt,
            created_at: s.createdAt,
          },
        }),
      );
    },
    async getSession(id) {
      return nullable(await rpc('files_get_session', { p_id: id }), (d) =>
        toStoredSession(SessionRow.parse(d)),
      );
    },
    async findOpenSessionForVersion(versionId) {
      return nullable(await rpc('files_find_open_session', { p_version: versionId }), (d) =>
        toStoredSession(SessionRow.parse(d)),
      );
    },
    async setSessionState(id, state) {
      await rpc('files_set_session_state', { p_id: id, p_state: state });
    },
    async countOpenSessions(userId, now) {
      return num.parse(await rpc('files_count_open_sessions', { p_user: userId, p_now: now }));
    },
    async listExpiredOpenSessions(now, limit) {
      const rows = z
        .array(SessionRow)
        .parse(await rpc('files_list_expired_sessions', { p_now: now, p_limit: limit }));
      return rows.map(toStoredSession);
    },
    // --- folders -----------------------------------------------------------------------------------------------
    async insertFolder(f) {
      none.parse(
        await rpc('files_insert_folder', {
          p: {
            id: f.id,
            parent_id: f.parentId,
            academic_year_id: f.academicYearId,
            owner_id: f.ownerId,
            name: f.name,
            visibility: f.visibility,
            inherit_permissions: f.inheritPermissions,
            created_at: f.createdAt,
          },
        }),
      );
    },
    async getFolder(id) {
      return nullable(await rpc('files_get_folder', { p_id: id }), (d) =>
        toStoredFolder(FolderRow.parse(d)),
      );
    },
    async listChildren(parentId) {
      const rows = z
        .array(FolderRow)
        .parse(await rpc('files_list_children', { p_parent: parentId }));
      return rows.map(toStoredFolder);
    },
    async updateFolder(id, patch) {
      const p: Record<string, unknown> = {};
      if ('name' in patch) p.name = patch.name;
      if ('parentId' in patch) p.parent_id = patch.parentId ?? null;
      if ('visibility' in patch) p.visibility = patch.visibility;
      if ('inheritPermissions' in patch) p.inherit_permissions = patch.inheritPermissions;
      if ('deletedAt' in patch) p.deleted_at = iso(patch.deletedAt);
      await rpc('files_update_folder', { p_id: id, p_patch: p });
    },
    async siblingNameExists(a) {
      return z.boolean().parse(
        await rpc('files_sibling_name_exists', {
          p_parent: a.parentId,
          p_year: a.academicYearId,
          p_name: a.name,
          p_exclude: a.excludeId ?? null,
        }),
      );
    },
    // --- shares ------------------------------------------------------------------------------------------------
    async listActiveGrants(target, now) {
      const rows = z
        .array(GrantRow)
        .parse(await rpc('files_list_active_grants', { ...targetArgs(target), p_now: now }));
      return rows.map(toStoredGrant);
    },
    async getActiveGrant(target, userId, now) {
      return nullable(
        await rpc('files_get_active_grant', { ...targetArgs(target), p_user: userId, p_now: now }),
        (d) => toStoredGrant(GrantRow.parse(d)),
      );
    },
    async listGrantedTargets(userId, now) {
      const rows = z
        .array(TargetRow)
        .parse(await rpc('files_list_granted_targets', { p_user: userId, p_now: now }));
      return rows.map((r): ShareTarget =>
        r.kind === 'file'
          ? { kind: 'file', id: FileId.parse(r.id) }
          : { kind: 'folder', id: FolderId.parse(r.id) },
      );
    },
    async replaceGrants(target, next, revokedAt) {
      return z.object({ added: z.number().int(), revoked: z.number().int() }).parse(
        await rpc('files_replace_grants', {
          ...targetArgs(target),
          p_next: next.map(grantPayload),
          p_revoked_at: revokedAt,
        }),
      );
    },
    // --- directory ---------------------------------------------------------------------------------------------
    async getAccountStatus(userId) {
      const res = await getServiceClient()
        .from('profiles')
        .select('account_status,anonymized_at')
        .eq('id', userId)
        .maybeSingle();
      if (res.error !== null)
        throw new FilesStoreError('profiles_status', res.error.code === '' ? null : res.error.code);
      const row = z
        .object({
          account_status: z.enum(['pending', 'approved', 'rejected', 'suspended', 'disabled']),
          anonymized_at: z.string().nullable(),
        })
        .nullable()
        .parse(res.data);
      // An anonymised account can no longer be a share target.
      return row === null || row.anonymized_at !== null ? null : row.account_status;
    },
  };
}
