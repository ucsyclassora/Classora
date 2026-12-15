import type {
  AcademicYear,
  AcademicYearId,
  AppError,
  Classroom,
  MembershipId,
  Result,
  SubjectEnrollment,
  SubjectId,
  UserId,
} from '@/shared/contracts';
import type { MembershipView, SubjectView } from './domain/types';
import type {
  CreateSubjectRequest,
  UpdateClassroomRequest,
  UpdateSubjectRequest,
} from './domain/schemas';

/**
 * Persistence port for tables that exist in migrations 001–008: `classroom`, `academic_years`,
 * `academic_year_memberships`, `subjects`, `subject_enrollments` (+ `get_profile_summaries`).
 * Year / membership WRITES are not here: they go through `ops.*` (OpsClient), as the migrations require.
 * The Supabase adapter uses the USER-SCOPED client, so RLS applies to every read and write below.
 */
export interface ClassroomRepository {
  getClassroom(): Promise<Result<Classroom, AppError>>;
  updateClassroom(patch: UpdateClassroomRequest): Promise<Result<Classroom, AppError>>;

  listYears(): Promise<Result<AcademicYear[], AppError>>;
  getYear(id: AcademicYearId): Promise<Result<AcademicYear | null, AppError>>;
  getActiveYear(): Promise<Result<AcademicYear | null, AppError>>;
  /** Years the user has ever been a member of (C-8). */
  listYearsOfMember(userId: UserId): Promise<Result<AcademicYear[], AppError>>;

  listMemberships(year: AcademicYearId): Promise<Result<MembershipView[], AppError>>;
  getMembership(id: MembershipId): Promise<Result<MembershipView | null, AppError>>;

  listSubjects(year: AcademicYearId): Promise<Result<SubjectView[], AppError>>;
  getSubject(id: SubjectId): Promise<Result<SubjectView | null, AppError>>;
  createSubject(
    year: AcademicYearId,
    input: CreateSubjectRequest,
    createdBy: UserId,
  ): Promise<Result<SubjectView, AppError>>;
  updateSubject(id: SubjectId, patch: UpdateSubjectRequest): Promise<Result<SubjectView, AppError>>;

  /** ACTIVE enrollments of a subject. */
  listActiveEnrollments(subject: SubjectId): Promise<Result<SubjectEnrollment[], AppError>>;
  enroll(input: {
    subject: SubjectView;
    membershipId: MembershipId;
    userId: UserId;
    createdBy: UserId;
  }): Promise<Result<void, AppError>>;
  endEnrollment(subject: SubjectId, userId: UserId): Promise<Result<void, AppError>>;

  /** Membership facts used by ClassroomPort and visibility checks. */
  hasCurrentMembership(userId: UserId, year: AcademicYearId): Promise<Result<boolean, AppError>>;
  hasAnyMembership(userId: UserId, year: AcademicYearId): Promise<Result<boolean, AppError>>;
  isEnrolled(userId: UserId, subject: SubjectId): Promise<Result<boolean, AppError>>;
}
