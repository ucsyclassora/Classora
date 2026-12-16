/** Event read rule: RLS_POLICY_DESIGN "events by visibility" plus D-028. No role bypass. */
import type { ClassroomPort, UserId } from '@/shared/contracts';
import type { EventRecord, ScheduleDirectory, ScheduleRepository } from './ports';

export async function canSeeEvent(
  deps: { repo: ScheduleRepository; classroom: ClassroomPort; directory: ScheduleDirectory },
  user: UserId,
  event: EventRecord,
): Promise<boolean> {
  const { repo, classroom, directory } = deps;
  const year = await classroom.getYear(event.academicYearId);
  if (year === null || year.status === 'planned') return false;
  const createdByThen = (endedAt: string | null) =>
    endedAt === null || Date.parse(event.createdAt) <= Date.parse(endedAt);

  if (year.status === 'active') {
    if (!(await classroom.isCurrentMember(user, event.academicYearId))) return false;
  } else {
    if (!(await classroom.wasMember(user, event.academicYearId))) return false;
    const window = await directory.getMembershipWindow(user, event.academicYearId);
    if (window === null || !createdByThen(window.endedAt)) return false;
  }

  if (event.visibility === 'class') return true;
  if (event.visibility === 'invited') {
    return (await repo.listParticipants(event.id)).some((p) => p.userId === user);
  }
  if (event.subjectId === null) return false;
  if (year.status === 'active') return classroom.isEnrolled(user, event.subjectId);
  const enrollment = await directory.getEnrollmentWindow(user, event.subjectId);
  return enrollment !== null && createdByThen(enrollment.endedAt);
}
