import { createClassroomHandlers, getClassroomRuntime } from '@/modules/classroom';

export const dynamic = 'force-dynamic';

const h = createClassroomHandlers(getClassroomRuntime);

export const GET = h.classroom.GET;
export const PATCH = h.classroom.PATCH;
