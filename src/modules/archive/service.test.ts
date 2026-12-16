import { describe, expect, it } from 'vitest';
import { ArchiveRunId } from '@/shared/contracts';
import { createArchiveKit, type ArchiveKit } from './testing/kit';

const fresh = { lastAuthenticatedAt: null as Date | null };
const sensitive = (k: ArchiveKit, ageSeconds = 30) => ({
  lastAuthenticatedAt: new Date(k.clock.now().getTime() - ageSeconds * 1000),
});
const states = (k: ArchiveKit): string => k.repo.state.runs.get(k.runId)?.state ?? '?';
const actions = (k: ArchiveKit): string[] => k.audit.events.map((e) => e.event.action);

describe('permissions', () => {
  it('view/operate/approve are enforced server-side', async () => {
    const k = await createArchiveKit();
    expect((await k.service.listRuns(k.member, { limit: 10 })).ok).toBe(false);
    expect((await k.service.listRuns(k.viewer, { limit: 10 })).ok).toBe(true);
    expect((await k.service.startBackup(k.viewer, k.runId)).ok).toBe(false);
    expect((await k.service.startBackup(k.member, k.runId)).ok).toBe(false);
    expect(states(k)).toBe('frozen');
    expect(
      (await k.service.listRuns({ ...k.owner, accountStatus: 'suspended' }, { limit: 10 })).ok,
    ).toBe(false);
  });

  it('runs are metadata only: no locations, Drive ids, manifests or file names in any view', async () => {
    const k = await createArchiveKit();
    await k.advanceTo('retention_running');
    const v = await k.service.getRun(k.viewer, k.runId);
    const text = JSON.stringify(v);
    expect(text).not.toMatch(/loc_|drv_|bk_|manifest|locationRef|ver-\d/);
    expect(v.ok && v.value.backup?.drive?.fileCount).toBe(3);
  });

  it('unknown runs are 404', async () => {
    const k = await createArchiveKit();
    const r = await k.service.getRun(
      k.viewer,
      ArchiveRunId.parse('99999999-0000-4000-8000-000000000001'),
    );
    expect(!r.ok && r.error.code).toBe('NOT_FOUND');
  });
});

describe('happy path: backup -> verify -> restore test -> retention', () => {
  it('walks every state through the real service calls and audits each step', async () => {
    const k = await createArchiveKit();
    const b = await k.service.startBackup(k.operator, k.runId);
    expect(
      b.ok && [b.value.state, b.value.backup?.drive?.state, b.value.backup?.database?.state],
    ).toEqual(['verifying', 'completed', 'completed']);
    expect(k.drive.objects.size).toBe(6); // 3 sources + 3 backup copies
    const copies = [...k.drive.objects.values()].filter((o) => o.name.startsWith('bk_'));
    expect(copies.every((o) => o.parents[0] === 'BACKUP-FOLDER')).toBe(true);
    const v = await k.service.verify(k.operator, k.runId);
    expect(v.ok && [v.value.state, v.value.verification?.state]).toEqual([
      'restore_testing',
      'passed',
    ]);
    const r = await k.service.restoreTest(k.operator, k.runId);
    expect(r.ok && [r.value.state, r.value.restoreTest?.state]).toEqual([
      'retention_pending',
      'passed',
    ]);
    const t = await k.service.startRetention(k.operator, k.runId);
    expect(t.ok && t.value.state).toBe('retention_running');
    expect(actions(k)).toEqual([
      'archive.backup.started',
      'archive.backup.completed',
      'archive.verification.passed',
      'archive.restore_test.passed',
      'archive.retention.started',
    ]);
    const ret = k.repo.state.retention.get(k.runId);
    expect(ret?.state).toBe('running');
    expect(new Date(ret?.expiresAt ?? 0).getTime()).toBeGreaterThan(
      new Date(ret?.startedAt ?? 0).getTime(),
    );
  });

  it('refuses out-of-order steps (cannot verify before backup, restore before verify, retention early)', async () => {
    const k = await createArchiveKit();
    for (const step of [
      () => k.service.verify(k.operator, k.runId),
      () => k.service.restoreTest(k.operator, k.runId),
      () => k.service.startRetention(k.operator, k.runId),
      () => k.service.requestDeletion(k.operator, k.runId),
    ]) {
      const r = await step();
      expect(!r.ok && r.error.code).toBe('CONFLICT');
    }
    expect(states(k)).toBe('frozen');
    await k.service.startBackup(k.operator, k.runId);
    const again = await k.service.startBackup(k.operator, k.runId);
    expect(!again.ok && again.error.message).toBe('archive.invalid_state');
    const skip = await k.service.startRetention(k.operator, k.runId);
    expect(skip.ok).toBe(false);
  });

  it('backs up only archived years', async () => {
    const k = await createArchiveKit();
    // A run whose year is not archived must not be backed up.
    const other = ArchiveRunId.parse('88888888-0000-4000-8000-000000000001');
    k.repo.seedRun({
      id: other,
      academicYearId: '88888888-0000-4000-8000-0000000000aa' as never,
      state: 'frozen',
      initiatedBy: k.owner.userId,
      createdAt: 'x',
      stateChangedAt: 'x',
      failureReason: null,
    });
    const r = await k.service.startBackup(k.operator, other);
    expect(r.ok).toBe(false);
  });
});

