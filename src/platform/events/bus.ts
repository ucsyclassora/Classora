import type { DomainEvent, DomainEventType, EventBus } from '@/shared/contracts';
import { errorSummary, type Logger } from '../logging';

type AnyHandler = (event: DomainEvent) => Promise<void>;

/**
 * In-process event bus (IR-5). `publish` awaits every subscriber but never throws into the publisher:
 * a failing subscriber is logged and the primary write stays successful. Handlers MUST be idempotent.
 */
export function createInMemoryEventBus(logger?: Logger): EventBus {
  const handlers = new Map<DomainEventType, AnyHandler[]>();
  return {
    subscribe(type, handler) {
      const list = handlers.get(type) ?? [];
      list.push(handler as unknown as AnyHandler);
      handlers.set(type, list);
    },
    async publish(event) {
      const list = handlers.get(event.type) ?? [];
      for (const handler of list) {
        try {
          await handler(event);
        } catch (error) {
          logger?.error('event handler failed', {
            eventType: event.type,
            error: errorSummary(error),
          });
        }
      }
    },
  };
}
