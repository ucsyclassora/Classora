import {
  appError,
  err,
  ok,
  type AppError,
  type AuthContext,
  type Result,
  type UserId,
} from '@/shared/contracts';
import {
  driveRouteMismatch,
  ownerDriveUnavailable,
  personalDriveNotConnected,
} from '../errors';
import type {
  DriveConnectionRecord,
  DriveConnectionScope,
  DriveConnectionStore,
  DriveGateway,
} from '../types';

/**
 * Two-destination storage routing (integration policy §5).
 *
 *   privacy "shared"  -> storage_type "owner_drive"    (the Owner's connected Google Drive)
 *   privacy "private" -> storage_type "personal_drive" (the UPLOADING MEMBER's own connected Google Drive)
 *
 * The destination is derived ONLY from (a) the authenticated user and (b) the privacy intent. It is never read
 * from a request body, and it is never inferred from the parent Subject/folder. There is NO fallback in either
 * direction: a missing Personal Drive stops the upload; an unusable Owner Drive stops the upload.
 */
export const STORAGE_TYPES = ['owner_drive', 'personal_drive'] as const;
export type StorageType = (typeof STORAGE_TYPES)[number];

export const STORAGE_PRIVACY = ['shared', 'private'] as const;
export type StoragePrivacy = (typeof STORAGE_PRIVACY)[number];

export const storageTypeForPrivacy = (privacy: StoragePrivacy): StorageType =>
  privacy === 'shared' ? 'owner_drive' : 'personal_drive';

export const privacyForStorageType = (type: StorageType): StoragePrivacy =>
  type === 'owner_drive' ? 'shared' : 'private';

/** The persisted routing facts of a file (conceptual `storage_type`, `storage_owner_id`, `drive_connection_id`). */
export interface StoragePlacement {
  readonly storageType: StorageType;
  /** Identity whose Google Drive holds the bytes: the Owner, or the uploading member. */
  readonly storageOwnerId: UserId;
  /** The exact OAuth connection used when the file was uploaded (provenance; see reconnect rule below). */
  readonly driveConnectionId: string;
}

/** A resolved destination: the placement to persist plus a gateway bound to exactly that connection. */
export interface StorageRoute extends StoragePlacement {
  readonly gateway: DriveGateway;
}

export interface DriveRouter {
  /**
   * Destination for a NEW upload by `ctx`. Fails closed:
   *  - `private` without an active Personal connection of `ctx.userId` -> PRECONDITION_FAILED drive.personal_not_connected
   *  - `shared` without an active Owner connection                    -> SERVICE_UNAVAILABLE drive.owner_unavailable
   */
  routeUpload(ctx: AuthContext, privacy: StoragePrivacy): Promise<Result<StorageRoute, AppError>>;
  /**
   * Gateway for bytes that were already stored under `placement` (download, verify, trash, resume).
   * The caller must already have passed the file access decision. The connection record must agree with the
   * placement (kind and owner); otherwise the request fails closed.
   *
   * Reconnect rule: if the recorded connection was revoked/errored, the SAME scope's currently active connection
   * is used only when it belongs to the same identity and the same Google account label. Anything else fails.
   */
  routeStored(placement: StoragePlacement): Promise<Result<StorageRoute, AppError>>;
}

export interface DriveRouterDeps {
  readonly store: DriveConnectionStore;
  /** Build a gateway bound to ONE connection record (its own token provider, its own root folder). */
  readonly gatewayFor: (record: DriveConnectionRecord) => DriveGateway;
}

export function createDriveRouter(deps: DriveRouterDeps): DriveRouter {
  // One gateway per connection id, so the per-connection access-token cache is reused and never shared.
  const gateways = new Map<string, DriveGateway>();
  const gatewayOf = (record: DriveConnectionRecord): DriveGateway => {
    const cached = gateways.get(record.id);
    if (cached !== undefined) return cached;
    const created = deps.gatewayFor(record);
    gateways.set(record.id, created);
    return created;
  };
  const toRoute = (record: DriveConnectionRecord): StorageRoute => ({
    storageType: record.kind === 'owner' ? 'owner_drive' : 'personal_drive',
    storageOwnerId: record.ownerUserId,
    driveConnectionId: record.id,
    gateway: gatewayOf(record),
  });
  const unavailableFor = (type: StorageType): AppError =>
    type === 'owner_drive' ? ownerDriveUnavailable() : personalDriveNotConnected();

  return {
    async routeUpload(ctx, privacy) {
      if (ctx.accountStatus !== 'approved') return err(appError('FORBIDDEN', 'auth.forbidden'));
      if (privacy === 'shared') {
        const record = await deps.store.getActiveFor({ kind: 'owner' });
        if (record === null || record.status !== 'active') return err(ownerDriveUnavailable());
        if (record.kind !== 'owner') return err(driveRouteMismatch());
        return ok(toRoute(record));
      }
      // private: ONLY the uploader's own Personal connection. No fallback to the Owner Drive, ever.
      const record = await deps.store.getActiveFor({ kind: 'personal', userId: ctx.userId });
      if (record === null || record.status !== 'active') return err(personalDriveNotConnected());
      if (record.kind !== 'personal' || record.ownerUserId !== ctx.userId)
        return err(driveRouteMismatch());
      return ok(toRoute(record));
    },

    async routeStored(placement) {
      const recorded = await deps.store.getById(placement.driveConnectionId);
      if (recorded === null) return err(unavailableFor(placement.storageType));
      const expectedKind = placement.storageType === 'owner_drive' ? 'owner' : 'personal';
      if (recorded.kind !== expectedKind || recorded.ownerUserId !== placement.storageOwnerId)
        return err(driveRouteMismatch());
      if (recorded.status === 'active') return ok(toRoute(recorded));

      // The original connection is revoked/errored: allow controlled recovery after a reconnect.
      const scope: DriveConnectionScope =
        recorded.kind === 'owner'
          ? { kind: 'owner' }
          : { kind: 'personal', userId: recorded.ownerUserId };
      const current = await deps.store.getActiveFor(scope);
      if (
        current === null ||
        current.status !== 'active' ||
        current.kind !== recorded.kind ||
        current.ownerUserId !== recorded.ownerUserId ||
        current.accountLabel !== recorded.accountLabel
      ) {
        return err(unavailableFor(placement.storageType));
      }
      return ok(toRoute(current));
    },
  };
}
