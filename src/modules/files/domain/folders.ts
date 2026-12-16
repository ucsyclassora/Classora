import { appError, err, ok, type AppError, type FolderId, type Result } from '@/shared/contracts';
import { normalizeDisplayName } from './policy';

export const normalizeFolderName = (raw: string): Result<string, AppError> =>
  normalizeDisplayName(raw, 'name');

export interface FolderNode {
  readonly id: FolderId;
  readonly parentId: FolderId | null;
}

/**
 * Walk up from `start` through `parentOf`. Returns the chain (start first) or an error when a cycle or the
 * depth limit is hit. A corrupted store (existing cycle) also terminates because visited ids are tracked.
 */
export function ancestorChain(
  start: FolderId | null,
  parentOf: (id: FolderId) => FolderId | null,
  maxDepth: number,
): Result<FolderId[], AppError> {
  const chain: FolderId[] = [];
  const seen = new Set<FolderId>();
  let cursor = start;
  while (cursor !== null) {
    if (seen.has(cursor)) return err(appError('CONFLICT', 'folders.cycle'));
    seen.add(cursor);
    chain.push(cursor);
    if (chain.length > maxDepth) return err(appError('CONFLICT', 'folders.too_deep'));
    cursor = parentOf(cursor);
  }
  return ok(chain);
}

/**
 * Validate placing `movingId` (or a brand-new folder when null) under `newParentId`:
 *  - no cycle (the new parent may not be the folder itself or one of its descendants),
 *  - resulting depth (new parent chain + this folder + deepest existing descendant) within the limit.
 */
export function validateFolderPlacement(args: {
  movingId: FolderId | null;
  newParentId: FolderId | null;
  parentOf: (id: FolderId) => FolderId | null;
  /** Depth of the moving folder's own subtree below it (0 = leaf / new folder). */
  subtreeHeight: number;
  maxDepth: number;
}): Result<void, AppError> {
  const chain = ancestorChain(args.newParentId, args.parentOf, args.maxDepth);
  if (!chain.ok) return chain;
  if (args.movingId !== null && chain.value.includes(args.movingId))
    return err(appError('CONFLICT', 'folders.cycle'));
  const depth = chain.value.length + 1 + args.subtreeHeight;
  return depth > args.maxDepth ? err(appError('CONFLICT', 'folders.too_deep')) : ok(undefined);
}
