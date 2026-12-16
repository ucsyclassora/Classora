'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { AcademicYearId, NoteId, UserId } from '@/shared/contracts';
import {
  NoteCreate,
  NoteSharesPut,
  NoteUpdate,
  resolveNotesForPage,
  type NoteActionResult,
  type NoteFormValues,
} from '@/modules/notes';

const fail = (code: string, message: string): NoteActionResult => ({
  ok: false,
  error: { code, message },
});
const invalid = (): NoteActionResult => fail('VALIDATION_FAILED', 'validation.failed');

type Failure = {
  code: string;
  message: string;
  details?: readonly { path: string; issue: string }[];
};
const asFailure = (e: Failure): NoteActionResult => ({
  ok: false,
  error: {
    code: e.code,
    message: e.message,
    ...(e.details === undefined ? {} : { details: e.details }),
  },
});

/** Notes Server Actions: parse, delegate, never decide authorization. The owner always comes from the session. */
export async function createNoteAction(
  yearId: string,
  values: NoteFormValues,
): Promise<NoteActionResult> {
  const year = AcademicYearId.safeParse(yearId);
  const input = NoteCreate.safeParse({
    academicYearId: year.success ? year.data : '',
    title: values.title,
    body: values.body,
    visibility: values.visibility,
  });
  if (!input.success) return invalid();
  const rt = await resolveNotesForPage();
  if (!rt.ok) return asFailure(rt.error);
  const created = await rt.value.service.create(rt.value.ctx, input.data);
  if (!created.ok) return asFailure(created.error);
  revalidatePath('/notes');
  redirect(`/notes/${created.value.note.id}`);
}

export async function updateNoteAction(
  noteId: string,
  values: NoteFormValues,
): Promise<NoteActionResult> {
  const id = NoteId.safeParse(noteId);
  const patch = NoteUpdate.safeParse({
    title: values.title,
    body: values.body,
    visibility: values.visibility,
  });
  if (!id.success || !patch.success) return invalid();
  const rt = await resolveNotesForPage();
  if (!rt.ok) return asFailure(rt.error);
  const r = await rt.value.service.update(rt.value.ctx, id.data, patch.data);
  if (!r.ok) return asFailure(r.error);
  revalidatePath(`/notes/${id.data}`);
  revalidatePath('/notes');
  return { ok: true };
}

export async function setNoteSharesAction(
  noteId: string,
  userIds: readonly string[],
): Promise<NoteActionResult> {
  const id = NoteId.safeParse(noteId);
  const body = NoteSharesPut.safeParse({
    userIds: userIds.filter((u) => UserId.safeParse(u).success),
  });
  if (!id.success || !body.success) return invalid();
  const rt = await resolveNotesForPage();
  if (!rt.ok) return asFailure(rt.error);
  const r = await rt.value.service.setShares(rt.value.ctx, id.data, body.data);
  if (!r.ok) return asFailure(r.error);
  revalidatePath(`/notes/${id.data}`);
  return { ok: true };
}

export async function deleteNoteAction(noteId: string): Promise<NoteActionResult> {
  const id = NoteId.safeParse(noteId);
  if (!id.success) return invalid();
  const rt = await resolveNotesForPage();
  if (!rt.ok) return asFailure(rt.error);
  const r = await rt.value.service.remove(rt.value.ctx, id.data);
  if (!r.ok) return asFailure(r.error);
  revalidatePath('/notes');
  redirect('/notes');
}
