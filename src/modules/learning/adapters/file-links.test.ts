import { describe, expect, it } from 'vitest';
import { getLearningFileResolvers } from '../server';
import { listLearningFileLinks } from './file-links';
import { createLearningServerOps } from './ops-learning';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function fake(data: unknown) {
  const b: unknown = new Proxy(
    {},
    {
      get: (_t, p) =>
        p === 'then' ? (r: (v: unknown) => unknown) => r({ data, error: null }) : () => b,
    },
  );
  return { from: () => b } as never;
}

describe('learning file links', () => {
  it('drops resources of a deleted lesson', async () => {
    const rows = [
      { file_id: id(1), academic_year_id: id(9), lessons: { deleted_at: null } },
      {
        file_id: id(2),
        academic_year_id: id(9),
        lessons: { deleted_at: '2026-12-01T00:00:00+00:00' },
      },
    ];
    expect((await listLearningFileLinks(fake(rows), 'lesson', id(3))).map((l) => l.fileId)).toEqual(
      [id(1)],
    );
  });

  it('carries the submit time for submission versions', async () => {
    const rows = [
      {
        file_id: id(1),
        academic_year_id: id(9),
        submission_versions: { submitted_at: '2026-12-01T10:00:00+00:00' },
      },
    ];
    const [link] = await listLearningFileLinks(fake(rows), 'submission_version', id(3));
    expect(link?.submittedAt).toBe('2026-12-01T10:00:00.000Z');
  });
});

describe('learning file-reference resolvers', () => {
  it('registers all three types; assignment files have no storage and grant nothing', async () => {
    const asked: unknown[] = [];
    const client = {
      schema: () => ({
        rpc: (_fn: string, args: unknown) => {
          asked.push(args);
          return Promise.resolve({ data: true, error: null });
        },
      }),
    } as never;
    const resolvers = getLearningFileResolvers(() => createLearningServerOps(() => client));
    expect(resolvers.map((r) => r.referenceType)).toEqual([
      'lesson_resource',
      'assignment_resource',
      'submission_version',
    ]);
    const results = [];
    for (const r of resolvers)
      results.push(await r.canReadViaReference(id(1) as never, id(2) as never));
    expect(results).toEqual([true, false, true]);
    expect(asked).toEqual([
      { p_user: id(1), p_kind: 'lesson_resource', p_file: id(2) },
      { p_user: id(1), p_kind: 'submission_version', p_file: id(2) },
    ]);
  });
});
