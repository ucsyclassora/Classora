import type { EventBus } from '@/shared/contracts';
import { createInMemoryEventBus } from '../events';
import { getLogger } from '../logging';
import { createInMemoryRateLimiter, type RateLimiter } from '../rate-limit';

declare global {
  // eslint-disable-next-line no-var
  var __classoraRuntime: { eventBus?: EventBus; rateLimiter?: RateLimiter } | undefined;
}

const slot = (): NonNullable<typeof globalThis.__classoraRuntime> => (globalThis.__classoraRuntime ??= {});

/**
 * Process-wide event bus (one per server instance; survives Next.js dev reloads).
 * In-memory only: events are not delivered across serverless instances. Cross-instance delivery must go through
 * the database (background jobs / Realtime), never through this bus.
 */
export const getEventBus = (): EventBus => (slot().eventBus ??= createInMemoryEventBus(getLogger()));

/** Process-wide in-memory rate limiter. Per instance: it limits bursts, not a distributed quota. */
export const getRateLimiter = (): RateLimiter => (slot().rateLimiter ??= createInMemoryRateLimiter());
