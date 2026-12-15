import { describe, expect, it } from 'vitest';
import { appError, err } from '@/shared/contracts';
import { createArchiveKit } from './testing/kit';

describe('backup readiness (storage not connected)', () => {
  it('fails closed BEFORE anything changes: no state move, no backup rows, no export', async () => {
    const k = await createArchiveKit({
      extra: { backupReadiness: () => err(appError('SERVICE_UNAVAILABLE', 'drive.not_connected')) },
    });
    const r = await k.service.startBackup(k.owner, k.runId);
    expect(!r.ok && r.error.code).toBe('SERVICE_UNAVAILABLE');
    expect((await k.repo.getRun(k.runId))?.state).toBe('frozen');
    expect(await k.repo.latestAttempt(k.runId)).toBeNull();
  });
});

describe('label jobs', () => {
  it('starting retention schedules one sweep at the window end, deduplicated per run', async () => {
    const jobs: { jobType: string; dedupeKey: string; runAt: string }[] = [];
    const k = await createArchiveKit({
      extra: { enqueue: (j) => Promise.resolve(void jobs.push(j)) },
    });
    await k.advanceTo('retention_running');
    const retention = await k.repo.getRetention(k.runId);
    expect(jobs).toEqual([
      {
        jobType: 'archive.sweep_retention',
        dedupeKey: `archive.sweep_retention:${k.runId}`,
        runAt: retention?.expiresAt,
      },
    ]);
  });

  it('a failing scheduler never fails the user action', async () => {
    const k = await createArchiveKit({
      extra: { enqueue: () => Promise.reject(new Error('queue down')) },
    });
    await expect(k.advanceTo('retention_running')).resolves.toBeUndefined();
    expect((await k.repo.getRun(k.runId))?.state).toBe('retention_running');
  });

  it('a malformed or forged cursor is refused with VALIDATION_FAILED', async () => {
    const k = await createArchiveKit();
    for (const cursor of [
      '%%%',
      btoa('[1,2]'),
      btoa(JSON.stringify(['not-a-date', 'x'])),
      btoa(JSON.stringify([new Date().toISOString(), 'not-a-uuid'])),
    ]) {
      const r = await k.service.listRuns(k.owner, { limit: 10, cursor });
      expect(!r.ok && r.error.code).toBe('VALIDATION_FAILED');
    }
  });
});
