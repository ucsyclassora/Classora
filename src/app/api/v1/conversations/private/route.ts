import { createChatHandlers, getChatRequestDeps } from '@/modules/communication';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const h = createChatHandlers(getChatRequestDeps);
export const POST = h.openPrivateConversation;