describe('backup failures', () => {
  it('a failed database export fails the run, marks both backup runs failed and audits; retry works', async () => {
    const k = await createArchiveKit();
    k.world.exporter.failNext();
    const r = await k.service.startBackup(k.operator, k.runId);
    expect(!r.ok && r.error.message).toBe('archive.database_export_failed');
    expect(states(k)).toBe('failed');
    expect(k.repo.state.backups.every((b) => b.state === 'failed')).toBe(true);
    expect(actions(k)).toContain('archive.backup.failed');
    const retry = await k.service.startBackup(k.operator, k.runId);
    expect(retry.ok && retry.value.state).toBe('verifying');
    expect(retry.ok && retry.value.backup?.attempt).toBe(2);
  });

  it('a Drive copy failure fails the run without recording a partial manifest as complete', async () => {
    const k = await createArchiveKit();
    k.drive.failNext('copy');
    const r = await k.service.startBackup(k.operator, k.runId);
    expect(!r.ok && r.error.message).toBe('archive.file_copy_failed');
    expect(states(k)).toBe('failed');
    expect(k.repo.state.backups.some((b) => b.state === 'completed')).toBe(false);
    expect(k.repo.state.manifests.size).toBe(0);
  });

  it('only one backup can run at a time (lost race is a conflict, not a second backup)', async () => {
    const k = await createArchiveKit();
    const [a, b] = await Promise.all([
      k.service.startBackup(k.operator, k.runId),
      k.service.startBackup(k.operator, k.runId),
    ]);
    expect([a.ok, b.ok].filter(Boolean)).toHaveLength(1);
    expect(k.repo.state.backups.filter((x) => x.kind === 'drive')).toHaveLength(1);
  });
});

