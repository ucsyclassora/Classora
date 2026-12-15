/**
 * Module-owned interfaces. No Supabase adapter: notifications and notification_preferences are not
 * in migrations 001-008.
 */
import type {
  AcademicYearId,
  AssignmentId,
  ConversationId,
  EventId,
  Notification,
  NotificationId,
  SubjectId,
  UserId,
} from '@/shared/contracts';
import type { Preference } from './schemas';

export interface NotificationRecord extends Notification {
  recipientId: UserId;
  dedupeKey: string;
}

export interface NotificationRepository {
  /** ATOMIC on (recipientId, dedupeKey). False when it already existed. */
  insertIfAbsent(record: NotificationRecord): Promise<boolean>;
  /** Newest first by (createdAt, id), strictly older than `before`. */
  list(
    recipient: UserId,
    page: { before: { createdAt: string; id: string } | null; limit: number },
  ): Promise<NotificationRecord[]>;
  countUnread(recipient: UserId): Promise<number>;
  /** Only rows owned by `recipient` change. Returns how many changed. */
  markRead(recipient: UserId, ids: readonly NotificationId[], at: string): Promise<number>;
  markAllRead(recipient: UserId, at: string): Promise<number>;
  getPreferences(recipient: UserId): Promise<Preference[]>;
  upsertPreferences(recipient: UserId, items: readonly Preference[]): Promise<void>;
}

export interface NotificationDirectory {
  isApproved(user: UserId): Promise<boolean>;
  listYearMemberIds(year: AcademicYearId): Promise<UserId[]>;
}

/** Event-handler inputs, wired at the composition root. Ids and types only, never content. */
export interface NotificationSources {
  conversations: {
    describe(id: ConversationId): Promise<{
      type: 'class' | 'subject' | 'private';
      participantIds: UserId[];
    } | null>;
  };
  calendar: { notificationAudience(event: EventId): Promise<UserId[]> };
  learning: {
    assignmentAudience(assignment: AssignmentId, subject: SubjectId): Promise<UserId[]>;
  };
}
