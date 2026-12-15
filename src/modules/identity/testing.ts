/**
 * Test doubles for the identity module (TESTS ONLY — never imported by production code).
 * The fake `ops` deliberately does NOT re-implement the SQL rules: it applies whatever it is asked to and records
 * the call, so tests prove the APP layer refuses before reaching the database. It is not evidence about the SQL.
 */
import {
  appError,
  err,
  ok,
  type AccountStatus,
  type AppError,
  type AuthContext,
  type PermissionKey,
  type Result,
  type Role,
  type UserId,
} from '@/shared/contracts';
import { createInMemoryRateLimiter } from '@/platform/rate-limit';
import {
  createRecordingAuditService,
  createRecordingEventBus,
  makeAuthContext,
  newTestUserId,
} from '@/platform/testing';
import { decodeCursor, encodeCursor } from './domain/cursor';
import type { AccountRecord } from './domain/types';
import type { AuthGateway, IdentityRepository, SignInInput, SignUpInput } from './ports';
import { createIdentityService, type IdentityServiceDeps } from './service';

/** Apply only the DEFINED keys of a patch (exactOptionalPropertyTypes forbids `undefined` values). */
function merge<T extends object>(base: T, patch: object): T {
  return {
    ...base,
    ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)),
  };
}

export interface SeedAccount {
  id?: UserId;
  displayName?: string;
  role?: Role;
  accountStatus?: AccountStatus;
  createdAt?: string;
}

export function createMemoryIdentityRepository() {
  const accounts = new Map<UserId, AccountRecord>();
  const grants = new Map<UserId, Set<PermissionKey>>();
  let tick = 0;
  const repo: IdentityRepository & {
    accounts: Map<UserId, AccountRecord>;
    grants: Map<UserId, Set<PermissionKey>>;
    seed(a?: SeedAccount): AccountRecord;
  } = {
    accounts,
    grants,
    seed(a = {}) {
      tick += 1;
      const id = a.id ?? newTestUserId();
      const status = a.accountStatus ?? 'approved';
      const rec: AccountRecord = {
        id,
        displayName: a.displayName ?? `User ${tick}`,
        avatarUrl: null,
        role: a.role ?? 'member',
        accountStatus: status,
        preferredLocale: 'en',
        themePreference: 'system',
        createdAt: a.createdAt ?? new Date(Date.UTC(2026, 11, 1, 0, 0, tick)).toISOString(),
        approvedAt: status === 'approved' ? new Date(Date.UTC(2026, 11, 2)).toISOString() : null,
        statusReason: null,
        statusChangedAt: null,
      };
      accounts.set(id, rec);
      return rec;
    },
    getProfile: (id) => Promise.resolve(ok(accounts.get(id) ?? null)),
    updateProfile(id, patch) {
      const cur = accounts.get(id);
      if (cur === undefined)
        return Promise.resolve(err(appError('NOT_FOUND', 'resource.not_found')));
      const next: AccountRecord = merge(cur, patch);
      accounts.set(id, next);
      return Promise.resolve(ok(next));
    },
    listAccounts(q) {
      const cursor = decodeCursor(q.cursor);
      if (cursor === null)
        return Promise.resolve(err(appError('VALIDATION_FAILED', 'validation.failed')));
      let rows = [...accounts.values()].sort((a, b) =>
        a.createdAt === b.createdAt
          ? b.id.localeCompare(a.id)
          : b.createdAt.localeCompare(a.createdAt),
      );
      if (q.status !== undefined) rows = rows.filter((r) => r.accountStatus === q.status);
      if (q.role !== undefined) rows = rows.filter((r) => r.role === q.role);
      if (q.q !== undefined)
        rows = rows.filter((r) => r.displayName.toLowerCase().includes((q.q ?? '').toLowerCase()));
      if (cursor !== undefined) {
        rows = rows.filter(
          (r) =>
            r.createdAt < cursor.createdAt ||
            (r.createdAt === cursor.createdAt && r.id < cursor.id),
        );
      }
      const page = rows.slice(0, q.limit);
      const last = page[page.length - 1];
      return Promise.resolve(
        ok({
          items: page,
          nextCursor:
            rows.length > q.limit && last !== undefined
              ? encodeCursor({ createdAt: last.createdAt, id: last.id })
              : null,
        }),
      );
    },
    getAccount: (id) => Promise.resolve(ok(accounts.get(id) ?? null)),
    listActiveAdminGrants: (id) => Promise.resolve(ok([...(grants.get(id) ?? [])])),
    listDirectory(q) {
      const needle = q.q?.toLowerCase();
      const items = [...accounts.values()]
        .filter((a) => a.accountStatus === 'approved')
        .filter((a) => needle === undefined || a.displayName.toLowerCase().includes(needle))
        .slice(0, q.limit)
        .map((a) => ({ id: a.id, displayName: a.displayName, avatarUrl: null }));
      return Promise.resolve(ok(items));
    },
  };
  return repo;
}

export interface FakeAuthGateway extends AuthGateway {
  calls: string[];
  signedUp: SignUpInput[];
  signedIn: SignInInput[];
  /** Users that "exist": email -> { password, userId }. */
  users: Map<string, { password: string; userId: UserId }>;
  failNext: AppError | null;
}

