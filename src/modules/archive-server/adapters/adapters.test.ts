import { describe, expect, it } from 'vitest';
import type { AcademicYearId, ArchiveRunId, UserId } from '@/shared/contracts';
import { createArchiveServerOps } from './ops-archive';
import {
  createDeletionExecutor,
  storageUnavailable,
  unavailableExporter,
  unavailableRestorer,
} from '@/modules/archive';

type Response = { data: unknown; error: { message: string } | null };

/** Records every ops.* call; one answer (or a queue of answers) per function name. */
function fakeClient(responses: Record<string, Response | Response[]> = {}) {
  const rpcs: { fn: string; args: Record<string, unknown> }[] = [];
  const schemas: string[] = [];
  const rpc = (fn: string, args: Record<string, unknown>) => {
    rpcs.push({ fn, args });
    const r = responses[fn];
    return Promise.resolve((Array.isArray(r) ? r.shift() : r) ?? { data: null, error: null });
  };
  const client = {
    schema: (name: string) => {
      schemas.push(name);
      return { rpc };
    },
  };
  return { client: () => client as never, rpcs, schemas };
}

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const runRow = (n: number, extra: Record<string, unknown> = {}) => ({
  id: id(n),
  academic_year_id: id(100),
  state: 'frozen',
  initiated_by: id(1),
  created_at: '2027-07-01T10:00:00.123+00:00',
  state_changed_at: '2027-07-01T10:00:00.123+00:00',
  failure_reason: null,
  ...extra,
});
const ok = (data: unknown): Response => ({ data, error: null });

