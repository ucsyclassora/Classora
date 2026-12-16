import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createJobRegistry } from '@/platform/jobs';
import { createArchiveJobHandlers, EXPIRE_APPROVALS_JOB, SWEEP_RETENTION_JOB } from './jobs';

const job = (type: string) => ({ id: 'j', jobType: type, payload: {}, attempts: 1 }) as never;

describe('archive jobs (INV-11: permanent deletion is never a background job)', () => {
  it('registers exactly the two label sweeps', () => {
    const handlers = createArchiveJobHandlers(() => Promise.reject(new Error('unused')));
    expect(Object.keys(handlers).sort()).toEqual(
      [EXPIRE_APPROVALS_JOB, SWEEP_RETENTION_JOB].sort(),
    );
  });

  it('the service handed to jobs has no way to approve, execute or request deletion, and running both never calls them', async () => {
    const calls: string[] = [];
    // A Proxy that records ANY property access: only the two sweep methods may be touched.
    const service = new Proxy(
      {},
      {
        get: (_t, name) => {
          if (name === 'then') return undefined; // not a thenable
          calls.push(String(name));
          return () => Promise.resolve(0);
        },
      },
    );
    const handlers = createArchiveJobHandlers(() => Promise.resolve(service as never));
    await handlers[SWEEP_RETENTION_JOB]?.(job(SWEEP_RETENTION_JOB));
    await handlers[EXPIRE_APPROVALS_JOB]?.(job(EXPIRE_APPROVALS_JOB));
    expect(calls).toEqual(['sweepRetention', 'expireStaleApprovals']);
  });

  it('the type of the job service excludes the deletion methods (source check)', () => {
    const src = readFileSync('src/modules/archive/jobs.ts', 'utf8');
    expect(src).toMatch(/Pick<ArchiveService, 'sweepRetention' \| 'expireStaleApprovals'>/);
    expect(src).not.toMatch(/executeDeletion|approveDeletion|requestDeletion|deleter|execute\(/);
  });

  it('the composition root registers no archive job other than the two sweeps and nothing named like deletion', () => {
    const src = readFileSync('src/composition/job-handlers.ts', 'utf8');
    const types = [...src.matchAll(/'(archive\.[a-z_]+)'/g)].map((m) => m[1]);
    expect(new Set(types)).toEqual(new Set([SWEEP_RETENTION_JOB, EXPIRE_APPROVALS_JOB]));
    expect(src.replace(/\/\*\*[\s\S]*?\*\//, '')).not.toMatch(/delet|purge|executeDeletion/i);
    const registry = createJobRegistry();
    registry.register(SWEEP_RETENTION_JOB, () => Promise.resolve());
    expect(
      Object.keys(createArchiveJobHandlers(() => Promise.reject(new Error('x')))).some((k) =>
        /delet|purge/.test(k),
      ),
    ).toBe(false);
  });

  it('the job runner route and cron entry never name an archive deletion handler', () => {
    const route = readFileSync('src/app/api/v1/internal/jobs/run/route.ts', 'utf8');
    expect(route).not.toMatch(/archive/);
  });
});
