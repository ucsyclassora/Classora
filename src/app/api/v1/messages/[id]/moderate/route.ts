import { createChatHandlers, getChatRequestDeps } from '@/modules/communication';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const h = createChatHandlers(getChatRequestDeps);
type Ctx = { params: Promise<{ id: string }> };

export const DELETE = async (req: Request, ctx: Ctx) => h.moderateMessage(req, await ctx.params);
