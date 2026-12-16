/**
 * Public surface of the classroom module (IR-1: the app imports ONLY this file).
 * Other modules obtain facts through `ClassroomPort` (shared contract) — never through repositories or tables.
 * Client components must not import this file (it reaches server-only code); they use `@/shared/contracts`.
 */
export { createClassroomService, createClassroomPort } from './service';
export type { ClassroomService, ClassroomServiceDeps } from './service';
export { createClassroomController } from './controller';
export type { ClassroomController } from './controller';
export type { ActionResult, FormAction } from './action-result';
export type { ClassroomRuntime } from './runtime-types';
export type { ClassroomRepository } from './ports';
export type { EnrollmentChange, MembershipView, SubjectView } from './domain/types';
export {
  AddMembershipRequest,
  CreateSubjectRequest,
  CreateYearRequest,
  EndMembershipRequest,
  SetEnrollmentsRequest,
  UpdateClassroomRequest,
  UpdateSubjectRequest,
  UpdateYearRequest,
} from './domain/schemas';
export { getClassroomRuntime, getClassroomPort } from './server';
export {
  AcademicYearDetailPage,
  ClassroomPage,
  SubjectDetailPage,
  parseClassroomTab,
} from './ui/pages';
export type { ClassroomTab } from './ui/pages';
export { createClassroomHandlers } from './http';
