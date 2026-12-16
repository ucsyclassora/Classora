import { appError, type AppError, type Result } from '@/shared/contracts';
import { errorSummary, getLogger, type Logger } from '../logging';
import { jsonError, jsonOk, noContent } from './envelope';
import { resolveRequestId } from './request-id';

export interface ApiContext {
  readonly request: Request;
  readonly requestId: string;
  readonly logger: Logger;
}

export type ApiOk<T> =
  { data: T; status?: number; meta?: { nextCursor?: string | null } } | { noContent: true };
export type ApiHandler<T> = (ctx: ApiContext) => Promise<Result<ApiOk<T>, AppError>>;

/**
 * Thin route adapter: handlers are service calls returning Result; this maps them to the standard
 * envelope, adds request-id/no-store headers and converts unexpected exceptions to a generic INTERNAL
 * error (no stack, no SQL, no secrets — only the requestId correlates).
 */
export function withApi<T>(
  handler: ApiHandler<T>,
  options: { logger?: Logger } = {},
): (request: Request) => Promise<Response> {
  return async (request: Request): Promise<Response> => {
    const requestId = resolveRequestId(request.headers);
    const logger = (options.logger ?? getLogger()).child({ requestId });
    try {
      const result = await handler({ request, requestId, logger });
      if (!result.ok) return jsonError(result.error, requestId);
      const value = result.value;
      if ('noContent' in value) return noContent(requestId);
      return jsonOk(value.data, {
        requestId,
        ...(value.status === undefined ? {} : { status: value.status }),
        ...(value.meta === undefined ? {} : { meta: value.meta }),
      });
    } catch (error) {
      logger.error('unhandled route error', { error: errorSummary(error) });
      return jsonError(appError('INTERNAL', 'error.internal'), requestId);
    }
  };
}
