import type { FilesRepositories, FileStore, FolderStore, ShareStore, UploadStore } from '../ports';
import type {
  ShareTarget,
  StoredDriveObject,
  StoredFile,
  StoredFileVersion,
  StoredFolder,
  StoredGrant,
  StoredUploadSession,
} from '../types';

/**
 * Deterministic in-memory repositories: the ONLY persistence available until Member 1 approves the files
 * schema. They mirror the intended SQL semantics (soft delete, keyset order, atomic commit) but provide no
 * durability — never wire them in production.
 */
export interface InMemoryFilesRepositories extends FilesRepositories {
  readonly state: {
    files: Map<string, StoredFile>;
    versions: Map<string, StoredFileVersion>;
    driveObjects: Map<string, StoredDriveObject>;
    sessions: Map<string, StoredUploadSession>;
    folders: Map<string, StoredFolder>;
    grants: StoredGrant[];
  };
}

const sameTarget = (a: ShareTarget, b: ShareTarget): boolean => a.kind === b.kind && a.id === b.id;
const activeAt = (g: StoredGrant, now: string): boolean =>
  g.revokedAt === null && (g.expiresAt === null || g.expiresAt > now);

export function createInMemoryFilesRepositories(): InMemoryFilesRepositories {
  const state: InMemoryFilesRepositories['state'] = {
    files: new Map(),
    versions: new Map(),
    driveObjects: new Map(),
    sessions: new Map(),
    folders: new Map(),
    grants: [],
  };

  const files: FileStore = {
    insertFile: (f) => (state.files.set(f.id, f), Promise.resolve()),
    getFile: (id) => Promise.resolve(state.files.get(id) ?? null),
    listFiles(filter) {
      let rows = [...state.files.values()].filter((f) => f.deletedAt === null);
      if (filter.ownerId !== undefined) rows = rows.filter((f) => f.ownerId === filter.ownerId);
      if (filter.folderId !== undefined) rows = rows.filter((f) => f.folderId === filter.folderId);
      if (filter.academicYearId !== undefined)
        rows = rows.filter((f) => f.academicYearId === filter.academicYearId);
      if (filter.purpose !== undefined) rows = rows.filter((f) => f.purpose === filter.purpose);
      rows.sort((a, b) =>
        a.createdAt === b.createdAt ? (a.id < b.id ? 1 : -1) : a.createdAt < b.createdAt ? 1 : -1,
      );
      const before = filter.before;
      if (before !== undefined)
        rows = rows.filter(
          (f) =>
            f.createdAt < before.createdAt ||
            (f.createdAt === before.createdAt && f.id < before.id),
        );
      return Promise.resolve(rows.slice(0, filter.limit));
    },
    updateFile(id, patch) {
      const f = state.files.get(id);
      if (f !== undefined) state.files.set(id, { ...f, ...patch });
      return Promise.resolve();
    },
    countFilesInFolder: (folderId) =>
      Promise.resolve(
        [...state.files.values()].filter((f) => f.folderId === folderId && f.deletedAt === null)
          .length,
      ),
    insertVersion: (v) => (state.versions.set(v.id, v), Promise.resolve()),
    getVersion: (id) => Promise.resolve(state.versions.get(id) ?? null),
    listVersions: (fileId) =>
      Promise.resolve([...state.versions.values()].filter((v) => v.fileId === fileId)),
    updateVersion(id, patch) {
      const v = state.versions.get(id);
      if (v !== undefined) state.versions.set(id, { ...v, ...patch });
      return Promise.resolve();
    },
    getDriveObject: (versionId) => Promise.resolve(state.driveObjects.get(versionId) ?? null),
    sumCompleteBytes: (userId) =>
      Promise.resolve(
        [...state.versions.values()]
          .filter((v) => v.createdBy === userId && v.uploadState === 'complete')
          .reduce((n, v) => n + v.sizeBytes, 0),
      ),
    commitVerifiedUpload(args) {
      const v = state.versions.get(args.versionId);
      const s = state.sessions.get(args.sessionId);
      if (v === undefined || s === undefined) return Promise.reject(new Error('missing rows'));
      // One atomic step: all-or-nothing in this synchronous section.
      state.versions.set(v.id, {
        ...v,
        uploadState: 'complete',
        mimeType: args.detectedMimeType,
        sizeBytes: args.sizeBytes,
      });
      state.driveObjects.set(v.id, args.driveObject);
      state.sessions.set(s.id, { ...s, state: 'completed' });
      const f = state.files.get(v.fileId);
      if (f !== undefined) state.files.set(f.id, { ...f, updatedAt: args.updatedAt });
      return Promise.resolve();
    },
  };

  const uploads: UploadStore = {
    insertSession: (s) => (state.sessions.set(s.id, s), Promise.resolve()),
    getSession: (id) => Promise.resolve(state.sessions.get(id) ?? null),
    findOpenSessionForVersion: (versionId) =>
      Promise.resolve(
        [...state.sessions.values()].find(
          (s) => s.fileVersionId === versionId && s.state === 'open',
        ) ?? null,
      ),
    setSessionState(id, st) {
      const s = state.sessions.get(id);
      if (s !== undefined) state.sessions.set(id, { ...s, state: st });
      return Promise.resolve();
    },
    countOpenSessions: (userId, now) =>
      Promise.resolve(
        [...state.sessions.values()].filter(
          (s) => s.createdBy === userId && s.state === 'open' && s.expiresAt > now,
        ).length,
      ),
    listExpiredOpenSessions: (now, limit) =>
      Promise.resolve(
        [...state.sessions.values()]
          .filter((s) => s.state === 'open' && s.expiresAt <= now)
          .slice(0, limit),
      ),
  };

  const folders: FolderStore = {
    insertFolder: (f) => (state.folders.set(f.id, f), Promise.resolve()),
    getFolder: (id) => Promise.resolve(state.folders.get(id) ?? null),
    listFolders: ({ parentId, academicYearId, limit }) =>
      Promise.resolve(
        [...state.folders.values()]
          .filter(
            (f) =>
              f.deletedAt === null &&
              f.parentId === parentId &&
              (academicYearId === undefined || f.academicYearId === academicYearId),
          )
          .sort((a, b) => a.name.localeCompare(b.name))
          .slice(0, limit),
      ),
    listChildren: (parentId) =>
      Promise.resolve(
        [...state.folders.values()].filter((f) => f.parentId === parentId && f.deletedAt === null),
      ),
    updateFolder(id, patch) {
      const f = state.folders.get(id);
      if (f !== undefined) state.folders.set(id, { ...f, ...patch });
      return Promise.resolve();
    },
    siblingNameExists: ({ parentId, academicYearId, name, excludeId }) =>
      Promise.resolve(
        [...state.folders.values()].some(
          (f) =>
            f.deletedAt === null &&
            f.parentId === parentId &&
            f.academicYearId === academicYearId &&
            f.id !== excludeId &&
            f.name.toLowerCase() === name.toLowerCase(),
        ),
      ),
  };

  const shares: ShareStore = {
    listActiveGrants: (target, now) =>
      Promise.resolve(state.grants.filter((g) => sameTarget(g.target, target) && activeAt(g, now))),
    getActiveGrant: (target, userId, now) =>
      Promise.resolve(
        state.grants.find(
          (g) => sameTarget(g.target, target) && g.granteeUserId === userId && activeAt(g, now),
        ) ?? null,
      ),
    listGrantedTargets: (userId, now) =>
      Promise.resolve(
        state.grants
          .filter((g) => g.granteeUserId === userId && activeAt(g, now))
          .map((g) => g.target),
      ),
    replaceGrants(target, next, revokedAt) {
      const now = revokedAt;
      const keep = new Set(next.map((g) => g.granteeUserId));
      let revoked = 0;
      let added = 0;
      state.grants = state.grants.map((g) => {
        if (sameTarget(g.target, target) && activeAt(g, now) && !keep.has(g.granteeUserId)) {
          revoked += 1;
          return { ...g, revokedAt };
        }
        return g;
      });
      for (const g of next) {
        const existing = state.grants.find(
          (x) =>
            sameTarget(x.target, target) && x.granteeUserId === g.granteeUserId && activeAt(x, now),
        );
        if (existing === undefined) {
          state.grants.push(g);
          added += 1;
        } else if (existing.access !== g.access || existing.expiresAt !== g.expiresAt) {
          state.grants = state.grants.map((x) =>
            x === existing ? { ...x, access: g.access, expiresAt: g.expiresAt } : x,
          );
        }
      }
      return Promise.resolve({ added, revoked });
    },
  };

  return { files, uploads, folders, shares, state };
}
