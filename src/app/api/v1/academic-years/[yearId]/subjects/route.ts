import { createClassroomHandlers, getClassroomRuntime } from '@/modules/classroom';

export const dynamic = 'force-dynamic';

const h = createClassroomHandlers(getClassroomRuntime);

export const GET = h.years.subjects.list;
export const POST = h.years.subjects.create;
