import { createScheduleHandlers, getScheduleRequestDeps } from '@/modules/schedule';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const h = createScheduleHandlers(getScheduleRequestDeps);

export const GET = (req: Request) => h.listEvents(req);
export const POST = (req: Request) => h.createEvent(req);
