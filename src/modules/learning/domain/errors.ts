import { appError, err, type AppError, type ErrorCode, type Result } from '@/shared/contracts';

/**
 * Module-local issue codes. They travel in `AppError.details[].issue` (field path + issue code only — never the
 * offending value) and select a localized message `learning.error.<issue>`. They are NOT new shared ErrorCodes:
 * the HTTP-visible code is always one of the shared `ERROR_CODES`.
 */
export const LEARNING_ISSUES = [
  'assignment_not_accepting',
  'assignment_closed',
  'assignment_draft',
  'past_due',
  'max_versions_reached',
  'resubmission_locked',
  'submission_empty',
  'duplicate_files',
  'idempotency_key_invalid',
  'idempotency_key_reused',
  'score_out_of_range',
  'score_precision',
  'self_grading_forbidden',
  'revision_reason_required',
  'stale_revision',
  'stale_version',
  'lesson_in_use',
  'resource_unavailable',
  'url_scheme',
  'url_credentials',
  'url_host',
  'url_length',
  'url_invalid',
  'recipient_not_eligible',
  'too_many_recipients',
  'too_many_resources',
  'note_not_shared',
  'max_score_frozen',
  'frozen_field',
  'invalid_transition',
  'subject_year_mismatch',
  'lesson_subject_mismatch',
  'not_a_year_member',
  'not_enrolled',
  'empty_patch',
  'persistence_not_wired',
  'invalid_cursor',
  'control_characters',
] as const;
export type LearningIssue = (typeof LEARNING_ISSUES)[number];

export const issueMessageKey = (issue: LearningIssue): string => `learning.error.${issue}`;

export function failWith(
  code: ErrorCode,
  issue: LearningIssue,
  path = '(root)',
): Result<never, AppError> {
  return err(appError(code, issueMessageKey(issue), { details: [{ path, issue }] }));
}

export const conflict = (issue: LearningIssue): Result<never, AppError> =>
  failWith('CONFLICT', issue);
export const invalid = (issue: LearningIssue, path: string): Result<never, AppError> =>
  failWith('VALIDATION_FAILED', issue, path);
export const forbiddenBecause = (issue: LearningIssue): Result<never, AppError> =>
  failWith('FORBIDDEN', issue);
export const unavailable = (): Result<never, AppError> =>
  failWith('SERVICE_UNAVAILABLE', 'persistence_not_wired');

/** Existence-oracle-safe: identical for "does not exist" and "exists but you may not see it". */
export const notFoundError = (): AppError => appError('NOT_FOUND', 'resource.not_found');
export const notFoundResult = (): Result<never, AppError> => err(notFoundError());
export const forbiddenError = (): AppError => appError('FORBIDDEN', 'auth.forbidden');
export const archiveReadOnlyError = (): AppError => appError('ARCHIVE_READ_ONLY', 'year.read_only');
