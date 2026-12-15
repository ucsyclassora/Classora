import { appError, err, ok, type AppError, type FilePurpose, type Result } from '@/shared/contracts';
import type { StoragePrivacy, StorageType } from '@/modules/drive';
import type { Visibility } from '../shared-types';

/**
 * Where the bytes of a file live is decided by the upload's PRIVACY INTENT, not by its Subject/folder:
 *
 *   privacy "shared"  -> Owner Drive      (visible to authorized members per class/Subject permissions)
 *   privacy "private" -> uploader's own Personal Drive ("Only me")
 *
 * ASSUMPTIONS flagged for Member 1 (see docs/integration/DRIVE_STORAGE_ROUTING_REPORT.md):
 *  A-1  Only `note_attachment` may live in a Personal Drive today (private study files). The shared contract has
 *       no dedicated "study file" purpose; adding one is a shared-contract proposal.
 *  A-2  `submission` and `message_attachment` stay `private` in ACCESS terms (reachable only through
 *       FileReferenceResolver) but are AUDIENCE-BOUND content, so their bytes live in the Owner Drive. Teachers,
 *       conversation members and backups must not depend on one member's personal OAuth connection.
 *  A-3  `library`, `lesson_resource` and `avatar` are class-managed/visible content: Owner Drive only.
 */
export const PERSONAL_STORAGE_PURPOSES: readonly FilePurpose[] = ['note_attachment'];

export const storageTypeOf = (privacy: StoragePrivacy): StorageType =>
  privacy === 'shared' ? 'owner_drive' : 'personal_drive';

/** Consistency between where bytes live and how they may be accessed. Checked at upload and on every visibility change. */
export function isStorageConsistent(
  storageType: StorageType,
  purpose: FilePurpose,
  visibility: Visibility,
): boolean {
  const personalCapable = PERSONAL_STORAGE_PURPOSES.includes(purpose);
  if (storageType === 'personal_drive') return personalCapable && visibility === 'private';
  // Owner Drive: a personal-capable file that is `private` would be a private study file in the shared Drive.
  return !(personalCapable && visibility === 'private');
}

/**
 * Resolve the access visibility for a new upload from the explicit privacy selection.
 * Never trusts a client-supplied storage field; there is none in the request.
 */
export function visibilityForUpload(args: {
  privacy: StoragePrivacy;
  purpose: FilePurpose;
  allowed: readonly Visibility[];
  fallback: Visibility;
}): Result<Visibility, AppError> {
  const bad = (issue: string): AppError =>
    appError('VALIDATION_FAILED', 'validation.failed', { details: [{ path: 'privacy', issue }] });
  if (args.privacy === 'private') {
    if (!PERSONAL_STORAGE_PURPOSES.includes(args.purpose))
      return err(bad('private_not_allowed_for_purpose'));
    if (!args.allowed.includes('private')) return err(bad('private_not_allowed_for_purpose'));
    return ok('private');
  }
  let visibility = args.fallback;
  if (!isStorageConsistent('owner_drive', args.purpose, visibility)) {
    // A personal-capable purpose defaults to `private`; a shared upload of it must be shared instead.
    const alt = args.allowed.find((v) => isStorageConsistent('owner_drive', args.purpose, v));
    if (alt === undefined) return err(bad('shared_not_allowed_for_purpose'));
    visibility = alt;
  }
  return ok(visibility);
}
