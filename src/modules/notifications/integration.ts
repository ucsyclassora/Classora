/** Event-bus subscribers. The composition root (Member 1) calls this once. */
import type { EventBus, NotificationType, UserId } from '@/shared/contracts';
import type { NotificationSources } from './ports';
import type { NotificationService } from './service';

export function registerNotificationHandlers(
  bus: EventBus,
  notifications: Pick<NotificationService, 'notify'>,
  sources: NotificationSources,
): void {
  const fanOut = async (
    recipients: readonly UserId[],
    type: NotificationType,
    entityType: string,
    entityId: string,
    dedupeKey: string,
    payload: Record<string, string> = {},
  ) => {
    for (const recipientId of recipients) {
      await notifications.notify({
        recipientId,
        type,
        entityType,
        entityId,
        payload,
        dedupeKey,
      });
    }
  };

  /**
   * Private messages only. Class and subject chat show unread counts instead, to avoid one row per
   * member per message. Default chosen by Member 5; see INTEGRATION_NOTES.md.
   */
  bus.subscribe('message.created', async (e) => {
    const conversation = await sources.conversations.describe(e.conversationId);
    if (conversation === null || conversation.type !== 'private') return;
    await fanOut(
      conversation.participantIds.filter((u) => u !== e.senderId),
      'message.new',
      'conversation',
      e.conversationId,
      `message:${e.messageId}`,
      { conversationId: e.conversationId, conversationType: conversation.type },
    );
  });

  bus.subscribe('event.created', async (e) => {
    const audience = await sources.calendar.notificationAudience(e.eventId);
    await fanOut(audience, 'event.created', 'event', e.eventId, `event:${e.eventId}`);
  });

  bus.subscribe('assignment.published', async (e) => {
    const audience = await sources.learning.assignmentAudience(e.assignmentId, e.subjectId);
    await fanOut(
      audience,
      'assignment.published',
      'assignment',
      e.assignmentId,
      `assignment:${e.assignmentId}`,
    );
  });

  /** No score or feedback is ever copied into the notification. */
  bus.subscribe('grade.released', async (e) => {
    await fanOut(
      [e.studentId],
      'grade.released',
      'submission_version',
      e.submissionVersionId,
      `grade:${e.submissionVersionId}`,
    );
  });

  /** Rejected, suspended and disabled accounts receive nothing, so only approval is notified. */
  bus.subscribe('account.status_changed', async (e) => {
    if (e.to !== 'approved') return;
    await fanOut([e.userId], 'account.approved', 'account', e.userId, `account:${e.from}:approved`);
  });
}
