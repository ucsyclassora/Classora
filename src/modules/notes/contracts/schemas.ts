import { z } from 'zod';
import {
  AcademicYearId,
  NOTE_VISIBILITIES,
  PageQuery,
  SubjectId,
  UserId,
} from '@/shared/contracts';

const control = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/u; // eslint-disable-line no-control-regex
const text = (min: number, max: number) =>
  z
    .string()
    .transform((v) => v.normalize('NFC'))
    .pipe(z.string().min(min).max(max))
    .refine((v) => !control.test(v), { message: 'control_characters' });

export const MAX_NOTE_RECIPIENTS = 50;

export const NoteCreate = z
  .object({
    academicYearId: AcademicYearId,
    subjectId: SubjectId.nullable().optional(),
    title: text(1, 200),
    body: text(0, 50_000).default(''),
    visibility: z.enum(NOTE_VISIBILITIES).default('private'),
  })
  .strict();
export type NoteCreate = z.infer<typeof NoteCreate>;

export const NoteUpdate = z
  .object({
    title: text(1, 200).optional(),
    body: text(0, 50_000).optional(),
    visibility: z.enum(NOTE_VISIBILITIES).optional(),
  })
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'empty_patch' });
export type NoteUpdate = z.infer<typeof NoteUpdate>;

/** N-3: replaces the full recipient set. The note owner is implicit and never listed. */
export const NoteSharesPut = z
  .object({ userIds: z.array(UserId).max(MAX_NOTE_RECIPIENTS) })
  .strict();
export type NoteSharesPut = z.infer<typeof NoteSharesPut>;

export const NOTE_SCOPES = ['mine', 'shared', 'class'] as const;
export const NoteListQuery = PageQuery.extend({
  yearId: AcademicYearId,
  scope: z.enum(NOTE_SCOPES).default('mine'),
  subjectId: SubjectId.optional(),
});
export type NoteListQuery = z.infer<typeof NoteListQuery>;
