import 'server-only';
import { getEventBus } from '@/platform/events/server';
import { getConversationAudience, messageAttachmentResolver } from '@/modules/communication';
import { registerFileReferenceResolver } from '@/modules/files-server';
import { getLearningFileResolvers, getLearningNotificationSource } from '@/modules/learning';
import { noteAttachmentResolver } from '@/modules/notes';
import { getCalendarNotificationSource, registerScheduleBusHandlers } from '@/modules/schedule';
import {
  getNotificationService,
  registerNotificationHandlers,
  type NotificationSources,
} from '@/modules/notifications';

/**
 * Cross-module event wiring (composition root — the only place that may know both sides).
 * Runs ONCE per server process (see `src/instrumentation.ts`); the bus is in-process (`getEventBus()`).
 *
 * Everything the handlers need is resolved LAZILY inside the handler, because the Supabase clients are request-scoped
 * (cookies) — building them here, at boot, would pin a client to no request at all.
 *
 * Sources that belong to a module which is not mounted yet fail CLOSED (nobody is notified):
 *   calendar  → the schedule module's audience (wired below)
 *   learning  → learning's `getLearningNotificationSource()` (wired)
 */
declare global {
  var __classoraEventWiringDone: boolean | undefined;
}

export const failClosedSources = {
  calendar: { notificationAudience: () => Promise.resolve([]) },
  learning: { assignmentAudience: () => Promise.resolve([]) },
} satisfies Pick<NotificationSources, 'calendar' | 'learning'>;

export function buildNotificationSources(
  overrides: Partial<Pick<NotificationSources, 'calendar' | 'learning'>> = {},
): NotificationSources {
  return {
    conversations: {
      describe: async (id) => (await getConversationAudience()).describe(id),
    },
    calendar: overrides.calendar ?? getCalendarNotificationSource(),
    learning: overrides.learning ?? getLearningNotificationSource(),
  };
}

export function registerEventWiring(): void {
  if (globalThis.__classoraEventWiringDone === true) return;
  globalThis.__classoraEventWiringDone = true;
  registerNotificationHandlers(
    getEventBus(),
    { notify: async (input) => (await getNotificationService()).notify(input) },
    buildNotificationSources(),
  );
  registerScheduleBusHandlers();
  // Consumers tell `files` how a file becomes readable through them (IR-9).
  registerFileReferenceResolver(messageAttachmentResolver);
  for (const resolver of getLearningFileResolvers()) registerFileReferenceResolver(resolver);
  registerFileReferenceResolver(noteAttachmentResolver);
}
