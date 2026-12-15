import {
  appError,
  type AcademicYear,
  type AppError,
  type AcademicYearId,
  type UserId,
} from '@/shared/contracts';

/** Year lifecycle gates (mirror of ops.update_year / ops.activate_year and the archive-freeze trigger). */
export function checkYearEditable(year: AcademicYear): AppError | null {
  if (year.status === 'archived') return appError('ARCHIVE_READ_ONLY', 'year.read_only');
  if (year.status !== 'planned')
    return appError('CONFLICT', 'classroom.error.only_planned_editable');
  return null;
}

export function checkYearActivatable(
  year: AcademicYear,
  activeYear: AcademicYear | null,
): AppError | null {
  if (year.status === 'archived') return appError('ARCHIVE_READ_ONLY', 'year.read_only');
  if (year.status !== 'planned')
    return appError('CONFLICT', 'classroom.error.only_planned_activatable');
  if (activeYear !== null && activeYear.id !== year.id)
    return appError('CONFLICT', 'classroom.error.another_year_active');
  return null;
}

/** Writes to year-scoped content (subjects, enrollments) require the ACTIVE year (same rule as RLS `year_is_active`). */
export function checkYearWritable(year: AcademicYear): AppError | null {
  return year.status === 'active' ? null : appError('ARCHIVE_READ_ONLY', 'year.read_only');
}

/** Memberships may be changed in any non-archived year. */
export function checkMembershipsWritable(year: AcademicYear): AppError | null {
  return year.status === 'archived' ? appError('ARCHIVE_READ_ONLY', 'year.read_only') : null;
}

/** Archive-aware read visibility (RLS doc §4): archived => historical member, else current member. */
export function canViewYearContent(
  year: AcademicYear,
  membership: { current: boolean; historical: boolean },
): boolean {
  return year.status === 'archived' ? membership.historical : membership.current;
}

export interface EnrollmentPlan {
  toEnroll: UserId[];
  toEnd: UserId[];
}

export function planEnrollmentChange(
  current: readonly UserId[],
  desired: readonly UserId[],
): EnrollmentPlan {
  const have = new Set(current);
  const want = new Set(desired);
  return {
    toEnroll: desired.filter((u) => !have.has(u)),
    toEnd: current.filter((u) => !want.has(u)),
  };
}

export const yearIdOf = (y: AcademicYear): AcademicYearId => y.id;
