/** Opaque keyset cursor for (created_at desc, id desc) listings. Clients never construct these. */
export interface KeysetCursor {
  createdAt: string;
  id: string;
}

export function encodeCursor(cursor: KeysetCursor): string {
  return Buffer.from(JSON.stringify({ c: cursor.createdAt, i: cursor.id }), 'utf8').toString(
    'base64url',
  );
}

const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;

export function decodeCursor(raw: string | undefined): KeysetCursor | null | undefined {
  if (raw === undefined) return undefined;
  try {
    const parsed: unknown = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8'));
    if (typeof parsed !== 'object' || parsed === null) return null;
    const { c, i } = parsed as { c?: unknown; i?: unknown };
    // Strict shape: the value is later embedded in a PostgREST filter, so nothing but a timestamp may pass.
    if (
      typeof c !== 'string' ||
      typeof i !== 'string' ||
      !TIMESTAMP.test(c) ||
      Number.isNaN(Date.parse(c))
    )
      return null;
    if (!/^[0-9a-f-]{36}$/i.test(i)) return null;
    return { createdAt: c, id: i };
  } catch {
    return null;
  }
}
