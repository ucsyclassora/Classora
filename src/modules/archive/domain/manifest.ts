import { sha256OfJson } from '@/modules/drive';

/** One Drive-backed file version in a backup. Contains NO file names (privacy) — ids and integrity data only. */
export interface ManifestEntry {
  readonly fileVersionId: string;
  readonly sourceSizeBytes: number;
  readonly sourceMd5: string | null;
  readonly backupSizeBytes: number;
  readonly backupMd5: string | null;
  /** Opaque, server-only pointer to the backup copy. */
  readonly backupRef: string;
}

export interface BackupManifest {
  readonly version: 1;
  readonly archiveRunId: string;
  readonly attempt: number;
  readonly entries: readonly ManifestEntry[];
}

/** Entries are sorted so the hash does not depend on enumeration order. */
export function buildManifest(args: {
  archiveRunId: string;
  attempt: number;
  entries: readonly ManifestEntry[];
}): BackupManifest {
  return {
    version: 1,
    archiveRunId: args.archiveRunId,
    attempt: args.attempt,
    entries: [...args.entries].sort((a, b) =>
      a.fileVersionId < b.fileVersionId ? -1 : a.fileVersionId > b.fileVersionId ? 1 : 0,
    ),
  };
}

export const manifestSha256 = (manifest: BackupManifest): Promise<string> => sha256OfJson(manifest);

export const manifestTotals = (m: BackupManifest): { fileCount: number; totalBytes: number } => ({
  fileCount: m.entries.length,
  totalBytes: m.entries.reduce((n, e) => n + e.backupSizeBytes, 0),
});
