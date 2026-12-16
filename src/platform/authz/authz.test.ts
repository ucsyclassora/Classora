import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_STATUSES,
  PERMISSION_KEYS,
  ROLES,
  appError,
  err,
  ok,
  type AcademicYearId,
  type AccountStatus,
  type Role,
} from '@/shared/contracts';
import { defaultPermissionsFor, makeAuthContext } from '../testing';
import {
  createAuthorizationService,
  decodeJwtPayload,
  lastAuthenticatedAt,
  outranks,
  requireAnyPermission,
  requireApproved,
  requireOwner,
  requirePermission,
  requireRecentReauth,
  type AuthzDb,
  type YearStatus,
} from './index';

const USER = '00000000-0000-4000-8000-0000000000aa';

describe('account-status gating (every non-approved status is denied)', () => {
  const expected: Record<AccountStatus, string> = {
    approved: 'OK',
    pending: 'ACCOUNT_PENDING',
    rejected: 'ACCOUNT_REJECTED',
    suspended: 'ACCOUNT_SUSPENDED',
    disabled: 'ACCOUNT_DISABLED',
  };
  for (const status of ACCOUNT_STATUSES) {
    it(`requireApproved: ${status}`, () => {
      const r = requireApproved(makeAuthContext({ accountStatus: status }));
      expect(r.ok ? 'OK' : r.error.code).toBe(expected[status]);
    });
  }
  it('a non-approved account never passes a permission check even if the set were non-empty', () => {
    const ctx = makeAuthContext({
      role: 'owner',
      accountStatus: 'suspended',
      permissions: ['audit.view'],
    });
    const r = requirePermission(ctx, 'audit.view');
    expect(r.ok ? 'OK' : r.error.code).toBe('ACCOUNT_SUSPENDED');
  });
});

describe('permissions', () => {
  it('Owner holds every key; Senior Admin only defaults; Admin and Member none', () => {
    expect(defaultPermissionsFor('owner').size).toBe(PERMISSION_KEYS.length);
    const senior = defaultPermissionsFor('senior_admin');
    expect(senior.has('audit.view')).toBe(true);
    expect(senior.has('years.archive')).toBe(false);
    expect(senior.has('roles.appoint_senior_admin')).toBe(false);
    expect(senior.has('archive.approve_deletion')).toBe(false);
    expect(defaultPermissionsFor('admin').size).toBe(0);
    expect(defaultPermissionsFor('member').size).toBe(0);
    expect(defaultPermissionsFor('owner', 'pending').size).toBe(0);
  });
  it('requirePermission allows only held keys', () => {
    const ctx = makeAuthContext({ role: 'admin', permissions: ['lessons.manage'] });
    expect(requirePermission(ctx, 'lessons.manage').ok).toBe(true);
    const denied = requirePermission(ctx, 'grades.manage');
    expect(denied.ok ? 'OK' : denied.error.code).toBe('FORBIDDEN');
  });
  it('requireAnyPermission and requireOwner', () => {
    const admin = makeAuthContext({ role: 'admin', permissions: ['lessons.manage'] });
    expect(requireAnyPermission(admin, ['grades.manage', 'lessons.manage']).ok).toBe(true);
    expect(requireAnyPermission(admin, ['grades.manage']).ok).toBe(false);
    expect(requireOwner(admin).ok).toBe(false);
    expect(requireOwner(makeAuthContext({ role: 'owner' })).ok).toBe(true);
  });
  it('rank rule is strict for every role pair (INV-06)', () => {
    const order: Role[] = ['member', 'admin', 'senior_admin', 'owner'];
    for (const actor of ROLES) {
      for (const target of ROLES) {
        const expected = order.indexOf(actor) > order.indexOf(target);
        expect(outranks(makeAuthContext({ role: actor }), target)).toBe(expected);
      }
    }
  });
});

