import { describe, expect, it } from 'vitest';
import type { ArchiveRetention, DeletionApproval } from '../types';
import {
  assertApprovalExecutable,
  assertDeletionEligible,
  confirmationMatches,
  confirmationPhrase,
} from './deletion';
import { buildManifest, manifestSha256, type ManifestEntry } from './manifest';
import { evaluateRestore, type RestoreEvidence } from './restore';
import { addCalendarMonthsUtc, computeRetentionWindow, isRetentionElapsed } from './retention';
import { ARCHIVE_TRANSITIONS, canTransitionRun } from './states';
import { evaluateVerification, type VerificationInput } from './verification';
import { ARCHIVE_RUN_STATES } from '../types';

const d = (s: string): Date => new Date(s);

describe('retention clock', () => {
  it('adds calendar months in UTC with end-of-month clamping and keeps the time of day', () => {
    expect(addCalendarMonthsUtc(d('2027-01-15T10:20:30.000Z'), 2).toISOString()).toBe(
      '2027-03-15T10:20:30.000Z',
    );
    expect(addCalendarMonthsUtc(d('2026-12-31T23:59:59.000Z'), 2).toISOString()).toBe(
      '2027-02-28T23:59:59.000Z',
    );
    expect(addCalendarMonthsUtc(d('2027-12-31T00:00:00.000Z'), 2).toISOString()).toBe(
      '2028-02-29T00:00:00.000Z',
    ); // leap year
    expect(addCalendarMonthsUtc(d('2027-11-30T00:00:00.000Z'), 3).toISOString()).toBe(
      '2028-02-29T00:00:00.000Z',
    );
    expect(addCalendarMonthsUtc(d('2027-05-31T00:00:00.000Z'), 1).toISOString()).toBe(
      '2027-06-30T00:00:00.000Z',
    );
    expect(addCalendarMonthsUtc(d('2027-10-31T00:00:00.000Z'), 14).toISOString()).toBe(
      '2028-12-31T00:00:00.000Z',
    );
  });
  it('starts when BOTH checks passed (the later one) and ends two months after', () => {
    const w = computeRetentionWindow({
      verifiedAt: d('2027-07-01T10:00:00Z'),
      testedAt: d('2027-07-03T09:00:00Z'),
      months: 2,
    });
    expect(w.startedAt.toISOString()).toBe('2027-07-03T09:00:00.000Z');
    expect(w.expiresAt.toISOString()).toBe('2027-09-03T09:00:00.000Z');
    const swapped = computeRetentionWindow({
      verifiedAt: d('2027-07-05T00:00:00Z'),
      testedAt: d('2027-07-03T09:00:00Z'),
      months: 2,
    });
    expect(swapped.startedAt.toISOString()).toBe('2027-07-05T00:00:00.000Z');
  });
  it('decides elapsed from the clock, never a stored label; holds always block', () => {
    const r = (state: ArchiveRetention['state'], expiresAt: string) => ({ state, expiresAt });
    expect(
      isRetentionElapsed(r('running', '2027-09-03T09:00:00.000Z'), d('2027-09-03T08:59:59Z')),
    ).toBe(false);
    expect(
      isRetentionElapsed(r('running', '2027-09-03T09:00:00.000Z'), d('2027-09-03T09:00:00Z')),
    ).toBe(true);
    expect(
      isRetentionElapsed(r('expired', '2099-01-01T00:00:00.000Z'), d('2027-09-03T09:00:00Z')),
    ).toBe(false); // premature label
    expect(
      isRetentionElapsed(r('held', '2020-01-01T00:00:00.000Z'), d('2027-09-03T09:00:00Z')),
    ).toBe(false);
    expect(
      isRetentionElapsed(r('closed', '2020-01-01T00:00:00.000Z'), d('2027-09-03T09:00:00Z')),
    ).toBe(false);
  });
});

describe('state machine', () => {
  it('only allows the documented transitions; deleted is terminal; failed can only retry the backup', () => {
    expect(canTransitionRun('frozen', 'backing_up')).toBe(true);
    expect(canTransitionRun('frozen', 'deleted')).toBe(false);
    expect(canTransitionRun('verifying', 'retention_running')).toBe(false); // cannot skip the restore test
    expect(canTransitionRun('retention_running', 'failed')).toBe(false);
    expect(canTransitionRun('retention_running', 'deletion_approved')).toBe(false); // cannot skip `expired`
    expect(canTransitionRun('retention_expired', 'deleted')).toBe(false); // cannot skip approval
    expect(ARCHIVE_TRANSITIONS.deleted).toEqual([]);
    expect(ARCHIVE_TRANSITIONS.failed).toEqual(['backing_up']);
    for (const s of ARCHIVE_RUN_STATES) expect(ARCHIVE_TRANSITIONS[s]).toBeDefined();
  });
});

