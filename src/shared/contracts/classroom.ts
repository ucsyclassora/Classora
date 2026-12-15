import { z } from 'zod';
import { AcademicYearId, MembershipId, SubjectId, UserId } from './ids';
import { DateOnly, Instant, Locale } from './primitives';

export const Classroom = z.object({
  name: z.string(),
  description: z.string().nullable(),
  defaultTimezone: z.string(),
  defaultLocale: Locale,
});
export type Classroom = z.infer<typeof Classroom>;

export const ACADEMIC_YEAR_STATUSES = ['planned', 'active', 'archived'] as const;
export const AcademicYear = z.object({
  id: AcademicYearId,
  label: z.string(),
  startsOn: DateOnly,
  endsOn: DateOnly,
  status: z.enum(ACADEMIC_YEAR_STATUSES),
  archivedAt: Instant.nullable(),
});
export type AcademicYear = z.infer<typeof AcademicYear>;

export const Subject = z.object({
  id: SubjectId,
  academicYearId: AcademicYearId,
  name: z.string(),
  code: z.string().nullable(),
  isActive: z.boolean(),
});
export type Subject = z.infer<typeof Subject>;

export const YearMembership = z.object({
  id: MembershipId,
  academicYearId: AcademicYearId,
  userId: UserId,
  joinedAt: Instant,
  endedAt: Instant.nullable(),
});
export type YearMembership = z.infer<typeof YearMembership>;

export const SubjectEnrollment = z.object({
  subjectId: SubjectId,
  academicYearId: AcademicYearId,
  userId: UserId,
  membershipId: MembershipId,
  endedAt: Instant.nullable(),
});
export type SubjectEnrollment = z.infer<typeof SubjectEnrollment>;
