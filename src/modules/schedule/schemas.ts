/**
 * Request/response shapes for catalog endpoints S-1 ... S-4 that `@/shared/contracts` does not define.
 * Module-local on purpose; see docs/proposals/member-5/API_PROPOSAL.md. (Client-safe.)
 */
import { z } from 'zod';
import {
  AssignmentId,
  CalendarEvent,
  EventId,
  Instant,
  SubjectId,
  UserId,
} from '@/shared/contracts';

export const MAX_RANGE_DAYS = 62;
export const TITLE_MAX = 200;
export const DESCRIPTION_MAX = 4000;
export const PARTICIPANTS_MAX = 200;

const fields = {
  subjectId: SubjectId.nullable(),
  title: z.string().trim().min(1).max(TITLE_MAX),
  description: z.string().max(DESCRIPTION_MAX).nullable(),
  startsAt: Instant,
  endsAt: Instant,
  allDay: z.boolean(),
  visibility: CalendarEvent.shape.visibility,
  /** Only with visibility 'invited' (maps to event_participants). */
  participantIds: z.array(UserId).min(1).max(PARTICIPANTS_MAX),
};

export const CreateEventRequest = z
  .object({
    ...fields,
    subjectId: fields.subjectId.default(null),
    description: fields.description.default(null),
    allDay: fields.allDay.default(false),
    participantIds: fields.participantIds.optional(),
  })
  .strict();
export type CreateEventRequest = z.infer<typeof CreateEventRequest>;

export const UpdateEventRequest = z
  .object(fields)
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, 'empty update');
export type UpdateEventRequest = z.infer<typeof UpdateEventRequest>;

export const EventRangeQuery = z.object({ from: Instant, to: Instant }).strict();

export const RSVP_VALUES = ['yes', 'no', 'maybe'] as const;
export const RsvpRequest = z.object({ rsvp: z.enum(RSVP_VALUES) }).strict();
export type RsvpValue = (typeof RSVP_VALUES)[number];

export const REMINDER_STATES = ['scheduled', 'sent', 'cancelled'] as const;
export const Reminder = z.object({
  id: z.string().uuid(),
  eventId: EventId.nullable(),
  assignmentId: AssignmentId.nullable(),
  remindAt: Instant,
  state: z.enum(REMINDER_STATES),
});
export type Reminder = z.infer<typeof Reminder>;