describe('verification is real, not assumed', () => {
  it('a backup copy deleted/trashed after the backup makes verification FAIL and the run `failed`', async () => {
    const k = await createArchiveKit();
    await k.service.startBackup(k.operator, k.runId);
    const copy = [...k.drive.objects.values()].find((o) => o.name.startsWith('bk_'));
    if (copy === undefined) throw new Error('x');
    await k.drive.trashObject(copy.driveFileId);
    const v = await k.service.verify(k.operator, k.runId);
    expect(v.ok && [v.value.state, v.value.verification?.state]).toEqual(['failed', 'failed']);
    expect(actions(k)).toContain('archive.verification.failed');
    const retention = await k.service.startRetention(k.operator, k.runId);
    expect(retention.ok).toBe(false);
  });

  it('a tampered database export fails V5; a source file changed after backup fails V2', async () => {
    const a = await createArchiveKit();
    await a.service.startBackup(a.operator, a.runId);
    a.world.exporter.corruptArtifacts();
    const r1 = await a.service.verify(a.operator, a.runId);
    expect(r1.ok && r1.value.verification?.state).toBe('failed');
    expect(
      a.repo.state.verifications[0]?.checks.find((c) => c.id === 'V5_database_artifact_hash')
        ?.passed,
    ).toBe(false);

    const b = await createArchiveKit();
    await b.service.startBackup(b.operator, b.runId);
    b.world.source.files = b.world.source.files.map((f, i) =>
      i === 0 ? { ...f, md5: 'changed' } : f,
    );
    const r2 = await b.service.verify(b.operator, b.runId);
    expect(r2.ok && r2.value.verification?.state).toBe('failed');
  });

  it('a new file appearing in the frozen year after backup fails completeness (V1)', async () => {
    const k = await createArchiveKit();
    await k.service.startBackup(k.operator, k.runId);
    k.world.source.files = [
      ...k.world.source.files,
      { fileVersionId: 'late', driveFileId: 'x', sizeBytes: 1, md5: 'm' },
    ];
    const r = await k.service.verify(k.operator, k.runId);
    expect(r.ok && r.value.verification?.state).toBe('failed');
  });

  it('transient outages are NOT recorded as failed evidence; the step is simply retryable', async () => {
    const k = await createArchiveKit();
    await k.service.startBackup(k.operator, k.runId);
    k.world.source.failNext('counts');
    const r = await k.service.verify(k.operator, k.runId);
    expect(!r.ok && r.error.code).toBe('SERVICE_UNAVAILABLE');
    expect(k.repo.state.verifications).toHaveLength(0);
    expect(states(k)).toBe('verifying');
    k.drive.failNext('get');
    expect((await k.service.verify(k.operator, k.runId)).ok).toBe(false);
    expect(k.repo.state.verifications).toHaveLength(0);
    expect((await k.service.verify(k.operator, k.runId)).ok).toBe(true);
  });
});

