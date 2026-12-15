import { createClassroomHandlers, getClassroomRuntime } from '@/modules/classroom';

export const dynamic = 'force-dynamic';

const h = createClassroomHandlers(getClassroomRuntime);

export const GET = h.years.memberships.list;
export const POST = h.years.memberships.add;
