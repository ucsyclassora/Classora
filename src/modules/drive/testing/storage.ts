import type { UserId } from '@/shared/contracts';
import {
  DRIVE_REQUIRED_SCOPE,
  type DriveConnectionRecord,
  type DriveConnectionStatus,
} from '../types';
import { createDriveRouter, type DriveRouter } from '../routing/storage-router';
import { createFakeDrive, createInMemoryDriveConnectionStore, type FakeDrive } from './memory';

/**
 * Deterministic two-destination storage for tests/dev ONLY (never wire in production). Fake Google accounts are
 * keyed by account label — exactly like real Google — so a RECONNECT of the same account sees the same objects
 * while a different account sees an empty Drive.
 */
export interface FakeStorage {
  readonly router: DriveRouter;
  readonly store: ReturnType<typeof createInMemoryDriveConnectionStore>;
  /** The fake Google account behind a label (created on first use). */
  driveOf(accountLabel: string): FakeDrive;
  readonly ownerDrive: FakeDrive;
  personalDrive(userId: UserId): FakeDrive;
  connectOwner(ownerUserId: UserId, accountLabel?: string): DriveConnectionRecord;
  connectPersonal(userId: UserId, accountLabel?: string): DriveConnectionRecord;
  /** Simulates the browser PUTting bytes to a session URI on WHICHEVER fake Drive issued it. */
  simulateUpload: FakeDrive['simulateUpload'];
  setStatus(connectionId: string, status: DriveConnectionStatus): Promise<void>;
}

export const OWNER_FAKE_ACCOUNT = 'owner-drive@example.test';
export const personalFakeAccount = (userId: UserId): string => `personal-${userId}@example.test`;

export function createFakeStorage(clock: () => Date = () => new Date()): FakeStorage {
  const store = createInMemoryDriveConnectionStore();
  const accounts = new Map<string, FakeDrive>();
  const driveOf = (label: string): FakeDrive => {
    let d = accounts.get(label);
    if (d === undefined) {
      d = createFakeDrive(clock);
      accounts.set(label, d);
    }
    return d;
  };
  let seq = 0;
  const base = (
    kind: 'owner' | 'personal',
    userId: UserId,
    label: string,
  ): DriveConnectionRecord => {
    seq += 1;
    return {
      id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
      provider: 'google_drive',
      accountLabel: label,
      rootFolderDriveId: kind === 'owner' ? 'owner-root' : 'root',
      scopes: [DRIVE_REQUIRED_SCOPE],
      refreshTokenCiphertext: 'fake-ciphertext',
      keyId: 'test-key',
      status: 'active',
      connectedBy: userId,
      connectedAt: clock().toISOString(),
      revokedAt: null,
      kind,
      ownerUserId: userId,
    };
  };
  // The gateway is chosen by the record's Google account label (never by anything a client supplies).
  const router = createDriveRouter({ store, gatewayFor: (r) => driveOf(r.accountLabel) });
  return {
    router,
    store,
    driveOf,
    ownerDrive: driveOf(OWNER_FAKE_ACCOUNT),
    personalDrive: (userId) => driveOf(personalFakeAccount(userId)),
    connectOwner(ownerUserId, accountLabel = OWNER_FAKE_ACCOUNT) {
      const r = base('owner', ownerUserId, accountLabel);
      void store.saveActive(r); // the in-memory store applies the write synchronously
      return r;
    },
    connectPersonal(userId, accountLabel = personalFakeAccount(userId)) {
      const r = base('personal', userId, accountLabel);
      void store.saveActive(r);
      return r;
    },
    simulateUpload(sessionUri, bytes, opts) {
      for (const d of accounts.values()) {
        if (d.sessions.has(sessionUri)) return d.simulateUpload(sessionUri, bytes, opts);
      }
      throw new Error('unknown upload session on every fake Drive');
    },
    setStatus: (id, status) => store.setStatus(id, status, clock().toISOString()),
  };
}
