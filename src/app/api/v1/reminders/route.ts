import { createScheduleHandlers, getScheduleRequestDeps } from '@/modules/schedule';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const h = createScheduleHandlers(getScheduleRequestDeps);

export const GET = (req: Request) => h.listReminders(req);
export const POST = (req: Request) => h.createReminder(req);