describe('archive ops adapter: rows', () => {
  it('maps a run row to the module type with ISO instants, and only calls the ops schema', async () => {
    const f = fakeClient({ archive_get_run: ok(runRow(5, { state: 'backing_up' })) });
    const run = await createArchiveServerOps(f.client).repository.getRun(id(5) as ArchiveRunId);
    expect(run).toEqual({
      id: id(5),
      academicYearId: id(100),
      state: 'backing_up',
      initiatedBy: id(1),
      createdAt: '2027-07-01T10:00:00.123Z',
      stateChangedAt: '2027-07-01T10:00:00.123Z',
      failureReason: null,
    });
    expect(f.schemas).toEqual(['ops']);
  });

  it('returns null for a missing run and rejects a row with an unknown state', async () => {
    const ops = createArchiveServerOps(fakeClient({ archive_get_run: ok(null) }).client);
    expect(await ops.repository.getRun(id(9) as ArchiveRunId)).toBeNull();
    const bad = createArchiveServerOps(
      fakeClient({ archive_get_run: ok(runRow(5, { state: 'hacked' })) }).client,
    );
    await expect(bad.repository.getRun(id(5) as ArchiveRunId)).rejects.toThrow();
  });

  it('keyset pages: sends the cursor as two plain arguments and maps the list', async () => {
    const f = fakeClient({ archive_list_runs: ok([runRow(2), runRow(1)]) });
    const ops = createArchiveServerOps(f.client);
    const rows = await ops.repository.listRuns({
      limit: 3,
      before: { createdAt: '2027-07-02T00:00:00.000Z', id: id(3) as ArchiveRunId },
    });
    expect(rows.map((r) => r.id)).toEqual([id(2), id(1)]);
    expect(f.rpcs[0]).toEqual({
      fn: 'archive_list_runs',
      args: { p_limit: 3, p_before_at: '2027-07-02T00:00:00.000Z', p_before_id: id(3) },
    });
    await ops.repository.listRuns({ limit: 3 });
    expect(f.rpcs[1]?.args).toMatchObject({ p_before_at: null, p_before_id: null });
  });

  it('compare-and-set: true only when the database reports a change; the caller clock is not sent', async () => {
    const f = fakeClient({ archive_transition_run: [ok(true), ok(false)] });
    const ops = createArchiveServerOps(f.client);
    const input = {
      id: id(5) as ArchiveRunId,
      from: 'frozen',
      to: 'backing_up',
      at: '2027-01-01T00:00:00.000Z',
    } as const;
    expect(await ops.repository.transitionRun(input)).toBe(true);
    expect(await ops.repository.transitionRun(input)).toBe(false);
    expect(f.rpcs[0]?.args).toEqual({
      p_id: id(5),
      p_from: 'frozen',
      p_to: 'backing_up',
      p_reason: null,
    });
  });

  it('maps a deletion approval, grouping the approval evidence only when it is complete', async () => {
    const base = {
      id: id(7),
      archive_run_id: id(5),
      requested_by: id(2),
      requested_at: '2027-09-01T00:00:00+00:00',
      scope_sha256: 'b'.repeat(64),
      state: 'requested',
      approved_by: null,
      approved_at: null,
      approval_reauth_at: null,
      approval_confirmation_sha256: null,
      approval_request_id: null,
      approval_valid_until: null,
      executed_at: null,
      executed_by: null,
    };
    const full = {
      ...base,
      state: 'approved',
      approved_by: id(1),
      approved_at: '2027-09-02T00:00:00+00:00',
      approval_reauth_at: '2027-09-02T00:00:00+00:00',
      approval_confirmation_sha256: 'c'.repeat(64),
      approval_request_id: 'req-2',
      approval_valid_until: '2027-09-09T00:00:00+00:00',
    };
    const f = fakeClient({ archive_get_deletion: [ok(base), ok(full)] });
    const ops = createArchiveServerOps(f.client);
    expect((await ops.repository.getDeletion(id(7)))?.approvalEvidence).toBeNull();
    const d = await ops.repository.getDeletion(id(7));
    expect(d?.approvalEvidence).toEqual({
      reauthAt: '2027-09-02T00:00:00.000Z',
      confirmationSha256: 'c'.repeat(64),
      requestId: 'req-2',
    });
    expect(d?.approvalValidUntil).toBe('2027-09-09T00:00:00.000Z');
  });

  it('sends update patches with snake_case keys and leaves untouched fields undefined', async () => {
    const f = fakeClient();
    const ops = createArchiveServerOps(f.client);
    await ops.repository.updateBackupRun(id(8), { state: 'completed', fileCount: 4 });
    expect(JSON.parse(JSON.stringify(f.rpcs[0]?.args))).toEqual({
      p_id: id(8),
      p_patch: { state: 'completed', file_count: 4 },
    });
    await ops.repository.updateDeletion(id(7), { state: 'executed', executedBy: id(1) as UserId });
    expect(JSON.parse(JSON.stringify(f.rpcs[1]?.args))).toEqual({
      p_id: id(7),
      p_patch: { state: 'executed', executed_by: id(1) },
    });
  });

  it('parses the stored manifest and refuses a malformed one', async () => {
    const manifest = {
      version: 1,
      archiveRunId: id(5),
      attempt: 1,
      entries: [
        {
          fileVersionId: id(9),
          sourceSizeBytes: 3,
          sourceMd5: null,
          backupSizeBytes: 3,
          backupMd5: null,
          backupRef: 'r',
        },
      ],
    };
    const ok1 = createArchiveServerOps(fakeClient({ archive_get_manifest: ok(manifest) }).client);
    expect((await ok1.repository.getManifest(id(5) as ArchiveRunId, 1))?.entries).toHaveLength(1);
    const bad = createArchiveServerOps(
      fakeClient({ archive_get_manifest: ok({ version: 2 }) }).client,
    );
    await expect(bad.repository.getManifest(id(5) as ArchiveRunId, 1)).rejects.toThrow();
  });
});

