import { createScheduleHandlers, getScheduleRequestDeps } from '@/modules/schedule';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const h = createScheduleHandlers(getScheduleRequestDeps);
type Ctx = { params: Promise<{ id: string }> };

export const PUT = async (req: Request, ctx: Ctx) => h.setRsvp(req, await ctx.params);
