import { createChatHandlers, getChatRequestDeps } from '@/modules/communication';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const h = createChatHandlers(getChatRequestDeps);
type Ctx = { params: Promise<{ id: string }> };

export const GET = async (req: Request, ctx: Ctx) => h.listMessages(req, await ctx.params);
export const POST = async (req: Request, ctx: Ctx) => h.sendMessage(req, await ctx.params);
