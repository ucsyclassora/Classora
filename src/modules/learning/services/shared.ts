import {
  appError,
  err,
  ok,
  type AcademicYear,
  type AcademicYearId,
  type AppError,
  type AuditEventInput,
  type AuthContext,
  type PermissionKey,
  type Result,
  type SubjectId,
} from '@/shared/contracts';
import { requireApproved, requirePermission } from '@/platform/authz';
import { archiveReadOnlyError, notFoundError } from '../domain/errors';
import type { LearningDeps } from '../ports/deps';

export const hasPermission = (ctx: AuthContext, key: PermissionKey): boolean =>
  ctx.permissions.has(key);

export { requireApproved, requirePermission };

/**
 * Sensitive actions fail CLOSED: if the audit row cannot be written the caller must not report success
 * (the platform audit service throws on failure). The primary write has already happened; the error surfaces as
 * INTERNAL so the client retries and the operation is idempotent. True atomicity (audit in the same DB transaction)
 * is a persistence-adapter requirement documented in docs/proposals/member-3/PERSISTENCE_REQUIREMENTS.md.
 */
export async function auditOrFail(
  deps: LearningDeps,
  ctx: AuthContext,
  event: AuditEventInput,
): Promise<Result<void, AppError>> {
  try {
    await deps.audit.record(ctx, event);
    return ok(undefined);
  } catch {
    return err(appError('INTERNAL', 'error.internal'));
  }
}

export function assertWritable(
  deps: LearningDeps,
  year: AcademicYearId,
): Promise<Result<void, AppError>> {
  return deps.authz.assertYearWritable(year);
}

export type YearAccess =
  | { readonly kind: 'none' }
  | { readonly kind: 'current'; readonly year: AcademicYear }
  | { readonly kind: 'historical'; readonly year: AcademicYear };

/**
 * What the caller may read of a year's learning content (resource rule, independent of permission keys):
 * - active year      → current members only
 * - archived year    → anyone who WAS a member (D-028; own/eligible historical content only)
 * - planned year     → nobody (managers are handled by the caller)
 */
export async function yearAccessFor(
  deps: LearningDeps,
  ctx: AuthContext,
  yearId: AcademicYearId,
): Promise<YearAccess> {
  const year = await deps.classroom.getYear(yearId);
  if (year === null) return { kind: 'none' };
  if (year.status === 'planned') return { kind: 'none' };
  if (year.status === 'active') {
    return (await deps.classroom.isCurrentMember(ctx.userId, yearId))
      ? { kind: 'current', year }
      : { kind: 'none' };
  }
  return (await deps.classroom.wasMember(ctx.userId, yearId))
    ? { kind: 'historical', year }
    : { kind: 'none' };
}

/**
 * Subjects whose content the caller may read as a NON-manager. Active year: explicit enrollment (D-021).
 * Archived year: all subjects of the year for a former member (historical eligibility is approximated by
 * `wasMember`, see OPEN_ITEMS U-05).
 */
export async function eligibleSubjectIds(
  deps: LearningDeps,
  ctx: AuthContext,
  access: YearAccess,
): Promise<readonly SubjectId[]> {
  if (access.kind === 'none') return [];
  const subjects = await deps.subjects.listSubjects(access.year.id);
  if (access.kind === 'historical') return subjects.map((s) => s.id);
  const out: SubjectId[] = [];
  for (const s of subjects) {
    if (await deps.classroom.isEnrolled(ctx.userId, s.id)) out.push(s.id);
  }
  return out;
}

export async function canReadSubject(
  deps: LearningDeps,
  ctx: AuthContext,
  yearId: AcademicYearId,
  subjectId: SubjectId,
): Promise<boolean> {
  const access = await yearAccessFor(deps, ctx, yearId);
  if (access.kind === 'none') return false;
  if (access.kind === 'historical') return true;
  return deps.classroom.isEnrolled(ctx.userId, subjectId);
}

export const notFound = (): Result<never, AppError> => err(notFoundError());
export const readOnly = (): Result<never, AppError> => err(archiveReadOnlyError());

export const isoNow = (deps: LearningDeps): string => deps.now().toISOString();

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}
