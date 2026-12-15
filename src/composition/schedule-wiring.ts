import 'server-only';
import { getNotificationService } from '@/modules/notifications';
import type { ReminderNotifier } from '@/modules/schedule';

/**
 * ReminderNotifier (schedule port) over the notifications service. Lives here because schedule never imports
 * notifications (IR-5). Idempotent: the dedupe key is per reminder, so a retried job never notifies twice.
 * Payload is metadata only (ids and kind come from entityType/entityId; no title, no body).
 */
export const reminderNotifier: ReminderNotifier = {
  async reminderDue(input) {
    await (
      await getNotificationService()
    ).notify({
      recipientId: input.recipientId,
      type: input.entityType === 'event' ? 'event.reminder' : 'assignment.due_soon',
      entityType: input.entityType,
      entityId: input.entityId,
      payload: {},
      dedupeKey: `reminder:${input.reminderId}`,
    });
  },
};
