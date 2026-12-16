/**
 * Test doubles for module accounts (Stage 2). Import as `@/platform/testing` from TESTS ONLY.
 * Nothing here talks to a database; it exists so modules never re-implement or copy shared types.
 */
import {
  PERMISSION_CATALOG,
  PERMISSION_KEYS,
  UserId,
  type AccountStatus,
  type AuditEventInput,
  type AuditService,
  type AuthContext,
  type DomainEvent,
  type EventBus,
  type PermissionKey,
  type Role,
} from '@/shared/contracts';
import { createInMemoryEventBus } from '../events';

let counter = 0;
/** A valid, unique UserId for tests. */
export function newTestUserId(): UserId {
  counter += 1;
  return UserId.parse(`00000000-0000-4000-8000-${counter.toString().padStart(12, '0')}`);
}

/** Mirrors the database rule (`private.effective_permissions`): Owner all, Senior Admin defaults, others none. */
export function defaultPermissionsFor(
  role: Role,
  status: AccountStatus = 'approved',
): ReadonlySet<PermissionKey> {
  if (status !== 'approved') return new Set();
  if (role === 'owner') return new Set(PERMISSION_KEYS);
  if (role === 'senior_admin')
    return new Set(PERMISSION_KEYS.filter((k) => PERMISSION_CATALOG[k].seniorAdminDefault));
  return new Set();
}

export function makeAuthContext(
  overrides: Partial<{
    userId: UserId;
    role: Role;
    accountStatus: AccountStatus;
    permissions: readonly PermissionKey[];
    requestId: string;
  }> = {},
): AuthContext {
  const role = overrides.role ?? 'member';
  const accountStatus = overrides.accountStatus ?? 'approved';
  return {
    userId: overrides.userId ?? newTestUserId(),
    role,
    accountStatus,
    permissions: overrides.permissions
      ? new Set(overrides.permissions)
      : defaultPermissionsFor(role, accountStatus),
    requestId: overrides.requestId ?? 'test-request-id',
  };
}

export interface RecordingAuditService extends AuditService {
  readonly events: { actor: string; event: AuditEventInput }[];
}

export function createRecordingAuditService(): RecordingAuditService {
  const events: { actor: string; event: AuditEventInput }[] = [];
  return {
    events,
    record(ctx, event) {
      events.push({ actor: ctx === 'system' ? 'system' : ctx.userId, event });
      return Promise.resolve();
    },
  };
}

export interface RecordingEventBus extends EventBus {
  readonly published: DomainEvent[];
}

export function createRecordingEventBus(): RecordingEventBus {
  const inner = createInMemoryEventBus();
  const published: DomainEvent[] = [];
  return {
    published,
    subscribe: (type, handler) => {
      inner.subscribe(type, handler);
    },
    async publish(event) {
      published.push(event);
      await inner.publish(event);
    },
  };
}
