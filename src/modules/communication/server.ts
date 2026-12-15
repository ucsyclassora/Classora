import 'server-only';
import { randomUUID } from 'node:crypto';
import type { FileReferenceResolver } from '@/shared/contracts';
import { getAuthorizationService } from '@/platform/authz/server';
import { getAuditService } from '@/platform/audit/server';
import { getEventBus } from '@/platform/events/server';
import { createInMemoryRateLimiter, type RateLimiter } from '@/platform/rate-limit';
import { createServerSupabaseClient } from '@/platform/supabase/server';
import { getClassroomPort } from '@/modules/classroom';
import { getFilesPort } from '@/modules/files-server';
import { createChatServerOps } from './adapters/ops-chat';
import { createSupabaseChatRepository } from './adapters/supabase-chat-repository';
import { createSupabaseConversationDirectory } from './adapters/supabase-conversation-directory';
import type { ChatRequestDeps } from './http';
import { createConversationAudience, createMessageAttachmentResolver } from './integration';
import { createChatService, type ChatService } from './service';

declare global {
  var __classoraChatRateLimiter: RateLimiter | undefined;
}
/** Process singleton: a per-request limiter would reset on every call (in-memory, per instance — documented platform limit). */
const rateLimiter = (): RateLimiter =>
  (globalThis.__classoraChatRateLimiter ??= createInMemoryRateLimiter());

/** Per-request composition root: reads use the caller's user-scoped client (RLS applies); writes go through ops.* (ops-chat.ts). */
export async function getChatService(): Promise<ChatService> {
  const supabase = await createServerSupabaseClient();
  const server = createChatServerOps();
  return createChatService({
    repo: createSupabaseChatRepository(supabase, server),
    classroom: await getClassroomPort(),
    directory: createSupabaseConversationDirectory(supabase, server),
    authz: await getAuthorizationService(),
    files: await getFilesPort(),
    audit: getAuditService(),
    events: getEventBus(),
    rateLimiter: rateLimiter(),
    now: () => new Date(),
    newId: () => randomUUID(),
  });
}

/** Resolver for `createChatHandlers`. */
export const getChatRequestDeps: ChatRequestDeps = async () => ({
  authz: await getAuthorizationService(),
  chat: await getChatService(),
});

/** Ids and conversation type only (never content) — the notifications module's `sources.conversations`. */
export async function getConversationAudience() {
  return createConversationAudience(
    createSupabaseChatRepository(await createServerSupabaseClient(), createChatServerOps()),
  );
}

/**
 * Lets `files` authorise a download through a chat message (referenceType `message_attachment`). The resolver is built
 * lazily per call so it uses the downloading request's user-scoped clients; the composition root registers this wrapper once.
 */
export const messageAttachmentResolver: FileReferenceResolver = {
  referenceType: 'message_attachment',
  canReadViaReference: async (user, file) => {
    const supabase = await createServerSupabaseClient();
    const server = createChatServerOps();
    return createMessageAttachmentResolver({
      repo: createSupabaseChatRepository(supabase, server),
      classroom: await getClassroomPort(),
      directory: createSupabaseConversationDirectory(supabase, server),
    }).canReadViaReference(user, file);
  },
};
