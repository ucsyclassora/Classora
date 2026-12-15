import { createScheduleHandlers, getScheduleRequestDeps } from '@/modules/schedule';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const h = createScheduleHandlers(getScheduleRequestDeps);
type Ctx = { params: Promise<{ id: string }> };

export const DELETE = async (req: Request, ctx: Ctx) => h.deleteReminder(req, await ctx.params);
