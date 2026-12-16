import type {
  AcademicYearId,
  AnnouncementId,
  AssignmentId,
  ConversationId,
  EventId,
  MessageId,
  SubjectId,
  SubmissionVersionId,
  UserId,
} from './ids';
import type { AccountStatus } from './auth';

/** In-process domain events (platform/events) — avoids module import cycles (IR-5). */
export type DomainEvent =
  | { type: 'account.status_changed'; userId: UserId; from: AccountStatus; to: AccountStatus }
  | {
      type: 'assignment.published';
      assignmentId: AssignmentId;
      academicYearId: AcademicYearId;
      subjectId: SubjectId;
      dueAt: string | null;
    }
  | { type: 'grade.released'; submissionVersionId: SubmissionVersionId; studentId: UserId }
  | { type: 'event.created'; eventId: EventId; academicYearId: AcademicYearId }
  | {
      type: 'message.created';
      conversationId: ConversationId;
      messageId: MessageId;
      senderId: UserId;
    }
  | {
      type: 'message.updated';
      conversationId: ConversationId;
      messageId: MessageId;
      /** 'edited' | 'deleted' — a realtime signal only; clients re-fetch by `seq` (P1-04). */
      change: 'edited' | 'deleted';
    }
  | { type: 'year.archived'; academicYearId: AcademicYearId }
  | { type: 'announcement.created'; announcementId: AnnouncementId; academicYearId: AcademicYearId }
  | { type: 'year.activated'; academicYearId: AcademicYearId }
  | { type: 'subject.created'; subjectId: SubjectId; academicYearId: AcademicYearId };

export type DomainEventType = DomainEvent['type'];

/** Handlers MUST be idempotent (same event twice => no duplicate notification, via dedupe_key). */
export interface EventBus {
  publish(event: DomainEvent): Promise<void>;
  subscribe<T extends DomainEventType>(
    type: T,
    handler: (event: Extract<DomainEvent, { type: T }>) => Promise<void>,
  ): void;
}