const entry = (id: string, over: Partial<ManifestEntry> = {}): ManifestEntry => ({
  fileVersionId: id,
  sourceSizeBytes: 10,
  sourceMd5: 'aa',
  backupSizeBytes: 10,
  backupMd5: 'aa',
  backupRef: `bk-${id}`,
  ...over,
});

describe('manifest', () => {
  it('hash is independent of entry order and changes with any content change', async () => {
    const a = buildManifest({ archiveRunId: 'r', attempt: 1, entries: [entry('b'), entry('a')] });
    const b = buildManifest({ archiveRunId: 'r', attempt: 1, entries: [entry('a'), entry('b')] });
    expect(await manifestSha256(a)).toBe(await manifestSha256(b));
    const c = buildManifest({
      archiveRunId: 'r',
      attempt: 1,
      entries: [entry('a'), entry('b', { backupMd5: 'zz' })],
    });
    expect(await manifestSha256(c)).not.toBe(await manifestSha256(a));
  });
});

async function goodInput(): Promise<VerificationInput> {
  const manifest = buildManifest({
    archiveRunId: 'r',
    attempt: 1,
    entries: [entry('a'), entry('b')],
  });
  const h = await manifestSha256(manifest);
  return {
    manifest,
    storedManifestSha256: h,
    recomputedManifestSha256: h,
    sourceInventory: [
      { fileVersionId: 'a', sizeBytes: 10, md5: 'aa' },
      { fileVersionId: 'b', sizeBytes: 10, md5: 'aa' },
    ],
    backupFacts: new Map([
      ['bk-a', { sizeBytes: 10, md5: 'aa' }],
      ['bk-b', { sizeBytes: 10, md5: 'aa' }],
    ]),
    liveRowCounts: { lessons: 3 },
    exportedRowCounts: { lessons: 3 },
    storedDbSha256: 'dbhash',
    readBackDbSha256: 'dbhash',
  };
}
const failedChecks = (r: ReturnType<typeof evaluateVerification>): string[] =>
  r.checks.filter((c) => !c.passed).map((c) => c.id);

