import { z } from 'zod';
import { Instant } from './primitives';

export const NOTEPAD_MAX_CHARS = 20_000;

/** GET /api/v1/me/notepad  -> NotepadView.  Never readable by anyone but the owner (not even Owner/Admin). */
export const NotepadView = z.object({
  content: z.string().max(NOTEPAD_MAX_CHARS),
  /** monotonically increasing; 0 = never saved */
  version: z.number().int().nonnegative(),
  updatedAt: Instant.nullable(),
});
export type NotepadView = z.infer<typeof NotepadView>;

/** PUT /api/v1/me/notepad  (autosave, debounced >= 800 ms; 409 NOTEPAD_VERSION_CONFLICT when stale) */
export const SaveNotepadRequest = z
  .object({
    content: z.string().max(NOTEPAD_MAX_CHARS),
    expectedVersion: z.number().int().nonnegative(),
  })
  .strict();
export type SaveNotepadRequest = z.infer<typeof SaveNotepadRequest>;
