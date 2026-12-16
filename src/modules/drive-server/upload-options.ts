import { z } from 'zod';
import {
  FILE_PURPOSES,
  SubjectId,
  UploadOptionsResponse,
  appError,
  err,
  ok,
  type AcademicYearId,
  type AppError,
  type AuthContext,
  type ClassroomPort,
  type FilePurpose,
  type Result,
  type UploadOption,
  type UploadSharing,
} from '@/shared/contracts';
import { PURPOSE_RULES } from '@/modules/files';

const Query = z.object({
  purpose: z.enum(FILE_PURPOSES),
  subjectId: SubjectId.optional(),
});

export interface UploadOptionsDeps {
  /** Google OAuth fully configured (`GOOGLE_*`). False = Drive is disabled and nothing can be uploaded. */
  readonly driveConfigured: boolean;
  /** Status of the Owner (platform) Drive connection, from the status-only database view. */
  readonly ownerDrive: () => Promise<{ readonly status: 'active' | 'revoked' | 'error' } | null>;
  readonly classroom: Pick<ClassroomPort, 'getActiveYear' | 'isCurrentMember'>;
  readonly assertYearWritable: (yearId: AcademicYearId) => Promise<Result<void, AppError>>;
}

const SHARINGS: readonly UploadSharing[] = ['only_me', 'subject', 'class'];

/**
 * What an upload of `purpose` by this person would REALLY do today. `files.initUpload` ignores the request's `sharing`
 * and stores the file with the purpose's default visibility on the Owner Drive, so exactly one option can be offered:
 * the one that matches that behaviour (default `private` -> `only_me`, default `class` -> `class`, both on the Owner
 * Drive). Personal-Drive storage and subject audiences are NOT offered until `files` honours them (CR-3): offering them
 * would tell the person their file is somewhere it is not.
 */
export async function resolveUploadOptions(
  ctx: AuthContext,
  purpose: FilePurpose,
  deps: UploadOptionsDeps,
): Promise<Result<UploadOptionsResponse, AppError>> {
  const rule = PURPOSE_RULES[purpose];
  const isManager = rule.uploadPermissions.some((k) => ctx.permissions.has(k));
  let allowed =
    ctx.accountStatus === 'approved' && (rule.uploadPermissions.length === 0 || isManager);
  if (allowed && !rule.yearIndependent) {
    const year = await deps.classroom.getActiveYear();
    if (year === null) allowed = false;
    else {
      const writable = await deps.assertYearWritable(year.id);
      allowed =
        writable.ok && (isManager || (await deps.classroom.isCurrentMember(ctx.userId, year.id)));
    }
  }
  const owner = deps.driveConfigured ? await deps.ownerDrive() : null;
  const ownerActive = owner !== null && owner.status === 'active';
  const matching: UploadSharing = rule.defaultVisibility === 'class' ? 'class' : 'only_me';

  const options: UploadOption[] = SHARINGS.map((sharing) => {
    const storageTarget = 'owner_drive' as const;
    if (!allowed || sharing !== matching) {
      return { sharing, storageTarget, enabled: false, disabledReason: 'NOT_ALLOWED' as const };
    }
    return ownerActive
      ? { sharing, storageTarget, enabled: true, disabledReason: null }
      : {
          sharing,
          storageTarget,
          enabled: false,
          disabledReason: 'OWNER_DRIVE_UNAVAILABLE' as const,
        };
  });
  const first = options.find((o) => o.enabled);
  const parsed = UploadOptionsResponse.safeParse({
    options,
    defaultSharing: first?.sharing ?? null,
  });
  return parsed.success ? ok(parsed.data) : err(appError('INTERNAL', 'error.internal'));
}

export { Query as UploadOptionsQuery };