describe('re-authentication freshness', () => {
  const now = new Date('2026-12-10T10:00:00Z');
  it('reads the latest amr timestamp', () => {
    const d = lastAuthenticatedAt([
      { method: 'password', timestamp: 1_000 },
      { method: 'otp', timestamp: 2_000 },
    ]);
    expect(d?.getTime()).toBe(2_000_000);
    expect(lastAuthenticatedAt(undefined)).toBeNull();
    expect(lastAuthenticatedAt([{ method: 'x' }])).toBeNull();
  });
  it('accepts <= 10 minutes and rejects older, missing or future timestamps', () => {
    expect(requireRecentReauth(new Date(now.getTime() - 5 * 60_000), now).ok).toBe(true);
    const old = requireRecentReauth(new Date(now.getTime() - 11 * 60_000), now);
    expect(old.ok ? 'OK' : old.error.code).toBe('REAUTH_REQUIRED');
    expect(requireRecentReauth(null, now).ok).toBe(false);
    expect(requireRecentReauth(new Date(now.getTime() + 10 * 60_000), now).ok).toBe(false);
  });
  it('decodes a JWT payload without verifying it (identity is verified elsewhere)', () => {
    const payload = Buffer.from(
      JSON.stringify({ amr: [{ method: 'password', timestamp: 5 }] }),
    ).toString('base64url');
    expect(decodeJwtPayload(`h.${payload}.s`)).toEqual({
      amr: [{ method: 'password', timestamp: 5 }],
    });
    expect(decodeJwtPayload('garbage')).toBeNull();
  });
});

describe('createAuthorizationService', () => {
  const req = new Request('http://localhost/x');
  const make = (
    row: unknown,
    opts: { user?: string | null; year?: YearStatus | null } = {},
  ): ReturnType<typeof createAuthorizationService> => {
    const db: AuthzDb = {
      getAuthenticatedUserId: () =>
        Promise.resolve(
          opts.user === null
            ? err(appError('UNAUTHENTICATED', 'auth.unauthenticated'))
            : ok(opts.user ?? USER),
        ),
      loadAuthContextRow: () => Promise.resolve(ok(row)),
      readYearStatus: () => Promise.resolve(ok(opts.year === undefined ? 'active' : opts.year)),
    };
    return createAuthorizationService(db);
  };
  const row = (status: AccountStatus, permissions: string[] = []) => [
    { role: 'admin', account_status: status, permissions },
  ];

  it('builds the context from DB-resolved data and drops unknown permission keys', async () => {
    const r = await make(row('approved', ['lessons.manage', 'not.a_key'])).getContext(req);
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.value.role).toBe('admin');
      expect(r.value.permissions.has('lessons.manage')).toBe(true);
      expect(r.value.permissions.size).toBe(1);
    }
  });
  it('unauthenticated callers get UNAUTHENTICATED', async () => {
    const r = await make(row('approved'), { user: null }).getContext(req);
    expect(r.ok ? 'OK' : r.error.code).toBe('UNAUTHENTICATED');
  });
  it('a malformed or missing context row is treated as unauthenticated (fail closed)', async () => {
    const r = await make([]).getContext(req);
    expect(r.ok ? 'OK' : r.error.code).toBe('UNAUTHENTICATED');
    const bad = await make([
      { role: 'god', account_status: 'approved', permissions: [] },
    ]).getContext(req);
    expect(bad.ok ? 'OK' : bad.error.code).toBe('UNAUTHENTICATED');
  });
  it('getContext enforces approval; onboarding context allows pending/rejected/suspended but never disabled', async () => {
    for (const [status, code] of [
      ['pending', 'ACCOUNT_PENDING'],
      ['rejected', 'ACCOUNT_REJECTED'],
      ['suspended', 'ACCOUNT_SUSPENDED'],
      ['disabled', 'ACCOUNT_DISABLED'],
    ] as const) {
      const svc = make(row(status));
      const strict = await svc.getContext(req);
      expect(strict.ok ? 'OK' : strict.error.code).toBe(code);
      const onboarding = await svc.getOnboardingContext(req);
      expect(onboarding.ok).toBe(status !== 'disabled');
    }
  });
  it('assertYearWritable returns ARCHIVE_READ_ONLY unless the year is active', async () => {
    const year = '00000000-0000-4000-8000-0000000000bb' as AcademicYearId;
    expect((await make(row('approved'), { year: 'active' }).assertYearWritable(year)).ok).toBe(
      true,
    );
    for (const status of ['archived', 'planned'] as const) {
      const r = await make(row('approved'), { year: status }).assertYearWritable(year);
      expect(r.ok ? 'OK' : r.error.code).toBe('ARCHIVE_READ_ONLY');
    }
    const missing = await make(row('approved'), { year: null }).assertYearWritable(year);
    expect(missing.ok ? 'OK' : missing.error.code).toBe('NOT_FOUND');
  });
});
