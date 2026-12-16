/**
 * Unsaved notepad text, kept in sessionStorage so a reload or a lost connection does not lose it.
 * Keyed by user id, removed on logout. Content is private: it is never logged or sent anywhere but PUT /me/notepad.
 */
export interface BufferedNote {
  content: string;
  /** Server version the text was typed on top of (optimistic lock). */
  baseVersion: number;
}

export interface NotepadBuffer {
  read(): BufferedNote | null;
  write(note: BufferedNote): void;
  clear(): void;
}

const PREFIX = 'classora-notepad:';

/** Storage can be missing, full or blocked; the notepad keeps working without it. */
const storage = (): Storage | null => {
  try {
    return typeof window === 'undefined' ? null : window.sessionStorage;
  } catch {
    return null;
  }
};

export function sessionBuffer(userId: string, store: Storage | null = storage()): NotepadBuffer {
  const key = PREFIX + userId;
  return {
    read() {
      try {
        const raw: unknown = JSON.parse(store?.getItem(key) ?? 'null');
        if (typeof raw !== 'object' || raw === null) return null;
        const { content, baseVersion } = raw as Partial<BufferedNote>;
        return typeof content === 'string' && typeof baseVersion === 'number'
          ? { content, baseVersion }
          : null;
      } catch {
        return null;
      }
    },
    write(note) {
      try {
        store?.setItem(key, JSON.stringify(note));
      } catch {
        /* quota or blocked: the in-memory copy still saves */
      }
    },
    clear() {
      try {
        store?.removeItem(key);
      } catch {
        /* nothing to do */
      }
    },
  };
}

/** Removes every buffered note, or every one except `keepUserId`'s. Called on logout and on account switch. */
export function clearNotepadBuffers(keepUserId?: string, store: Storage | null = storage()): void {
  if (store === null) return;
  try {
    const doomed: string[] = [];
    for (let i = 0; i < store.length; i += 1) {
      const key = store.key(i);
      if (key !== null && key.startsWith(PREFIX) && key !== PREFIX + (keepUserId ?? ''))
        doomed.push(key);
    }
    for (const key of doomed) store.removeItem(key);
  } catch {
    /* blocked storage holds nothing to clear */
  }
}
