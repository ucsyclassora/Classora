import { AcademicYearId, type AcademicYear, type UserId } from '@/shared/contracts';
import type { LearningDeps } from '../ports/deps';
import type { SubjectOption } from './viewModels';

/** Server-side helpers for pages (no UI, no secrets). */
export const firstParam = (v: string | string[] | undefined): string | undefined =>
  Array.isArray(v) ? v[0] : v;

/** The requested year when it is a valid id and exists; otherwise the active year (may be null). */
export async function pickYear(
  deps: LearningDeps,
  requested: string | undefined,
): Promise<AcademicYear | null> {
  const parsed = AcademicYearId.safeParse(requested);
  if (parsed.success) {
    const year = await deps.classroom.getYear(parsed.data);
    if (year !== null) return year;
  }
  return deps.classroom.getActiveYear();
}

export async function subjectOptions(
  deps: LearningDeps,
  year: AcademicYear,
): Promise<SubjectOption[]> {
  return (await deps.subjects.listSubjects(year.id)).map((s) => ({ id: s.id, name: s.name }));
}

/** Display names when a directory port is wired; otherwise a short, non-identifying id fragment. */
export async function studentLabels(
  deps: LearningDeps,
  ids: readonly UserId[],
): Promise<Record<string, string>> {
  const names =
    deps.directory === undefined
      ? new Map<UserId, string>()
      : await deps.directory.displayNames([...new Set(ids)]);
  return Object.fromEntries(ids.map((id) => [id, names.get(id) ?? id.slice(0, 8)]));
}