describe('restore test', () => {
  it('failing evidence sends the run to `failed`; an unreachable scratch target is retryable and records nothing', async () => {
    const k = await createArchiveKit();
    await k.service.startBackup(k.operator, k.runId);
    await k.service.verify(k.operator, k.runId);
    k.world.restorer.failNext();
    expect((await k.service.restoreTest(k.operator, k.runId)).ok).toBe(false);
    expect(k.repo.state.restoreTests).toHaveLength(0);
    expect(states(k)).toBe('restore_testing');
    k.world.restorer.evidence = { ...k.world.restorer.evidence, integrityViolations: 2 };
    const r = await k.service.restoreTest(k.operator, k.runId);
    expect(r.ok && [r.value.state, r.value.restoreTest?.state]).toEqual(['failed', 'failed']);
    expect(k.repo.state.restoreTests[0]?.evidenceSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(actions(k)).toContain('archive.restore_test.failed');
  });
});

describe('retention clock', () => {
  it('starts at the later of verification/restore and expires two calendar months later', async () => {
    const k = await createArchiveKit();
    await k.service.startBackup(k.operator, k.runId);
    await k.service.verify(k.operator, k.runId);
    k.clock.advance(2 * 86_400_000);
    await k.service.restoreTest(k.operator, k.runId);
    await k.service.startRetention(k.operator, k.runId);
    const ret = k.repo.state.retention.get(k.runId);
    expect(ret?.startedAt).toBe('2027-07-03T10:00:00.000Z');
    expect(ret?.expiresAt).toBe('2027-09-03T10:00:00.000Z');
  });

  it('sweep marks expiry only once the clock passes it and never deletes anything', async () => {
    const k = await createArchiveKit();
    await k.advanceTo('retention_running');
    k.clock.advance(30 * 86_400_000);
    expect(await k.service.sweepRetention()).toBe(0);
    expect(states(k)).toBe('retention_running');
    k.clock.advance(40 * 86_400_000);
    expect(await k.service.sweepRetention()).toBe(1);
    expect(states(k)).toBe('retention_expired');
    expect(actions(k)).toContain('archive.retention.expired');
    expect(k.audit.events.at(-1)?.actor).toBe('system');
    expect(k.world.deleter.executed).toHaveLength(0);
    expect([...k.drive.objects.values()].every((o) => !o.trashed)).toBe(true);
  });
});

describe('deletion requires expiry, evidence, Owner, fresh login and typed confirmation', () => {
  it('cannot be requested before the retention window ends, even by an Owner', async () => {
    const k = await createArchiveKit();
    await k.advanceTo('retention_running');
    k.clock.advance(59 * 86_400_000);
    const r = await k.service.requestDeletion(k.operator, k.runId);
    expect(!r.ok && r.error.message).toBe('archive.retention_not_elapsed');
    expect(k.repo.state.deletions.size).toBe(0);
  });

  it('a lagging `running` label does not hide an elapsed clock (request catches the label up)', async () => {
    const k = await createArchiveKit();
    await k.advanceTo('retention_running');
    k.clock.advance(70 * 86_400_000); // no sweep ran
    const r = await k.service.requestDeletion(k.operator, k.runId);
    expect(r.ok && r.value.state).toBe('requested');
    expect(states(k)).toBe('retention_expired');
  });

  it('full flow: request -> approve (Owner, re-auth, typed phrase) -> execute; each step audited, one open request only', async () => {
    const k = await createArchiveKit();
    await k.advanceTo('retention_expired');
    const req = await k.service.requestDeletion(k.operator, k.runId);
    if (!req.ok) throw new Error(req.error.message);
    expect(req.value.confirmationPhrase).toBe(`DELETE ${k.yearLabel}`);
    expect((await k.service.requestDeletion(k.operator, k.runId)).ok).toBe(false); // already requested
    const approved = await k.service.approveDeletion(k.owner, req.value.id, {
      ...sensitive(k),
      confirmation: req.value.confirmationPhrase,
    });
    expect(approved.ok && approved.value.state).toBe('approved');
    expect(states(k)).toBe('deletion_approved');
    const done = await k.service.executeDeletion(k.owner, req.value.id, sensitive(k));
    expect(done.ok && done.value.state).toBe('executed');
    expect(states(k)).toBe('deleted');
    expect(k.world.deleter.executed).toEqual([k.runId]);
    expect(actions(k).slice(-3)).toEqual([
      'archive.deletion.requested',
      'archive.deletion.approved',
      'archive.deletion.executed',
    ]);
    // evidence stored, but never the typed text itself
    const stored = k.repo.state.deletions.get(req.value.id);
    expect(stored?.approvalEvidence?.confirmationSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(k.audit.events)).not.toContain('DELETE ');
    // terminal: nothing more can happen
    expect((await k.service.startBackup(k.owner, k.runId)).ok).toBe(false);
    expect((await k.service.executeDeletion(k.owner, req.value.id, sensitive(k))).ok).toBe(false);
  });

  it('approve/execute are Owner-only: operators with archive.operate and even approve_deletion holders who are not the Owner are refused', async () => {
    const k = await createArchiveKit();
    await k.advanceTo('retention_expired');
    const req = await k.service.requestDeletion(k.operator, k.runId);
    if (!req.ok) throw new Error('x');
    const input = { ...sensitive(k), confirmation: req.value.confirmationPhrase };
    expect((await k.service.approveDeletion(k.operator, req.value.id, input)).ok).toBe(false);
    const impostor = {
      ...k.operator,
      permissions: new Set([...k.operator.permissions, 'archive.approve_deletion' as const]),
    };
    const r = await k.service.approveDeletion(impostor, req.value.id, input);
    expect(!r.ok && r.error.code).toBe('FORBIDDEN');
    expect(states(k)).toBe('retention_expired');
  });

  it('requires fresh re-authentication (missing, stale or from the future are all refused)', async () => {
    const k = await createArchiveKit();
    await k.advanceTo('retention_expired');
    const req = await k.service.requestDeletion(k.operator, k.runId);
    if (!req.ok) throw new Error('x');
    const confirmation = req.value.confirmationPhrase;
    for (const input of [fresh, sensitive(k, 601), sensitive(k, -3600)]) {
      const r = await k.service.approveDeletion(k.owner, req.value.id, { ...input, confirmation });
      expect(!r.ok && r.error.code).toBe('REAUTH_REQUIRED');
    }
    expect(states(k)).toBe('retention_expired');
  });

  it('requires the exact typed phrase for THIS year', async () => {
    const k = await createArchiveKit();
    await k.advanceTo('retention_expired');
    const req = await k.service.requestDeletion(k.operator, k.runId);
    if (!req.ok) throw new Error('x');
    for (const confirmation of ['', 'DELETE', 'delete ' + k.yearLabel, 'DELETE 2020-2021']) {
      const r = await k.service.approveDeletion(k.owner, req.value.id, {
        ...sensitive(k),
        confirmation,
      });
      expect(!r.ok && r.error.code, confirmation).toBe('VALIDATION_FAILED');
    }
    expect(states(k)).toBe('retention_expired');
  });

  it('a scope that changed after the request voids it (hash mismatch) and requires a new request', async () => {
    const k = await createArchiveKit();
    await k.advanceTo('retention_expired');
    const req = await k.service.requestDeletion(k.operator, k.runId);
    if (!req.ok) throw new Error('x');
    k.world.deleter.scope = { tables: ['lessons'], files: 99 };
    const r = await k.service.approveDeletion(k.owner, req.value.id, {
      ...sensitive(k),
      confirmation: req.value.confirmationPhrase,
    });
    expect(!r.ok && r.error.message).toBe('archive.scope_changed');
    expect(k.repo.state.deletions.get(req.value.id)?.state).toBe('cancelled');
    expect(actions(k)).toContain('archive.deletion.cancelled');
    const again = await k.service.requestDeletion(k.operator, k.runId);
    expect(again.ok).toBe(true);
  });

  it('scope drift between approval and execution blocks execution', async () => {
    const k = await createArchiveKit();
    await k.advanceTo('retention_expired');
    const req = await k.service.requestDeletion(k.operator, k.runId);
    if (!req.ok) throw new Error('x');
    await k.service.approveDeletion(k.owner, req.value.id, {
      ...sensitive(k),
      confirmation: req.value.confirmationPhrase,
    });
    k.world.deleter.scope = { tables: [], files: 1 };
    const r = await k.service.executeDeletion(k.owner, req.value.id, sensitive(k));
    expect(!r.ok && r.error.message).toBe('archive.scope_changed');
    expect(k.world.deleter.executed).toHaveLength(0);
    expect(states(k)).toBe('deletion_approved');
  });

  it('an approval expires (7 days): execution is refused, the run returns to expired, a fresh request is possible', async () => {
    const k = await createArchiveKit();
    await k.advanceTo('retention_expired');
    const req = await k.service.requestDeletion(k.operator, k.runId);
    if (!req.ok) throw new Error('x');
    await k.service.approveDeletion(k.owner, req.value.id, {
      ...sensitive(k),
      confirmation: req.value.confirmationPhrase,
    });
    k.clock.advance(8 * 86_400_000);
    const r = await k.service.executeDeletion(k.owner, req.value.id, sensitive(k));
    expect(!r.ok && r.error.message).toBe('archive.approval_expired');
    expect(states(k)).toBe('retention_expired');
    expect(k.repo.state.deletions.get(req.value.id)?.state).toBe('expired');
    expect(k.world.deleter.executed).toHaveLength(0);
    expect(actions(k)).toContain('archive.deletion.expired');
  });

  it('the stale-approval sweep expires lapsed approvals without executing anything', async () => {
    const k = await createArchiveKit();
    await k.advanceTo('retention_expired');
    const req = await k.service.requestDeletion(k.operator, k.runId);
    if (!req.ok) throw new Error('x');
    await k.service.approveDeletion(k.owner, req.value.id, {
      ...sensitive(k),
      confirmation: req.value.confirmationPhrase,
    });
    expect(await k.service.expireStaleApprovals()).toBe(0);
    k.clock.advance(8 * 86_400_000);
    expect(await k.service.expireStaleApprovals()).toBe(1);
    expect(states(k)).toBe('retention_expired');
    expect(k.world.deleter.executed).toHaveLength(0);
  });

  it('a failed executor leaves the approval valid for a retry and does not mark anything deleted', async () => {
    const k = await createArchiveKit();
    await k.advanceTo('retention_expired');
    const req = await k.service.requestDeletion(k.operator, k.runId);
    if (!req.ok) throw new Error('x');
    await k.service.approveDeletion(k.owner, req.value.id, {
      ...sensitive(k),
      confirmation: req.value.confirmationPhrase,
    });
    k.world.deleter.failNext();
    expect((await k.service.executeDeletion(k.owner, req.value.id, sensitive(k))).ok).toBe(false);
    expect(states(k)).toBe('deletion_approved');
    expect((await k.service.executeDeletion(k.owner, req.value.id, sensitive(k))).ok).toBe(true);
  });

  it('a hold placed after approval blocks execution (guards are re-checked at execution time)', async () => {
    const k = await createArchiveKit();
    await k.advanceTo('retention_expired');
    const req = await k.service.requestDeletion(k.operator, k.runId);
    if (!req.ok) throw new Error('x');
    await k.service.approveDeletion(k.owner, req.value.id, {
      ...sensitive(k),
      confirmation: req.value.confirmationPhrase,
    });
    // a hold placed on the retention row blocks execution
    await k.repo.updateRetention(k.runId, { state: 'held' });
    const r = await k.service.executeDeletion(k.owner, req.value.id, sensitive(k));
    expect(!r.ok && r.error.message).toBe('archive.retention_held');
    expect(k.world.deleter.executed).toHaveLength(0);
  });

  it('a failed verification can never lead to deletion even after time passes', async () => {
    const k = await createArchiveKit();
    await k.service.startBackup(k.operator, k.runId);
    k.world.exporter.corruptArtifacts();
    await k.service.verify(k.operator, k.runId);
    k.clock.advance(400 * 86_400_000);
    expect(await k.service.sweepRetention()).toBe(0);
    expect((await k.service.requestDeletion(k.owner, k.runId)).ok).toBe(false);
    expect(states(k)).toBe('failed');
  });
});

describe('listing', () => {
  it('paginates newest first with an opaque cursor', async () => {
    const k = await createArchiveKit();
    for (let i = 0; i < 3; i += 1)
      k.repo.seedRun({
        id: ArchiveRunId.parse(`77777777-0000-4000-8000-00000000000${String(i)}`),
        academicYearId: k.yearId,
        state: 'deleted',
        initiatedBy: k.owner.userId,
        createdAt: `2026-0${String(i + 1)}-01T00:00:00.000Z`,
        stateChangedAt: 'x',
        failureReason: null,
      });
    const p1 = await k.service.listRuns(k.viewer, { limit: 2 });
    if (!p1.ok) throw new Error('x');
    expect(p1.value.items).toHaveLength(2);
    expect(p1.value.nextCursor).not.toBeNull();
    const p2 = await k.service.listRuns(k.viewer, { limit: 2, cursor: p1.value.nextCursor ?? '' });
    expect(p2.ok && p2.value.items).toHaveLength(2);
    expect((await k.service.listRuns(k.viewer, { limit: 2, cursor: '###' })).ok).toBe(false);
  });
});
