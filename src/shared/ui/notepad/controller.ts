import type { ApiError, ClassoraApi } from '../../api-client';
import type { MessageKey } from '../../i18n';
import type { NotepadBuffer } from './buffer';

export type SaveState = 'saved' | 'unsaved' | 'saving' | 'offline' | 'error' | 'conflict';

export interface NotepadSnapshot {
  ready: boolean;
  loadError: MessageKey | null;
  content: string;
  state: SaveState;
  errorKey: MessageKey | null;
  /** The server's copy while a conflict is open. `content` stays "mine". */
  theirs: { content: string; version: number } | null;
}

export const AUTOSAVE_DELAY_MS = 1000;
const MIN_DELAY_MS = 800;
const MAX_BACKOFF_MS = 60_000;

/**
 * Autosave state machine, free of React and the DOM so it can be tested directly.
 * Rules: one save in flight; optimistic lock; a conflict is never resolved without the user.
 */
export function createNotepadController(deps: {
  api: Pick<ClassoraApi, 'notepad' | 'saveNotepad'>;
  buffer: NotepadBuffer;
  delayMs?: number;
}) {
  const { api, buffer } = deps;
  const delay = Math.max(deps.delayMs ?? AUTOSAVE_DELAY_MS, MIN_DELAY_MS);

  let snapshot: NotepadSnapshot = {
    ready: false,
    loadError: null,
    content: '',
    state: 'saved',
    errorKey: null,
    theirs: null,
  };
  let version = 0;
  let serverContent: string | null = null;
  let lastSent: string | null = null;
  let inFlight = false;
  let loading = false;
  let disposed = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const listeners = new Set<() => void>();

  const set = (patch: Partial<NotepadSnapshot>): void => {
    if (disposed) return;
    snapshot = { ...snapshot, ...patch };
    for (const listener of listeners) listener();
  };
  const cancelTimer = (): void => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const schedule = (ms: number): void => {
    cancelTimer();
    if (!disposed) timer = setTimeout(() => void flush(), ms);
  };
  const remember = (): void => buffer.write({ content: snapshot.content, baseVersion: version });

  const openConflict = (theirs: { content: string; version: number }): void => {
    cancelTimer();
    remember(); // keeps the old base version, so a reload shows the conflict again
    set({ state: 'conflict', theirs, errorKey: null });
  };

  const settle = (): void => {
    if (snapshot.content === serverContent) {
      buffer.clear();
      set({ state: 'saved', errorKey: null });
    } else {
      remember();
      set({ state: 'unsaved', errorKey: null });
      schedule(delay);
    }
  };

  const retryLater = (error: ApiError): void => {
    failures += 1;
    const backoff = Math.min(5000 * 2 ** (failures - 1), MAX_BACKOFF_MS);
    const offline = error.code === 'NETWORK' || error.status >= 500;
    set({ state: offline ? 'offline' : 'error', errorKey: error.messageKey });
    if (offline) schedule(backoff);
    else if (error.code === 'RATE_LIMITED')
      schedule(Math.max((error.retryAfterSeconds ?? 0) * 1000, backoff));
    // Anything else (too large, invalid, signed out) waits for the user; the text stays buffered.
  };

  async function flush(): Promise<void> {
    cancelTimer();
    if (disposed || inFlight || !snapshot.ready || snapshot.state === 'conflict') return;
    if (snapshot.content === serverContent) return settle();
    inFlight = true;
    const sent = snapshot.content;
    lastSent = sent;
    set({ state: 'saving', errorKey: null });
    const result = await api.saveNotepad({ content: sent, expectedVersion: version });
    if (disposed) return;
    if (result.ok) {
      inFlight = false;
      failures = 0;
      version = result.data.version;
      serverContent = sent;
      settle();
      return;
    }
    if (result.error.code === 'NOTEPAD_VERSION_CONFLICT') {
      const current = await api.notepad();
      inFlight = false;
      if (disposed) return;
      if (!current.ok) return retryLater(current.error);
      const theirs = current.data;
      // Our own earlier save whose answer was lost, or both sides typed the same: not a real conflict.
      if (theirs.content === snapshot.content || theirs.content === lastSent) {
        version = theirs.version;
        serverContent = theirs.content;
        settle();
        return;
      }
      openConflict({ content: theirs.content, version: theirs.version });
      return;
    }
    inFlight = false;
    retryLater(result.error);
  }

  return {
    getSnapshot: (): NotepadSnapshot => snapshot,
    subscribe(listener: () => void): () => void {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },

    async load(): Promise<void> {
      if (loading || snapshot.ready || disposed) return;
      loading = true;
      set({ loadError: null });
      const result = await api.notepad();
      loading = false;
      if (disposed) return;
      const buffered = buffer.read();
      if (!result.ok) {
        if (buffered === null) return set({ loadError: result.error.messageKey });
        // Offline with unsaved text: keep editing on the version it was based on.
        version = buffered.baseVersion;
        set({
          ready: true,
          content: buffered.content,
          state: 'offline',
          errorKey: result.error.messageKey,
        });
        schedule(5000);
        return;
      }
      const server = result.data;
      version = server.version;
      serverContent = server.content;
      if (buffered === null || buffered.content === server.content) {
        buffer.clear();
        set({ ready: true, content: server.content, state: 'saved' });
      } else if (buffered.baseVersion === server.version) {
        set({ ready: true, content: buffered.content, state: 'unsaved' });
        schedule(delay);
      } else {
        version = buffered.baseVersion;
        set({ ready: true, content: buffered.content });
        openConflict({ content: server.content, version: server.version });
      }
    },

    edit(content: string): void {
      if (!snapshot.ready || disposed) return;
      set({ content });
      if (snapshot.state === 'conflict') return remember();
      if (content === serverContent && !inFlight) {
        cancelTimer();
        settle();
        return;
      }
      remember();
      if (!inFlight) {
        set({ state: 'unsaved', errorKey: null });
        schedule(delay);
      }
    },

    keepMine(): Promise<void> {
      const theirs = snapshot.theirs;
      if (theirs === null) return Promise.resolve();
      version = theirs.version;
      serverContent = theirs.content;
      set({ theirs: null, state: 'unsaved' });
      remember();
      return flush();
    },

    takeTheirs(): void {
      const theirs = snapshot.theirs;
      if (theirs === null) return;
      version = theirs.version;
      serverContent = theirs.content;
      buffer.clear();
      set({ theirs: null, content: theirs.content, state: 'saved', errorKey: null });
    },

    /** Call when the browser reports it is back online. */
    reconnect(): void {
      if (snapshot.state === 'offline') void flush();
    },

    dispose(): void {
      cancelTimer();
      disposed = true;
      listeners.clear();
    },
  };
}

export type NotepadController = ReturnType<typeof createNotepadController>;
