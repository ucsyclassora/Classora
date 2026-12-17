import { z } from 'zod';
import { AcademicYearId, AssignmentId, EventId, NotificationId, SubjectId } from './ids';
import { Instant } from './primitives';

export const CalendarEvent = z.object({
  id: EventId,
  academicYearId: AcademicYearId,
  subjectId: SubjectId.nullable(),
  title: z.string(),
  description: z.string().nullable(),
  startsAt: Instant,
  endsAt: Instant,
  allDay: z.boolean(),
  visibility: z.enum(['class', 'subject', 'invited']),
  cancelledAt: Instant.nullable(),
});
export type CalendarEvent = z.infer<typeof CalendarEvent>;

export const CreateReminder = z
  .object({
    eventId: EventId.optional(),
    assignmentId: AssignmentId.optional(),
    remindAt: Instant,
  })
  .strict()
  .refine(
    (v) => (v.eventId !== undefined) !== (v.assignmentId !== undefined),
    'exactly one target',
  );
export type CreateReminder = z.infer<typeof CreateReminder>;

export const NOTIFICATION_TYPES = [
  'account.requested',
  'account.approved',
  'account.rejected',
  'account.suspended',
  'assignment.published',
  'assignment.due_soon',
  'grade.released',
  'event.created',
  'event.reminder',
  'message.new',
  'announcement',
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

/**
 * Privacy rule: `message.new` payload carries `{conversationId, conversationType}` only —
 * no sender text, no body; display text is generated client-side from the type (D-024).
 */
export const Notification = z.object({
  id: NotificationId,
  type: z.enum(NOTIFICATION_TYPES),
  entityType: z.string().nullable(),
  entityId: z.string().uuid().nullable(),
  payload: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])),
  createdAt: Instant,
  readAt: Instant.nullable(),
});
export type Notification = z.infer<typeof Notification>;
