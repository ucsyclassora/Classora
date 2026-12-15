import type { CheckResult } from '../types';

/** What a restore into a SCRATCH target observed. Produced by the `RestoreExecutor` port. */
export interface RestoreEvidence {
  readonly restoredRowCounts: Readonly<Record<string, number>>;
  /** Foreign-key / uniqueness / check violations found after the restore (must be 0). */
  readonly integrityViolations: number;
  /** Random file samples re-hashed from the restored backup copies. */
  readonly sampledFiles: readonly { readonly fileVersionId: string; readonly matches: boolean }[];
  /** Archive-access probes run against the restored data. */
  readonly probes: {
    readonly historicalMemberCanRead: boolean;
    readonly nonMemberDenied: boolean;
    readonly writesBlocked: boolean;
  };
  /** The scratch target was wiped (or destroyed) afterwards. */
  readonly scratchWiped: boolean;
}

const check = (id: string, passed: boolean, detail: CheckResult['detail'] = {}): CheckResult => ({
  id,
  passed,
  detail,
});

/** Pure evaluation; `passed` requires every check. Absent/empty evidence fails (never "no news is good news"). */
export function evaluateRestore(args: {
  evidence: RestoreEvidence;
  expectedRowCounts: Readonly<Record<string, number>>;
  minSampleSize: number;
}): { state: 'passed' | 'failed'; checks: CheckResult[] } {
  const { evidence, expectedRowCounts } = args;
  const tables = new Set([
    ...Object.keys(expectedRowCounts),
    ...Object.keys(evidence.restoredRowCounts),
  ]);
  const differing = [...tables].filter(
    (t) => expectedRowCounts[t] !== evidence.restoredRowCounts[t],
  ).length;
  const badSamples = evidence.sampledFiles.filter((s) => !s.matches).length;
  const p = evidence.probes;
  const checks: CheckResult[] = [
    check('R3_row_counts', tables.size > 0 && differing === 0, { tables: tables.size, differing }),
    check('R4_integrity', evidence.integrityViolations === 0, {
      violations: evidence.integrityViolations,
    }),
    check(
      'R5_file_samples',
      evidence.sampledFiles.length >= args.minSampleSize && badSamples === 0,
      { sampled: evidence.sampledFiles.length, bad: badSamples, required: args.minSampleSize },
    ),
    check('R6_archive_access_probes', p.historicalMemberCanRead && p.nonMemberDenied, {}),
    check('R7_read_only', p.writesBlocked, {}),
    check('R9_scratch_wiped', evidence.scratchWiped, {}),
  ];
  return { state: checks.every((c) => c.passed) ? 'passed' : 'failed', checks };
}
