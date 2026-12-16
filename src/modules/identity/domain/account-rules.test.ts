import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_STATUSES,
  type AccountStatus,
  type PermissionKey,
  type Role,
} from '@/shared/contracts';
import { makeAuthContext, newTestUserId } from '@/platform/testing';
import {
  DELEGABLE_KEYS,
  evaluatePermissionGrant,
  evaluateRoleChange,
  evaluateStatusChange,
  requiredPermissionForRoleChange,
  requiredPermissionForStatusChange,
  type TargetAccount,
} from './account-rules';

const target = (
  role: Role = 'member',
  accountStatus: AccountStatus = 'pending',
): TargetAccount => ({ id: newTestUserId(), role, accountStatus });
const code = (d: { allowed: boolean; error?: { code: string } }): string =>
  d.allowed ? 'ALLOWED' : (d.error?.code ?? '?');

describe('legal account-status transitions (mirror of ops.set_account_status)', () => {
  const legal: Record<string, PermissionKey> = {
    'pending>approved': 'accounts.approve',
    'pending>rejected': 'accounts.reject',
    'approved>suspended': 'accounts.suspend',
    'suspended>approved': 'accounts.reactivate',
    'approved>disabled': 'accounts.disable',
    'suspended>disabled': 'accounts.disable',
    'disabled>approved': 'accounts.disable',
  };
  for (const from of ACCOUNT_STATUSES) {
    for (const to of ACCOUNT_STATUSES) {
      it(`${from} -> ${to}`, () => {
        expect(requiredPermissionForStatusChange(from, to)).toBe(legal[`${from}>${to}`] ?? null);
      });
    }
  }
});

describe('evaluateStatusChange', () => {
  const senior = () => makeAuthContext({ role: 'senior_admin' });

  it('a Senior Admin may approve a pending member', () => {
    const d = evaluateStatusChange(senior(), target(), 'approved');
    expect(d.allowed).toBe(true);
    if (d.allowed) expect(d.permission).toBe('accounts.approve');
  });

  it('an Admin holding the delegated permission may approve', () => {
    const admin = makeAuthContext({
      role: 'admin',
      permissions: ['accounts.approve', 'accounts.view'],
    });
    expect(evaluateStatusChange(admin, target(), 'approved').allowed).toBe(true);
  });

  it('an Admin without the permission is denied and the denial is auditable', () => {
    const admin = makeAuthContext({ role: 'admin', permissions: ['accounts.view'] });
    const d = evaluateStatusChange(admin, target(), 'approved');
    expect(code(d)).toBe('FORBIDDEN');
    if (!d.allowed) expect(d.auditAction).toBe('authz.denied.account_status');
  });

  it('nobody changes their own status', () => {
    const me = makeAuthContext({ role: 'senior_admin' });
    const d = evaluateStatusChange(
      me,
      { id: me.userId, role: 'senior_admin', accountStatus: 'approved' },
      'suspended',
    );
    expect(code(d)).toBe('FORBIDDEN');
  });

  it('the Owner is protected from everyone, including Senior Admins', () => {
    const d = evaluateStatusChange(senior(), target('owner', 'approved'), 'suspended');
    expect(code(d)).toBe('OWNER_PROTECTED');
    if (!d.allowed) expect(d.auditAction).toBe('authz.denied.owner_protection');
  });

  it('a Senior Admin cannot act on another Senior Admin (strict rank rule)', () => {
    expect(
      code(evaluateStatusChange(senior(), target('senior_admin', 'approved'), 'suspended')),
    ).toBe('FORBIDDEN');
  });

  it('an illegal transition is a CONFLICT for account managers but FORBIDDEN (no oracle) for others', () => {
    expect(code(evaluateStatusChange(senior(), target('member', 'rejected'), 'approved'))).toBe(
      'CONFLICT',
    );
    const noView = makeAuthContext({ role: 'admin', permissions: ['accounts.approve'] });
    expect(code(evaluateStatusChange(noView, target('member', 'rejected'), 'approved'))).toBe(
      'FORBIDDEN',
    );
  });

  it('a non-approved actor is rejected with the matching ACCOUNT_* code', () => {
    for (const [status, expected] of [
      ['pending', 'ACCOUNT_PENDING'],
      ['rejected', 'ACCOUNT_REJECTED'],
      ['suspended', 'ACCOUNT_SUSPENDED'],
      ['disabled', 'ACCOUNT_DISABLED'],
    ] as const) {
      const actor = makeAuthContext({
        role: 'senior_admin',
        accountStatus: status,
        permissions: ['accounts.approve', 'accounts.view'],
      });
      expect(code(evaluateStatusChange(actor, target(), 'approved'))).toBe(expected);
    }
  });
});

