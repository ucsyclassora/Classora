/**
 * Framework-neutral handlers for catalog endpoints M-1 ... M-7. Route files under src/app/api/v1
 * are outside Member 5's folders; docs/proposals/member-5/API_WIRING.md lists them for Member 1.
 */
import {
  ConversationId,
  FindOrCreatePrivateConversation,
  MessageId,
  SendMessageRequest,
  err,
  ok,
  type AppError,
  type AuthContext,
  type AuthorizationService,
  type Result,
} from '@/shared/contracts';
import { notFound } from '@/platform/authz';
import { parseJsonBody, parseQuery, withApi, type ApiOk } from '@/platform/http';
import { EditMessageRequest, MarkReadRequest, MessagesQuery } from './schemas';
import type { ChatService } from './service';

/** Resolved once per request (the authorization service is request-scoped). */
export type ChatRequestDeps = () => Promise<{
  authz: Pick<AuthorizationService, 'getContext'>;
  chat: ChatService;
}>;

export function createChatHandlers(resolve: ChatRequestDeps) {
  const handle = <T>(
    request: Request,
    run: (chat: ChatService, ctx: AuthContext) => Promise<Result<ApiOk<T>, AppError>>,
  ): Promise<Response> =>
    withApi<T>(async () => {
      const { authz, chat } = await resolve();
      const ctx = await authz.getContext(request);
      return ctx.ok ? run(chat, ctx.value) : ctx;
    })(request);

  return {
    listConversations: (request: Request) =>
      handle(request, async (chat, ctx) => {
        const result = await chat.listConversations(ctx);
        return result.ok ? ok({ data: { items: result.value } }) : result;
      }),

    openPrivateConversation: (request: Request) =>
      handle(request, async (chat, ctx) => {
        const body = await parseJsonBody(request, FindOrCreatePrivateConversation);
        if (!body.ok) return body;
        const result = await chat.openPrivateConversation(ctx, body.value);
        if (!result.ok) return result;
        const { conversation, created } = result.value;
        return ok({ data: conversation, status: created ? 201 : 200 });
      }),

    listMessages: (request: Request, params: { id: string }) =>
      handle(request, async (chat, ctx) => {
        const id = ConversationId.safeParse(params.id);
        if (!id.success) return err(notFound());
        const query = parseQuery(request.url, MessagesQuery);
        if (!query.ok) return query;
        const { before, limit = 30 } = query.value;
        const result = await chat.listMessages(ctx, id.data, { before, limit });
        return result.ok ? ok({ data: result.value }) : result;
      }),

    sendMessage: (request: Request, params: { id: string }) =>
      handle(request, async (chat, ctx) => {
        const id = ConversationId.safeParse(params.id);
        if (!id.success) return err(notFound());
        const body = await parseJsonBody(request, SendMessageRequest);
        if (!body.ok) return body;
        const result = await chat.sendMessage(ctx, id.data, {
          ...body.value,
          attachmentFileIds: body.value.attachmentFileIds ?? [],
        });
        if (!result.ok) return result;
        return ok({ data: result.value.message, status: result.value.created ? 201 : 200 });
      }),

    editMessage: (request: Request, params: { id: string }) =>
      handle(request, async (chat, ctx) => {
        const id = MessageId.safeParse(params.id);
        if (!id.success) return err(notFound());
        const body = await parseJsonBody(request, EditMessageRequest);
        if (!body.ok) return body;
        const result = await chat.editMessage(ctx, id.data, body.value.body);
        return result.ok ? ok({ data: result.value }) : result;
      }),

    deleteMessage: (request: Request, params: { id: string }) =>
      handle(request, async (chat, ctx) => {
        const id = MessageId.safeParse(params.id);
        if (!id.success) return err(notFound());
        const result = await chat.deleteMessage(ctx, id.data);
        return result.ok ? ok({ data: result.value }) : result;
      }),

    moderateMessage: (request: Request, params: { id: string }) =>
      handle(request, async (chat, ctx) => {
        const id = MessageId.safeParse(params.id);
        if (!id.success) return err(notFound());
        const result = await chat.moderateDeleteMessage(ctx, id.data);
        return result.ok ? ok({ data: result.value }) : result;
      }),

    markRead: (request: Request, params: { id: string }) =>
      handle(request, async (chat, ctx) => {
        const id = ConversationId.safeParse(params.id);
        if (!id.success) return err(notFound());
        const body = await parseJsonBody(request, MarkReadRequest);
        if (!body.ok) return body;
        const result = await chat.markRead(ctx, id.data, body.value.lastReadMessageId);
        return result.ok ? ok({ data: result.value }) : result;
      }),
  };
}