describe('verification (every check must pass)', () => {
  it('passes only when all five checks pass', async () => {
    const r = evaluateVerification(await goodInput());
    expect(r.state).toBe('passed');
    expect(r.checks).toHaveLength(5);
  });
  it('fails when a file is missing from the manifest, extra, or duplicated', async () => {
    const base = await goodInput();
    expect(
      failedChecks(
        evaluateVerification({
          ...base,
          sourceInventory: [
            ...base.sourceInventory,
            { fileVersionId: 'c', sizeBytes: 1, md5: 'x' },
          ],
        }),
      ),
    ).toContain('V1_completeness');
    expect(
      failedChecks(
        evaluateVerification({ ...base, sourceInventory: base.sourceInventory.slice(0, 1) }),
      ),
    ).toContain('V1_completeness');
    const dup = buildManifest({
      archiveRunId: 'r',
      attempt: 1,
      entries: [entry('a'), entry('a'), entry('b')],
    });
    expect(failedChecks(evaluateVerification({ ...base, manifest: dup }))).toContain(
      'V1_completeness',
    );
  });
  it('fails on a missing backup object, size mismatch, md5 mismatch, and a MISSING checksum (never a pass)', async () => {
    const base = await goodInput();
    const withFacts = (m: Map<string, { sizeBytes: number; md5: string | null } | null>) =>
      evaluateVerification({ ...base, backupFacts: m });
    expect(
      failedChecks(
        withFacts(
          new Map([
            ['bk-a', null],
            ['bk-b', { sizeBytes: 10, md5: 'aa' }],
          ]),
        ),
      ),
    ).toContain('V2_file_integrity');
    expect(
      failedChecks(
        withFacts(
          new Map([
            ['bk-a', { sizeBytes: 11, md5: 'aa' }],
            ['bk-b', { sizeBytes: 10, md5: 'aa' }],
          ]),
        ),
      ),
    ).toContain('V2_file_integrity');
    expect(
      failedChecks(
        withFacts(
          new Map([
            ['bk-a', { sizeBytes: 10, md5: 'bb' }],
            ['bk-b', { sizeBytes: 10, md5: 'aa' }],
          ]),
        ),
      ),
    ).toContain('V2_file_integrity');
    expect(
      failedChecks(
        withFacts(
          new Map([
            ['bk-a', { sizeBytes: 10, md5: null }],
            ['bk-b', { sizeBytes: 10, md5: 'aa' }],
          ]),
        ),
      ),
    ).toContain('V2_file_integrity');
    const noSourceMd5 = evaluateVerification({
      ...base,
      sourceInventory: [
        { fileVersionId: 'a', sizeBytes: 10, md5: null },
        { fileVersionId: 'b', sizeBytes: 10, md5: 'aa' },
      ],
    });
    expect(failedChecks(noSourceMd5)).toContain('V2_file_integrity');
  });
  it('fails on row-count drift, an empty table set, a tampered manifest and an unreadable or altered database export', async () => {
    const base = await goodInput();
    expect(
      failedChecks(evaluateVerification({ ...base, exportedRowCounts: { lessons: 2 } })),
    ).toContain('V3_database_row_counts');
    expect(
      failedChecks(evaluateVerification({ ...base, exportedRowCounts: { lessons: 3, extra: 1 } })),
    ).toContain('V3_database_row_counts');
    expect(
      failedChecks(evaluateVerification({ ...base, liveRowCounts: {}, exportedRowCounts: {} })),
    ).toContain('V3_database_row_counts');
    expect(
      failedChecks(evaluateVerification({ ...base, recomputedManifestSha256: 'other' })),
    ).toContain('V4_manifest_hash');
    expect(failedChecks(evaluateVerification({ ...base, readBackDbSha256: null }))).toContain(
      'V5_database_artifact_hash',
    );
    expect(failedChecks(evaluateVerification({ ...base, readBackDbSha256: 'altered' }))).toContain(
      'V5_database_artifact_hash',
    );
    expect(
      failedChecks(evaluateVerification({ ...base, storedDbSha256: '', readBackDbSha256: '' })),
    ).toContain('V5_database_artifact_hash');
  });
  it('an empty year (no files) can still verify if the database side is sound', async () => {
    const base = await goodInput();
    const manifest = buildManifest({ archiveRunId: 'r', attempt: 1, entries: [] });
    const h = await manifestSha256(manifest);
    expect(
      evaluateVerification({
        ...base,
        manifest,
        storedManifestSha256: h,
        recomputedManifestSha256: h,
        sourceInventory: [],
        backupFacts: new Map(),
      }).state,
    ).toBe('passed');
  });
});

const goodEvidence = (): RestoreEvidence => ({
  restoredRowCounts: { lessons: 3 },
  integrityViolations: 0,
  sampledFiles: [
    { fileVersionId: 'a', matches: true },
    { fileVersionId: 'b', matches: true },
  ],
  probes: { historicalMemberCanRead: true, nonMemberDenied: true, writesBlocked: true },
  scratchWiped: true,
});

describe('restore test evaluation', () => {
  const run = (e: RestoreEvidence, min = 2) =>
    evaluateRestore({ evidence: e, expectedRowCounts: { lessons: 3 }, minSampleSize: min });
  it('passes only with full evidence', () => {
    expect(run(goodEvidence()).state).toBe('passed');
  });
  it('fails on count drift, integrity violations, bad or too few samples, failed probes, writable restore, unwiped scratch', () => {
    const cases: [string, RestoreEvidence, number?][] = [
      ['R3_row_counts', { ...goodEvidence(), restoredRowCounts: { lessons: 4 } }],
      ['R4_integrity', { ...goodEvidence(), integrityViolations: 1 }],
      [
        'R5_file_samples',
        {
          ...goodEvidence(),
          sampledFiles: [
            { fileVersionId: 'a', matches: false },
            { fileVersionId: 'b', matches: true },
          ],
        },
      ],
      ['R5_file_samples', { ...goodEvidence(), sampledFiles: [] }],
      ['R5_file_samples', goodEvidence(), 5],
      [
        'R6_archive_access_probes',
        {
          ...goodEvidence(),
          probes: { historicalMemberCanRead: true, nonMemberDenied: false, writesBlocked: true },
        },
      ],
      [
        'R6_archive_access_probes',
        {
          ...goodEvidence(),
          probes: { historicalMemberCanRead: false, nonMemberDenied: true, writesBlocked: true },
        },
      ],
      [
        'R7_read_only',
        {
          ...goodEvidence(),
          probes: { historicalMemberCanRead: true, nonMemberDenied: true, writesBlocked: false },
        },
      ],
      ['R9_scratch_wiped', { ...goodEvidence(), scratchWiped: false }],
    ];
    for (const [id, evidence, min] of cases) {
      const r = run(evidence, min);
      expect(r.state, id).toBe('failed');
      expect(
        r.checks.filter((c) => !c.passed).map((c) => c.id),
        id,
      ).toContain(id);
    }
  });
});

