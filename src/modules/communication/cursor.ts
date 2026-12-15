/** Opaque keyset cursor over (createdAt, id). It grants nothing: every read is re-authorized. */
import { z } from 'zod';
import { Instant, MessageId } from '@/shared/contracts';

const Cursor = z.object({ t: Instant, i: MessageId }).strict();

export const encodeCursor = (key: { createdAt: string; id: string }): string =>
  btoa(JSON.stringify({ t: key.createdAt, i: key.id }));

export function decodeCursor(cursor: string): { createdAt: string; id: string } | null {
  try {
    const parsed = Cursor.safeParse(JSON.parse(atob(cursor)));
    return parsed.success ? { createdAt: parsed.data.t, id: parsed.data.i } : null;
  } catch {
    return null;
  }
}
