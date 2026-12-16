import { createClassroomHandlers, getClassroomRuntime } from '@/modules/classroom';

export const dynamic = 'force-dynamic';

const h = createClassroomHandlers(getClassroomRuntime);

export const PUT = h.subjects.enrollments.put;
