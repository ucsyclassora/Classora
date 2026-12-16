import { z } from 'zod';
import { Locale, UserId } from '@/shared/contracts';

/**
 * Module-local request schemas. The shared contracts define the classroom ENTITIES only; request bodies for
 * these endpoints are proposed for promotion in docs/proposals/member-2/CONTRACT_PROPOSAL.md.
 */

/** True for a real calendar date written YYYY-MM-DD (rejects 2026-02-30 and friends). */
export function isValidDateOnly(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
export const CalendarDate = z.string().refine(isValidDateOnly, { message: 'invalid_date' });

export function isValidTimeZone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en', { timeZone: value });
    return true;
  } catch {
    return false;
  }
}

const nonEmpty = (max: number) => z.string().trim().min(1).max(max);
const nullableText = (max: number) => z.string().trim().max(max).nullable();

export const UpdateClassroomRequest = z
  .object({
    name: nonEmpty(120).optional(),
    description: nullableText(2000).optional(),
    defaultTimezone: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .refine(isValidTimeZone, { message: 'invalid_timezone' })
      .optional(),
    defaultLocale: Locale.optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'empty_patch' });
export type UpdateClassroomRequest = z.infer<typeof UpdateClassroomRequest>;

export const CreateYearRequest = z
  .object({ label: nonEmpty(60), startsOn: CalendarDate, endsOn: CalendarDate })
  .strict()
  .refine((v) => v.endsOn > v.startsOn, { message: 'ends_before_start', path: ['endsOn'] });
export type CreateYearRequest = z.infer<typeof CreateYearRequest>;

export const UpdateYearRequest = z
  .object({
    label: nonEmpty(60).optional(),
    startsOn: CalendarDate.optional(),
    endsOn: CalendarDate.optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'empty_patch' });
export type UpdateYearRequest = z.infer<typeof UpdateYearRequest>;

export const CreateSubjectRequest = z
  .object({
    name: nonEmpty(120),
    code: nullableText(30).optional(),
    description: nullableText(2000).optional(),
    isActive: z.boolean().default(true),
  })
  .strict();
export type CreateSubjectRequest = z.infer<typeof CreateSubjectRequest>;

export const UpdateSubjectRequest = z
  .object({
    name: nonEmpty(120).optional(),
    code: nullableText(30).optional(),
    description: nullableText(2000).optional(),
    isActive: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'empty_patch' });
export type UpdateSubjectRequest = z.infer<typeof UpdateSubjectRequest>;

export const AddMembershipRequest = z.object({ userId: UserId }).strict();
export type AddMembershipRequest = z.infer<typeof AddMembershipRequest>;

export const EndMembershipRequest = z
  .object({ reason: z.string().trim().max(500).optional() })
  .strict();
export type EndMembershipRequest = z.infer<typeof EndMembershipRequest>;

/** The DESIRED set of enrolled members (C-7 `PUT`): the service diffs it against the current enrollments. */
export const SetEnrollmentsRequest = z
  .object({
    userIds: z
      .array(UserId)
      .max(500)
      .refine((ids) => new Set(ids).size === ids.length, { message: 'duplicate_user' }),
  })
  .strict();
export type SetEnrollmentsRequest = z.infer<typeof SetEnrollmentsRequest>;
