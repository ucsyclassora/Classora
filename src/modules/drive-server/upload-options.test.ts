import { describe, expect, it } from 'vitest';
import {
  appError,
  err,
  ok,
  type AcademicYear,
  type AuthContext,
  type FilePurpose,
} from '@/shared/contracts';
import { makeAuthContext } from '@/platform/testing';
import { resolveUploadOptions, type UploadOptionsDeps } from './upload-options';

const YEAR = {
  id: '10000000-0000-4000-8000-000000000001',
  status: 'active',
} as unknown as AcademicYear;

function deps(
  over: Partial<{
    configured: boolean;
    owner: 'active' | 'error' | 'revoked' | null;
    year: AcademicYear | null;
    writable: boolean;
    member: boolean;
  }> = {},
): UploadOptionsDeps {
  const o = {
    configured: true,
    owner: 'active' as const,
    year: YEAR,
    writable: true,
    member: true,
    ...over,
  };
  return {
    driveConfigured: o.configured,
    ownerDrive: () => Promise.resolve(o.owner === null ? null : { status: o.owner }),
    classroom: {
      getActiveYear: () => Promise.resolve(o.year),
      isCurrentMember: () => Promise.resolve(o.member),
    },
    assertYearWritable: () =>
      Promise.resolve(o.writable ? ok(undefined) : err(appError('FORBIDDEN', 'year.archived'))),
  };
}

const run = async (ctx: AuthContext, purpose: FilePurpose, d: UploadOptionsDeps = deps()) => {
  const r = await resolveUploadOptions(ctx, purpose, d);
  if (!r.ok) throw new Error('unexpected error');
  return r.value;
};
const enabled = (v: Awaited<ReturnType<typeof run>>) =>
  v.options.filter((o) => o.enabled).map((o) => o.sharing);

describe('resolveUploadOptions', () => {
  it('offers exactly the option that matches what upload really does (default class -> class, Owner Drive)', async () => {
    const admin = makeAuthContext({ role: 'owner' });
    const v = await run(admin, 'library');
    expect(enabled(v)).toEqual(['class']);
    expect(v.defaultSharing).toBe('class');
  });

  it('default-private purposes offer only_me (still stored on the Owner Drive)', async () => {
    const teacher = makeAuthContext({ role: 'owner' });
    const v = await run(teacher, 'lesson_resource');
    expect(enabled(v)).toEqual(['only_me']);
    expect(v.options.find((o) => o.sharing === 'only_me')?.storageTarget).toBe('owner_drive');
  });

  it('never offers personal_drive storage or a subject audience (files ignores `sharing`)', async () => {
    for (const purpose of [
      'library',
      'lesson_resource',
      'avatar',
      'note_attachment',
      'submission',
    ] as const) {
      const v = await run(makeAuthContext({ role: 'owner' }), purpose);
      expect(v.options.every((o) => o.storageTarget === 'owner_drive')).toBe(true);
      expect(v.options.find((o) => o.sharing === 'subject')?.enabled).toBe(false);
    }
  });

  it('a member without the upload permission gets nothing (NOT_ALLOWED)', async () => {
    const member = makeAuthContext({ role: 'member', permissions: [] });
    const v = await run(member, 'library');
    expect(enabled(v)).toEqual([]);
    expect(v.defaultSharing).toBeNull();
    expect(v.options.every((o) => o.disabledReason === 'NOT_ALLOWED')).toBe(true);
  });

  it('a pending account gets nothing', async () => {
    const v = await run(makeAuthContext({ accountStatus: 'pending' }), 'note_attachment');
    expect(enabled(v)).toEqual([]);
  });

  it('a non-member cannot upload a year-scoped purpose; a member can; avatar is year-independent', async () => {
    const m = makeAuthContext({ role: 'member' });
    expect(enabled(await run(m, 'note_attachment', deps({ member: false })))).toEqual([]);
    expect(enabled(await run(m, 'note_attachment', deps({ member: true })))).toEqual(['only_me']);
    expect(enabled(await run(m, 'avatar', deps({ member: false, year: null })))).toEqual(['class']);
  });

  it('no active year or an archived (read-only) year disables year-scoped purposes', async () => {
    const m = makeAuthContext({ role: 'member' });
    expect(enabled(await run(m, 'submission', deps({ year: null })))).toEqual([]);
    expect(enabled(await run(m, 'submission', deps({ writable: false })))).toEqual([]);
  });

  it('Owner Drive missing / in error / revoked / Drive not configured -> OWNER_DRIVE_UNAVAILABLE on the matching option', async () => {
    const m = makeAuthContext({ role: 'member' });
    for (const d of [
      deps({ owner: null }),
      deps({ owner: 'error' }),
      deps({ owner: 'revoked' }),
      deps({ configured: false }),
    ]) {
      const v = await run(m, 'note_attachment', d);
      expect(enabled(v)).toEqual([]);
      expect(v.options.find((o) => o.sharing === 'only_me')?.disabledReason).toBe(
        'OWNER_DRIVE_UNAVAILABLE',
      );
    }
  });

  it('does not even look up the Owner Drive when Drive is not configured', async () => {
    let called = false;
    const d = {
      ...deps({ configured: false }),
      ownerDrive: () => {
        called = true;
        return Promise.resolve(null);
      },
    };
    await run(makeAuthContext({ role: 'member' }), 'note_attachment', d);
    expect(called).toBe(false);
  });
});