export function createFakeAuthGateway(): FakeAuthGateway {
  const g: FakeAuthGateway = {
    calls: [],
    signedUp: [],
    signedIn: [],
    users: new Map(),
    failNext: null,
    signUp(input) {
      g.calls.push('signUp');
      g.signedUp.push(input);
      if (g.failNext !== null) {
        const e = g.failNext;
        g.failNext = null;
        return Promise.resolve(err(e));
      }
      if (g.users.has(input.email)) return Promise.resolve(err(appError('CONFLICT', 'conflict')));
      g.users.set(input.email, { password: input.password, userId: newTestUserId() });
      return Promise.resolve(ok({ confirmationRequired: true }));
    },
    signIn(input) {
      g.calls.push('signIn');
      g.signedIn.push(input);
      const u = g.users.get(input.email);
      if (u === undefined || u.password !== input.password) {
        return Promise.resolve(
          err(appError('UNAUTHENTICATED', 'identity.error.invalid_credentials')),
        );
      }
      return Promise.resolve(ok({ userId: u.userId }));
    },
    signOut(scope) {
      g.calls.push(`signOut:${scope}`);
      return Promise.resolve(ok(undefined));
    },
    requestPasswordReset(email) {
      g.calls.push(`reset:${email}`);
      if (g.failNext !== null) {
        const e = g.failNext;
        g.failNext = null;
        return Promise.resolve(err(e));
      }
      return Promise.resolve(ok(undefined));
    },
    updatePassword() {
      g.calls.push('updatePassword');
      return Promise.resolve(ok(undefined));
    },
    resendConfirmation(email) {
      g.calls.push(`resend:${email}`);
      return Promise.resolve(ok(undefined));
    },
    exchangeCodeForSession() {
      g.calls.push('exchange');
      return Promise.resolve(ok(undefined));
    },
  };
  return g;
}

export type FakeOps = IdentityServiceDeps['ops'] & {
  calls: { fn: string; args: unknown[] }[];
  failWith: AppError | null;
};

export function createFakeOps(repo: ReturnType<typeof createMemoryIdentityRepository>): FakeOps {
  const ops: FakeOps = {
    calls: [],
    failWith: null,
    setAccountStatus(ctx, userId, to, reason) {
      ops.calls.push({ fn: 'setAccountStatus', args: [ctx.userId, userId, to, reason] });
      if (ops.failWith !== null) return Promise.resolve(err(ops.failWith));
      const cur = repo.accounts.get(userId);
      if (cur === undefined)
        return Promise.resolve(err(appError('NOT_FOUND', 'resource.not_found')));
      repo.accounts.set(userId, { ...cur, accountStatus: to });
      return Promise.resolve(
        ok({ userId, from: cur.accountStatus, to, sessionsRevoked: to !== 'approved' }),
      );
    },
    changeRole(ctx, userId, to) {
      ops.calls.push({ fn: 'changeRole', args: [ctx.userId, userId, to] });
      if (ops.failWith !== null) return Promise.resolve(err(ops.failWith));
      const cur = repo.accounts.get(userId);
      if (cur === undefined)
        return Promise.resolve(err(appError('NOT_FOUND', 'resource.not_found')));
      repo.accounts.set(userId, { ...cur, role: to });
      return Promise.resolve(ok({ userId, from: cur.role, to }));
    },
    setAdminPermission(ctx, adminId, key, granted) {
      ops.calls.push({ fn: 'setAdminPermission', args: [ctx.userId, adminId, key, granted] });
      if (ops.failWith !== null) return Promise.resolve(err(ops.failWith));
      const set = repo.grants.get(adminId) ?? new Set<PermissionKey>();
      const had = set.has(key);
      if (granted) set.add(key);
      else set.delete(key);
      repo.grants.set(adminId, set);
      return Promise.resolve(ok({ adminId, permission: key, granted, changed: had !== granted }));
    },
    transferOwnership(ctx, newOwner, reauthAt) {
      ops.calls.push({
        fn: 'transferOwnership',
        args: [ctx.userId, newOwner, reauthAt.toISOString()],
      });
      if (ops.failWith !== null) return Promise.resolve(err(ops.failWith));
      return Promise.resolve(ok({ previousOwnerId: ctx.userId, newOwnerId: newOwner }));
    },
  };
  return ops;
}

export function createIdentityTestKit() {
  const repo = createMemoryIdentityRepository();
  const auth = createFakeAuthGateway();
  const ops = createFakeOps(repo);
  const audit = createRecordingAuditService();
  const events = createRecordingEventBus();
  const rateLimiter = createInMemoryRateLimiter();
  const service = createIdentityService({ repo, auth, ops, audit, events, rateLimiter });
  const ctxFor = (
    a: { id: UserId; role: Role; accountStatus: AccountStatus },
    permissions?: readonly PermissionKey[],
  ): AuthContext =>
    makeAuthContext({
      userId: a.id,
      role: a.role,
      accountStatus: a.accountStatus,
      ...(permissions ? { permissions } : {}),
    });
  return { repo, auth, ops, audit, events, rateLimiter, service, ctxFor };
}

export type IdentityTestKit = ReturnType<typeof createIdentityTestKit>;
export type { Result };