describe('deletion guards', () => {
  const retention = (over: Partial<ArchiveRetention> = {}): ArchiveRetention => ({
    archiveRunId: 'r' as never,
    verificationId: 'v',
    restoreTestId: 't',
    startedAt: '2027-07-01T00:00:00.000Z',
    expiresAt: '2027-09-01T00:00:00.000Z',
    state: 'running',
    ...over,
  });
  const elig = (over: Partial<Parameters<typeof assertDeletionEligible>[0]> = {}) =>
    assertDeletionEligible({
      retention: retention(),
      verificationPassed: true,
      restorePassed: true,
      now: d('2027-09-01T00:00:01Z'),
      ...over,
    });
  it('requires started retention, passed evidence, no hold and an elapsed clock', () => {
    expect(elig().ok).toBe(true);
    expect(elig({ retention: null }).ok).toBe(false);
    expect(elig({ verificationPassed: false }).ok).toBe(false);
    expect(elig({ restorePassed: false }).ok).toBe(false);
    expect(elig({ retention: retention({ state: 'held' }) }).ok).toBe(false);
    expect(elig({ now: d('2027-08-31T23:59:59Z') }).ok).toBe(false);
  });
  const approval = (over: Partial<DeletionApproval> = {}): DeletionApproval => ({
    id: 'a',
    archiveRunId: 'r' as never,
    requestedBy: 'u' as never,
    requestedAt: '2027-09-01T00:00:00.000Z',
    scopeSha256: 'x',
    state: 'approved',
    approvedBy: 'o' as never,
    approvedAt: '2027-09-02T00:00:00.000Z',
    approvalEvidence: null,
    approvalValidUntil: '2027-09-09T00:00:00.000Z',
    executedAt: null,
    executedBy: null,
    ...over,
  });
  it('an approval is executable only while valid and never if it predates the retention end', () => {
    const exec = (a: DeletionApproval, now: string) =>
      assertApprovalExecutable({ approval: a, retention: retention(), now: d(now) });
    expect(exec(approval(), '2027-09-03T00:00:00Z').ok).toBe(true);
    expect(exec(approval(), '2027-09-09T00:00:01Z').ok).toBe(false);
    expect(
      exec(approval({ approvedAt: '2027-08-30T00:00:00.000Z' }), '2027-09-03T00:00:00Z').ok,
    ).toBe(false);
    expect(exec(approval({ state: 'requested' }), '2027-09-03T00:00:00Z').ok).toBe(false);
    expect(exec(approval({ approvalValidUntil: null }), '2027-09-03T00:00:00Z').ok).toBe(false);
  });
  it('typed confirmation must equal DELETE + year label exactly (Burmese-safe, NFC-normalized)', async () => {
    expect(confirmationPhrase(' ၂၀၂၆-၂၀၂၇ ')).toBe('DELETE ၂၀၂၆-၂၀၂၇');
    expect(await confirmationMatches('DELETE ၂၀၂၆-၂၀၂၇', '၂၀၂၆-၂၀၂၇')).toBe(true);
    expect(await confirmationMatches('  DELETE ၂၀၂၆-၂၀၂၇  ', '၂၀၂၆-၂၀၂၇')).toBe(true);
    for (const wrong of [
      'delete ၂၀၂၆-၂၀၂၇',
      'DELETE',
      'DELETE 2026-2027',
      'DELETE ၂၀၂၆-၂၀၂၇ please',
      '',
    ]) {
      expect(await confirmationMatches(wrong, '၂၀၂၆-၂၀၂၇'), wrong).toBe(false);
    }
  });
});