describe('evaluateRoleChange', () => {
  it('maps each transition to the catalog permission', () => {
    expect(requiredPermissionForRoleChange('member', 'admin')).toBe('roles.appoint_admin');
    expect(requiredPermissionForRoleChange('admin', 'member')).toBe('roles.remove_admin');
    expect(requiredPermissionForRoleChange('member', 'senior_admin')).toBe(
      'roles.appoint_senior_admin',
    );
    expect(requiredPermissionForRoleChange('senior_admin', 'member')).toBe(
      'roles.remove_senior_admin',
    );
  });

  it('a Senior Admin may appoint an Admin but never a Senior Admin', () => {
    const senior = makeAuthContext({ role: 'senior_admin' });
    expect(evaluateRoleChange(senior, target('member', 'approved'), 'admin').allowed).toBe(true);
    const d = evaluateRoleChange(senior, target('member', 'approved'), 'senior_admin');
    expect(code(d)).toBe('FORBIDDEN');
    if (!d.allowed) expect(d.auditAction).toBe('authz.denied.role_change');
  });

  it('only the Owner appoints and removes Senior Admins', () => {
    const owner = makeAuthContext({ role: 'owner' });
    expect(evaluateRoleChange(owner, target('member', 'approved'), 'senior_admin').allowed).toBe(
      true,
    );
    expect(evaluateRoleChange(owner, target('senior_admin', 'approved'), 'member').allowed).toBe(
      true,
    );
  });

  it('a Senior Admin cannot escalate themselves or touch the Owner', () => {
    const senior = makeAuthContext({ role: 'senior_admin' });
    expect(
      code(
        evaluateRoleChange(
          senior,
          { id: senior.userId, role: 'senior_admin', accountStatus: 'approved' },
          'admin',
        ),
      ),
    ).toBe('FORBIDDEN');
    expect(code(evaluateRoleChange(senior, target('owner', 'approved'), 'member'))).toBe(
      'OWNER_PROTECTED',
    );
  });

  it('an Admin cannot change any role, even with unrelated permissions', () => {
    const admin = makeAuthContext({
      role: 'admin',
      permissions: ['accounts.view', 'accounts.approve'],
    });
    expect(code(evaluateRoleChange(admin, target('member', 'approved'), 'admin'))).toBe(
      'FORBIDDEN',
    );
  });

  it('refuses pointless and unsafe appointments', () => {
    const owner = makeAuthContext({ role: 'owner' });
    expect(code(evaluateRoleChange(owner, target('admin', 'approved'), 'admin'))).toBe('CONFLICT');
    expect(code(evaluateRoleChange(owner, target('member', 'pending'), 'admin'))).toBe(
      'PRECONDITION_FAILED',
    );
  });

  it("'owner' as a destination is refused even if it slipped past the schema", () => {
    const owner = makeAuthContext({ role: 'owner' });
    expect(code(evaluateRoleChange(owner, target('member', 'approved'), 'owner' as never))).toBe(
      'OWNER_PROTECTED',
    );
  });
});

describe('evaluatePermissionGrant (bounded authority, D-007)', () => {
  const adminTarget = () => target('admin', 'approved');

  it('the Owner and Senior Admins may delegate delegable keys they hold', () => {
    expect(
      evaluatePermissionGrant(
        makeAuthContext({ role: 'owner' }),
        adminTarget(),
        'lessons.manage',
        true,
      ).allowed,
    ).toBe(true);
    expect(
      evaluatePermissionGrant(
        makeAuthContext({ role: 'senior_admin' }),
        adminTarget(),
        'lessons.manage',
        true,
      ).allowed,
    ).toBe(true);
  });

  it('a Senior Admin cannot grant what they do not hold', () => {
    const senior = makeAuthContext({
      role: 'senior_admin',
      permissions: ['admins.manage_permissions'],
    });
    expect(code(evaluatePermissionGrant(senior, adminTarget(), 'lessons.manage', true))).toBe(
      'FORBIDDEN',
    );
  });

  it('owner-only and non-delegable keys can never be granted, even by the Owner', () => {
    const owner = makeAuthContext({ role: 'owner' });
    for (const key of [
      'ownership.transfer',
      'roles.appoint_senior_admin',
      'years.archive',
      'archive.approve_deletion',
      'years.manage',
      'audit.view',
    ] as const) {
      expect(code(evaluatePermissionGrant(owner, adminTarget(), key, true))).toBe('FORBIDDEN');
    }
  });

  it('an Admin cannot delegate, and nobody manages their own permissions', () => {
    const admin = makeAuthContext({
      role: 'admin',
      permissions: ['admins.manage_permissions', 'lessons.manage'],
    });
    expect(code(evaluatePermissionGrant(admin, adminTarget(), 'lessons.manage', true))).toBe(
      'FORBIDDEN',
    );
    const owner = makeAuthContext({ role: 'owner' });
    expect(
      code(
        evaluatePermissionGrant(
          owner,
          { id: owner.userId, role: 'admin', accountStatus: 'approved' },
          'lessons.manage',
          true,
        ),
      ),
    ).toBe('FORBIDDEN');
  });

  it('only Admins receive delegated permissions', () => {
    expect(
      code(
        evaluatePermissionGrant(
          makeAuthContext({ role: 'owner' }),
          target('member', 'approved'),
          'lessons.manage',
          true,
        ),
      ),
    ).toBe('PRECONDITION_FAILED');
  });

  it('revocation is always allowed for an authorized manager', () => {
    expect(
      evaluatePermissionGrant(
        makeAuthContext({ role: 'senior_admin' }),
        adminTarget(),
        'lessons.manage',
        false,
      ).allowed,
    ).toBe(true);
  });

  it('the delegable key set matches the catalog (no owner-only key)', () => {
    expect(DELEGABLE_KEYS).toContain('lessons.manage');
    expect(DELEGABLE_KEYS).not.toContain('years.archive');
    expect(DELEGABLE_KEYS).not.toContain('ownership.transfer');
  });
});