describe('archive ops adapter: source, jobs, errors', () => {
  it('maps the server-only file inventory to SourceFileRef (Drive ids stay server side)', async () => {
    const f = fakeClient({
      archive_list_drive_files: ok([
        { file_version_id: id(9), drive_file_id: 'd1', size_bytes: 10, md5: null },
      ]),
      archive_live_row_counts: ok({ notes: 2 }),
    });
    const { source } = createArchiveServerOps(f.client);
    const files = await source.listDriveFiles(id(100) as AcademicYearId);
    expect(files.ok && files.value).toEqual([
      { fileVersionId: id(9), driveFileId: 'd1', sizeBytes: 10, md5: null },
    ]);
    const counts = await source.liveRowCounts(id(100) as AcademicYearId);
    expect(counts.ok && counts.value).toEqual({ notes: 2 });
  });

  it('enqueues label jobs through ops.enqueue_job with a dedupe key', async () => {
    const f = fakeClient();
    await createArchiveServerOps(f.client).enqueueJob({
      jobType: 'archive.sweep_retention',
      dedupeKey: 'archive.sweep_retention:x',
      runAt: '2027-09-01T00:00:00.000Z',
    });
    expect(f.rpcs[0]).toEqual({
      fn: 'enqueue_job',
      args: {
        p_job_type: 'archive.sweep_retention',
        p_dedupe_key: 'archive.sweep_retention:x',
        p_payload: {},
        p_run_at: '2027-09-01T00:00:00.000Z',
      },
    });
  });

  it('error mapping: a database error becomes a generic error without provider text', async () => {
    const f = fakeClient({
      archive_get_run: { data: null, error: { message: 'secret relation detail' } },
    });
    const failure = createArchiveServerOps(f.client).repository.getRun(id(5) as ArchiveRunId);
    await expect(failure).rejects.toThrow('archive: archive_get_run failed');
    await failure.catch((e: Error) => expect(e.message).not.toContain('secret'));
  });

  it('archiveYear: success parses ids; known refusals map to AppError codes; unknown ones become INTERNAL', async () => {
    const success = ok({ ok: true, data: { academicYearId: id(100), archiveRunId: id(5) } });
    const refusal = (code: string) => ok({ ok: false, code, message: 'x' });
    const f = fakeClient({
      archive_year: [
        success,
        refusal('FORBIDDEN'),
        refusal('ARCHIVE_READ_ONLY'),
        refusal('CONFLICT'),
        refusal('NOT_FOUND'),
        refusal('WEIRD'),
      ],
    });
    const { archiveYear } = createArchiveServerOps(f.client);
    const call = () => archiveYear(id(1) as UserId, id(100) as AcademicYearId, 'req-1');
    const first = await call();
    expect(first.ok && first.value).toEqual({ academicYearId: id(100), archiveRunId: id(5) });
    expect(f.rpcs[0]?.args).toEqual({ p_actor: id(1), p_year: id(100), p_request_id: 'req-1' });
    const codes: string[] = [];
    for (let i = 0; i < 5; i += 1) {
      const r = await call();
      codes.push(r.ok ? 'OK' : r.error.code);
    }
    expect(codes).toEqual(['FORBIDDEN', 'ARCHIVE_READ_ONLY', 'CONFLICT', 'NOT_FOUND', 'INTERNAL']);
  });
});

describe('fail-closed stand-ins (MERGE(Part A))', () => {
  it('exporter, restorer and deletion execution all answer SERVICE_UNAVAILABLE drive.not_connected', async () => {
    const executor = createDeletionExecutor(
      { getRun: () => Promise.resolve(null) },
      {
        liveRowCounts: () => Promise.reject(new Error('unused')),
        listDriveFiles: () => Promise.reject(new Error('unused')),
      },
    );
    const results = await Promise.all([
      unavailableExporter.exportYear({} as never),
      unavailableExporter.readBack({} as never),
      unavailableRestorer.restoreToScratch({} as never),
      executor.execute({} as never),
    ]);
    for (const r of results) {
      expect(r.ok).toBe(false);
      expect(!r.ok && r.error).toMatchObject({
        code: 'SERVICE_UNAVAILABLE',
        message: 'drive.not_connected',
      });
    }
    expect(storageUnavailable().code).toBe('SERVICE_UNAVAILABLE');
  });

  it('describeScope is database-only: sorted file version ids plus row counts', async () => {
    const executor = createDeletionExecutor(
      { getRun: () => Promise.resolve({ id: id(5), academicYearId: id(100) } as never) },
      {
        liveRowCounts: () => Promise.resolve({ ok: true, value: { notes: 1 } }),
        listDriveFiles: () =>
          Promise.resolve({
            ok: true,
            value: [
              { fileVersionId: id(9), driveFileId: 'a', sizeBytes: 1, md5: null },
              { fileVersionId: id(8), driveFileId: 'b', sizeBytes: 1, md5: null },
            ],
          }),
      },
    );
    const scope = await executor.describeScope(id(5) as ArchiveRunId);
    expect(scope.ok && scope.value).toMatchObject({
      rowCounts: { notes: 1 },
      fileVersionIds: [id(8), id(9)],
    });
    const missing = await createDeletionExecutor(
      { getRun: () => Promise.resolve(null) },
      {} as never,
    ).describeScope(id(5) as ArchiveRunId);
    expect(!missing.ok && missing.error.code).toBe('NOT_FOUND');
  });
});
