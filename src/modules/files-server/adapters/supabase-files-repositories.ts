import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import type {
  FileListFilter,
  FilesRepositories,
  FolderStore,
  StoredFile,
  StoredFolder,
} from '@/modules/files';
import {
  FILE_COLUMNS,
  FOLDER_COLUMNS,
  FileRow,
  FilesStoreError,
  FolderRow,
  toStoredFile,
  toStoredFolder,
  type FilesServerOps,
} from './files-shared';

/**
 * `FilesRepositories` over Supabase. Candidate LISTS use the caller's user-scoped client (RLS narrows them; the service
 * still filters every row through the access policy). Everything else — id-addressed lookups the policy needs before it can
 * decide, and all writes — goes through the service-role ops (migration 0016). Keyset paging uses TWO plain filters
 * (`created_at < c` and `created_at = c AND id < i`), never PostgREST `.or()` with timestamps.
 */
type Page<T> = { data: T[] | null; error: { code: string } | null };

export function createSupabaseFilesRepositories(
  supabase: SupabaseClient,
  ops: FilesServerOps,
): FilesRepositories {
  const fail = (fn: string, error: { code: string }): never => {
    throw new FilesStoreError(fn, error.code === '' ? null : error.code);
  };

  /** Applies the non-cursor filters; the builder type is deliberately loose (PostgREST builders are structural). */
  const baseFileQuery = (f: FileListFilter) => {
    let q = supabase.from('files').select(FILE_COLUMNS).is('deleted_at', null);
    if (f.ownerId !== undefined) q = q.eq('owner_id', f.ownerId);
    if (f.folderId !== undefined)
      q = f.folderId === null ? q.is('folder_id', null) : q.eq('folder_id', f.folderId);
    if (f.academicYearId !== undefined) q = q.eq('academic_year_id', f.academicYearId);
    if (f.purpose !== undefined) q = q.eq('purpose', f.purpose);
    return q
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(f.limit);
  };

  const rows = async (q: PromiseLike<Page<unknown>>, fn: string): Promise<unknown[]> => {
    const res = await q;
    if (res.error !== null) return fail(fn, res.error);
    return res.data ?? [];
  };

  const files = {
    ...stripList(ops),
    async listFiles(filter: FileListFilter): Promise<StoredFile[]> {
      if (filter.limit <= 0) return [];
      const parse = (data: unknown[]): StoredFile[] =>
        z.array(FileRow).parse(data).map(toStoredFile);
      if (filter.before === undefined)
        return parse(await rows(baseFileQuery(filter), 'list_files'));
      const { createdAt, id } = filter.before;
      const [sameInstant, older] = await Promise.all([
        rows(baseFileQuery(filter).eq('created_at', createdAt).lt('id', id), 'list_files'),
        rows(baseFileQuery(filter).lt('created_at', createdAt), 'list_files'),
      ]);
      // Rows sharing the cursor's timestamp (smaller id) sort before strictly older rows.
      return [...parse(sameInstant), ...parse(older)].slice(0, filter.limit);
    },
  };

  const folders: FolderStore = {
    ...stripFolderList(ops),
    async listFolders({ parentId, academicYearId, limit }): Promise<StoredFolder[]> {
      if (limit <= 0) return [];
      let q = supabase.from('folders').select(FOLDER_COLUMNS).is('deleted_at', null);
      q = parentId === null ? q.is('parent_id', null) : q.eq('parent_id', parentId);
      if (academicYearId !== undefined) q = q.eq('academic_year_id', academicYearId);
      const data = await rows(
        q.order('created_at', { ascending: true }).order('id', { ascending: true }).limit(limit),
        'list_folders',
      );
      return z.array(FolderRow).parse(data).map(toStoredFolder);
    },
  };

  return { files, uploads: ops, folders, shares: ops };
}

/** `ops` minus the list methods the user-scoped client replaces (keeps the object free of extra members). */
function stripList(ops: FilesServerOps) {
  return {
    insertFile: ops.insertFile.bind(ops),
    getFile: ops.getFile.bind(ops),
    updateFile: ops.updateFile.bind(ops),
    countFilesInFolder: ops.countFilesInFolder.bind(ops),
    insertVersion: ops.insertVersion.bind(ops),
    getVersion: ops.getVersion.bind(ops),
    listVersions: ops.listVersions.bind(ops),
    updateVersion: ops.updateVersion.bind(ops),
    getDriveObject: ops.getDriveObject.bind(ops),
    sumCompleteBytes: ops.sumCompleteBytes.bind(ops),
    commitVerifiedUpload: ops.commitVerifiedUpload.bind(ops),
  };
}
function stripFolderList(ops: FilesServerOps) {
  return {
    insertFolder: ops.insertFolder.bind(ops),
    getFolder: ops.getFolder.bind(ops),
    listChildren: ops.listChildren.bind(ops),
    updateFolder: ops.updateFolder.bind(ops),
    siblingNameExists: ops.siblingNameExists.bind(ops),
  };
}
