import type { AcademicYear } from './classroom';
import type { AuthContext, PermissionKey, Role } from './auth';
import type { AppError, Result } from './errors';
import type { AuditEventInput } from './audit';
import type { FilePurpose, FileRecord } from './files';
import type { AcademicYearId, AttachmentId, FileId, SubjectId, UserId } from './ids';
import type { AttachmentTarget, AttachRequest, AttachmentView } from './attachments';

/** e.g. 'lessons.update' */
export type Action = `${string}.${string}`;

export interface ResourceRef {
  type: string;
  id: string;
  academicYearId?: AcademicYearId;
  ownerId?: UserId;
}

/** Owned by platform/authz. Modules compose these with their own resource rules; they never redefine them. */
export interface AuthorizationService {
  /** 401 / ACCOUNT_* are produced here. */
  getContext(request: Request): Promise<Result<AuthContext, AppError>>;
  requireApproved(ctx: AuthContext): Result<void, AppError>;
  requirePermission(ctx: AuthContext, key: PermissionKey): Result<void, AppError>;
  /** Strict rank rule INV-06. */
  outranks(ctx: AuthContext, targetRole: Role): boolean;
  /** ARCHIVE_READ_ONLY when the year is not active. */
  assertYearWritable(year: AcademicYearId): Promise<Result<void, AppError>>;
}

/** Provided by `classroom` (Account 2), consumed by others. */
export interface ClassroomPort {
  getActiveYear(): Promise<AcademicYear | null>;
  getYear(id: AcademicYearId): Promise<AcademicYear | null>;
  isCurrentMember(user: UserId, year: AcademicYearId): Promise<boolean>;
  /** Historical (archive) membership. */
  wasMember(user: UserId, year: AcademicYearId): Promise<boolean>;
  /** status === 'active' */
  isYearWritable(year: AcademicYearId): Promise<boolean>;
  isEnrolled(user: UserId, subject: SubjectId): Promise<boolean>;
}

/**
 * Time-accurate eligibility (P1-01). `at` is the instant being judged (message sent_at, submission submitted_at, event starts_at …).
 * Provided by `classroom`; the boolean methods of `ClassroomPort` remain for "right now" checks only.
 */
export interface MembershipWindowPort {
  /** True iff the user had an academic_year_membership covering `at` (joined_at <= at < coalesce(ended_at, infinity)). */
  wasMemberAt(user: UserId, year: AcademicYearId, at: string): Promise<boolean>;
  /** Same for subject enrollments (enrollments.joined_at / ended_at). */
  wasEnrolledAt(user: UserId, subject: SubjectId, at: string): Promise<boolean>;
}

/** Provided by `files` (Account 4); consumed by learning / communication / notes for attachments. */
export interface FilesPort {
  assertAttachable(
    ctx: AuthContext,
    fileId: FileId,
    purpose: FilePurpose,
  ): Promise<Result<void, AppError>>;
  canRead(ctx: AuthContext, fileId: FileId): Promise<boolean>;
  describe(ctx: AuthContext, fileId: FileId): Promise<Result<FileRecord, AppError>>;
}

/** Registered by modules that reference files, so `files` never imports them (IR-9). */
export interface FileReferenceResolver {
  readonly referenceType:
    | 'lesson_resource'
    | 'assignment_resource'
    | 'submission_version'
    | 'note_attachment'
    | 'message_attachment';
  canReadViaReference(userId: UserId, fileId: FileId): Promise<boolean>;
}

/** Unified attachments (D-V2-004). Provided by `files`; consumed by learning / notes / communication. */
export interface AttachmentPort {
  attach(ctx: AuthContext, input: AttachRequest): Promise<Result<AttachmentView, AppError>>;
  detach(ctx: AuthContext, attachmentId: AttachmentId): Promise<Result<void, AppError>>;
  list(ctx: AuthContext, target: AttachmentTarget): Promise<Result<AttachmentView[], AppError>>;
  /** The ONLY place that answers "may this user read this file through any attachment?" */
  canReadViaAttachment(userId: UserId, fileId: FileId): Promise<boolean>;
}

/** Redacts known-secret keys; size-capped. */
export interface AuditService {
  record(ctx: AuthContext | 'system', event: AuditEventInput): Promise<void>;
}
