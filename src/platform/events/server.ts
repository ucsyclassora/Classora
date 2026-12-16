import 'server-only';
import type { EventBus } from '@/shared/contracts';
import { getLogger } from '../logging';
import { createInMemoryEventBus } from './bus';

declare global {
  var __classoraEventBus: EventBus | undefined;
}

/**
 * The ONE process-wide event bus (IR-5). Every module that publishes or subscribes must obtain it here, otherwise
 * events published by one module never reach another module's handlers. In-process only: it does not span instances.
 */
export const getEventBus = (): EventBus =>
  (globalThis.__classoraEventBus ??= createInMemoryEventBus(getLogger()));
