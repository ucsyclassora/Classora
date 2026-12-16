import type { BackupManifest } from './manifest';
import type { CheckResult } from '../types';

export interface SourceFileFact {
  readonly fileVersionId: string;
  readonly sizeBytes: number;
  readonly md5: string | null;
}

export interface VerificationInput {
  /** Manifest as stored when the Drive backup ran. */
  readonly manifest: BackupManifest;
  /** Hash stored on the completed `drive` backup run. */
  readonly storedManifestSha256: string;
  /** Hash recomputed NOW from the manifest content. */
  readonly recomputedManifestSha256: string;
  /** Live inventory of the frozen year's Drive-backed versions, read again at verification time. */
  readonly sourceInventory: readonly SourceFileFact[];
  /** What the backup destination reports for each backup ref (null = missing). */
  readonly backupFacts: ReadonlyMap<string, { sizeBytes: number; md5: string | null } | null>;
  /** Frozen-year live row counts vs counts recorded by the database export. */
  readonly liveRowCounts: Readonly<Record<string, number>>;
  readonly exportedRowCounts: Readonly<Record<string, number>>;
  /** Hash stored for the database export vs hash of the artifact re-read from the destination. */
  readonly storedDbSha256: string;
  readonly readBackDbSha256: string | null;
}

const check = (id: string, passed: boolean, detail: CheckResult['detail'] = {}): CheckResult => ({
  id,
  passed,
  detail,
});

/**
 * Pure verification: ALL checks must pass for `passed`. Nothing is inferred from "no error occurred".
 *  V1 completeness (manifest == live inventory), V2 per-file size + md5 against source and backup,
 *  V3 database row counts, V4 manifest hash integrity, V5 database artifact read-back hash.
 */
export function evaluateVerification(input: VerificationInput): {
  state: 'passed' | 'failed';
  checks: CheckResult[];
} {
  const manifestIds = new Set(input.manifest.entries.map((e) => e.fileVersionId));
  const sourceIds = new Set(input.sourceInventory.map((s) => s.fileVersionId));
  const missing = [...sourceIds].filter((id) => !manifestIds.has(id)).length;
  const extra = [...manifestIds].filter((id) => !sourceIds.has(id)).length;
  const duplicates = input.manifest.entries.length - manifestIds.size;

  const sourceById = new Map(input.sourceInventory.map((s) => [s.fileVersionId, s] as const));
  let sizeMismatch = 0;
  let md5Mismatch = 0;
  let backupMissing = 0;
  let unverifiable = 0;
  for (const e of input.manifest.entries) {
    const src = sourceById.get(e.fileVersionId);
    const bk = input.backupFacts.get(e.backupRef);
    if (bk === null || bk === undefined) {
      backupMissing += 1;
      continue;
    }
    if (src === undefined) continue; // counted as `extra`
    if (
      bk.sizeBytes !== src.sizeBytes ||
      e.backupSizeBytes !== src.sizeBytes ||
      e.sourceSizeBytes !== src.sizeBytes
    )
      sizeMismatch += 1;
    // md5 must be present on both sides and equal; a missing checksum is NOT a pass.
    if (src.md5 === null || bk.md5 === null) unverifiable += 1;
    else if (bk.md5 !== src.md5 || e.backupMd5 !== src.md5 || e.sourceMd5 !== src.md5)
      md5Mismatch += 1;
  }

  const tables = new Set([
    ...Object.keys(input.liveRowCounts),
    ...Object.keys(input.exportedRowCounts),
  ]);
  const countDiffs = [...tables].filter(
    (t) => input.liveRowCounts[t] !== input.exportedRowCounts[t],
  ).length;

  const checks: CheckResult[] = [
    check('V1_completeness', missing === 0 && extra === 0 && duplicates === 0, {
      missing,
      extra,
      duplicates,
      sourceFiles: sourceIds.size,
    }),
    check(
      'V2_file_integrity',
      backupMissing === 0 && sizeMismatch === 0 && md5Mismatch === 0 && unverifiable === 0,
      { backupMissing, sizeMismatch, md5Mismatch, unverifiable },
    ),
    check('V3_database_row_counts', countDiffs === 0 && tables.size > 0, {
      tables: tables.size,
      differing: countDiffs,
    }),
    check(
      'V4_manifest_hash',
      input.storedManifestSha256 === input.recomputedManifestSha256 &&
        input.storedManifestSha256 !== '',
      {},
    ),
    check(
      'V5_database_artifact_hash',
      input.readBackDbSha256 !== null &&
        input.readBackDbSha256 === input.storedDbSha256 &&
        input.storedDbSha256 !== '',
      {},
    ),
  ];
  return { state: checks.every((c) => c.passed) ? 'passed' : 'failed', checks };
}
