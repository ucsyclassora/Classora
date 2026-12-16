/** Fake ports for notification tests. Test support only. */
import {
  AcademicYearId,
  appError,
  err,
  ok,
  type AcademicYear,
  type AuthContext,
  type UserId,
} from '@/shared/contracts';
import { requireApproved, requirePermission } from '@/platform/authz';
import type { IdempotencyStore, StoredIdempotency } from '@/platform/idempotency';
import { createInMemoryRateLimiter } from '@/platform/rate-limit';
import { createRecordingAuditService, makeAuthContext } from '@/platform/testing';
import { createNotificationService } from '../service';
import { createMemoryNotificationRepository } from './memory-notification-repository';

export const uuid = (n: number): string =>
  `30000000-0000-4000-8000-${n.toString().padStart(12, '0')}`;
export const YEAR = AcademicYearId.parse(uuid(1));

function memoryIdempotency(): IdempotencyStore {
  const records = new Map<string, StoredIdempotency>();
  const key = (r: { actorId: string; scope: string; key: string }) =>
    `${r.actorId}|${r.scope}|${r.key}`;
  return {
    reserve(args) {
      const existing = records.get(key(args));
      if (existing !== undefined) return Promise.resolve({ created: false as const, existing });
      records.set(key(args), {
        requestHash: args.requestHash,
        responseStatus: null,
        responseBody: null,
      });
      return Promise.resolve({ created: true as const });
    },
    finish(args) {
      const record = records.get(key(args));
      if (record !== undefined) {
        record.responseStatus = args.status;
        record.responseBody = args.body;
      }
      return Promise.resolve();
    },
    release(args) {
      records.delete(key(args));
      return Promise.resolve();
    },
  };
}

export function createNotificationWorld() {
  let clock = Date.parse('2026-12-11T03:00:00.000Z');
  let seq = 1000;
  let status: AcademicYear['status'] = 'active';
  const members = new Set<UserId>();
  const unapproved = new Set<UserId>();
  const year = (): AcademicYear => ({
    id: YEAR,
    label: '2026',
    startsOn: '2026-01-01',
    endsOn: '2026-12-31',
    status,
    archivedAt: status === 'archived' ? '2026-12-01T00:00:00.000Z' : null,
  });
  const repo = createMemoryNotificationRepository();
  const audit = createRecordingAuditService();
  const notifications = createNotificationService({
    repo,
    directory: {
      isApproved: (u) => Promise.resolve(!unapproved.has(u)),
      listYearMemberIds: () => Promise.resolve([...members]),
    },
    classroom: {
      getActiveYear: () => Promise.resolve(status === 'active' ? year() : null),
      getYear: () => Promise.resolve(year()),
      isCurrentMember: (u) => Promise.resolve(members.has(u)),
      wasMember: (u) => Promise.resolve(members.has(u)),
      isYearWritable: () => Promise.resolve(status === 'active'),
      isEnrolled: () => Promise.resolve(false),
    },
    authz: {
      requireApproved,
      requirePermission,
      assertYearWritable: () =>
        Promise.resolve(
          status === 'active'
            ? ok(undefined)
            : err(appError('ARCHIVE_READ_ONLY', 'year.read_only')),
        ),
    },
    audit,
    rateLimiter: createInMemoryRateLimiter(() => clock),
    idempotency: memoryIdempotency(),
    now: () => new Date((clock += 1)),
    newId: () => uuid((seq += 1)),
  });

  return {
    notifications,
    repo,
    audit,
    archive() {
      status = 'archived';
    },
    suspend(user: UserId) {
      unapproved.add(user);
    },
    /** Register an existing context (from another module's world) as a class member. */
    adopt(ctx: AuthContext) {
      members.add(ctx.userId);
      return ctx;
    },
    member(overrides: Parameters<typeof makeAuthContext>[0] = {}): AuthContext {
      const ctx = makeAuthContext(overrides);
      members.add(ctx.userId);
      if (ctx.accountStatus !== 'approved') unapproved.add(ctx.userId);
      return ctx;
    },
  };
}
