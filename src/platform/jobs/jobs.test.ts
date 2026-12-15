import { describe, expect, it } from 'vitest';
import { createLogger } from '../logging';
import {
  createJobRegistry,
  processDueJobs,
  verifyCronAuthorization,
  type ClaimedJob,
  type JobStore,
} from './index';

const SECRET = 's'.repeat(40);

describe('cron authorization', () => {
  it('accepts only the exact bearer secret', () => {
    expect(verifyCronAuthorization(`Bearer ${SECRET}`, SECRET)).toBe(true);
    expect(verifyCronAuthorization(`Bearer ${SECRET}x`, SECRET)).toBe(false);
    expect(verifyCronAuthorization(SECRET, SECRET)).toBe(false);
    expect(verifyCronAuthorization(null, SECRET)).toBe(false);
  });
  it('fails closed when the secret is unset or too short', () => {
    expect(verifyCronAuthorization('Bearer anything', undefined)).toBe(false);
    expect(verifyCronAuthorization('Bearer short', 'short')).toBe(false);
  });
});

const job = (id: string, type: string): ClaimedJob => ({
  id,
  job_type: type,
  dedupe_key: id,
  payload: {},
  attempts: 1,
});

function fakeStore(
  jobs: ClaimedJob[],
): JobStore & { completed: string[]; failed: { id: string; error: string }[] } {
  const completed: string[] = [];
  const failed: { id: string; error: string }[] = [];
  return {
    completed,
    failed,
    claim: () => Promise.resolve(jobs),
    complete: (id) => {
      completed.push(id);
      return Promise.resolve();
    },
    fail: (id, error) => {
      failed.push({ id, error });
      return Promise.resolve();
    },
  };
}

describe('processDueJobs', () => {
  const logger = createLogger({ sink: () => undefined });
  it('runs handlers, completes successes and fails unknown types and throwing handlers with sanitized errors', async () => {
    const registry = createJobRegistry();
    registry.register('ok', () => Promise.resolve());
    registry.register('boom', () => Promise.reject(new Error('fail Bearer topsecrettoken123')));
    const store = fakeStore([job('1', 'ok'), job('2', 'boom'), job('3', 'unknown')]);
    const summary = await processDueJobs({ store, registry, logger });
    expect(summary).toEqual({ claimed: 3, succeeded: 1, failed: 2 });
    expect(store.completed).toEqual(['1']);
    expect(store.failed.map((f) => f.id)).toEqual(['2', '3']);
    expect(store.failed.some((f) => f.error.includes('topsecrettoken123'))).toBe(false);
    expect(store.failed.every((f) => f.error.length <= 500)).toBe(true);
  });
  it('refuses duplicate handler registration', () => {
    const registry = createJobRegistry();
    registry.register('x', () => Promise.resolve());
    expect(() => registry.register('x', () => Promise.resolve())).toThrow();
  });
});
