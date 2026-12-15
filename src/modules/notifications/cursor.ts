/** Opaque keyset cursor over (createdAt, id). */
import { z } from 'zod';

const Cursor = z.object({ t: z.string().datetime(), i: z.string().uuid() });

export const encodeCursor = (key: { createdAt: string; id: string }): string =>
  btoa(JSON.stringify({ t: key.createdAt, i: key.id }));

export function decodeCursor(raw: string): { createdAt: string; id: string } | null {
  try {
    const parsed = Cursor.safeParse(JSON.parse(atob(raw)));
    return parsed.success ? { createdAt: parsed.data.t, id: parsed.data.i } : null;
  } catch {
    return null;
  }
}
