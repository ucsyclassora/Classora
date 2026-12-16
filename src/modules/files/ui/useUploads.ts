'use client';
import { useCallback, useEffect, useReducer, useRef } from 'react';
import type {
  FileRecord,
  FilePurpose,
  InitUploadResponse,
  UploadSharing,
} from '@/shared/contracts';
import {
  ALLOWED_TYPES,
  DEFAULT_UPLOAD_POLICY,
  checkDeclaredType,
  extensionOf,
} from '../domain/policy';
import type { FilesApi } from './api';
import { UploadError, resumableUpload, type UploadTransport } from './uploader';

export type UploadItemState =
  'queued' | 'preparing' | 'uploading' | 'verifying' | 'done' | 'failed' | 'cancelled';

export interface UploadItem {
  readonly id: string;
  readonly name: string;
  readonly size: number;
  readonly state: UploadItemState;
  readonly percent: number;
  /** Localizable key (without the `err.` prefix) or a local `rejected.*` key. */
  readonly errorKey: string | null;
}

type Action =
  | { type: 'add'; item: UploadItem }
  | { type: 'patch'; id: string; patch: Partial<UploadItem> }
  | { type: 'remove'; id: string };

function reducer(state: readonly UploadItem[], a: Action): readonly UploadItem[] {
  switch (a.type) {
    case 'add':
      return [...state, a.item];
    case 'patch':
      return state.map((i) => (i.id === a.id ? { ...i, ...a.patch } : i));
    case 'remove':
      return state.filter((i) => i.id !== a.id);
  }
}

/** Browsers report unreliable MIME types (e.g. '' for .md); derive it from the extension. The server re-sniffs bytes anyway. */
export function mimeFromName(name: string): string | null {
  const ext = extensionOf(name);
  for (const [mime, t] of Object.entries(ALLOWED_TYPES))
    if (t.extensions.includes(ext)) return mime;
  return null;
}

/** Client-side pre-check (UX only; the server enforces everything again). Returns a message key or null. */
export function precheck(
  file: { name: string; size: number },
  maxBytes = DEFAULT_UPLOAD_POLICY.maxFileBytes,
): 'rejected.type' | 'rejected.size' | null {
  const mime = mimeFromName(file.name);
  if (mime === null || !checkDeclaredType(file.name, mime).ok) return 'rejected.type';
  return file.size <= 0 || file.size > maxBytes ? 'rejected.size' : null;
}

/** Where a queued file goes. Captured when the file is picked, so changing the form later cannot re-target it. */
interface Destination {
  readonly purpose: FilePurpose;
  readonly folderId: string | undefined;
  readonly academicYearId: string | undefined;
  readonly sharing: UploadSharing | undefined;
  readonly subjectId: string | undefined;
}

const MAX_PARALLEL = 2;
const COMPLETE_RETRIES = 4;

export function useUploads(opts: {
  api: FilesApi;
  transport: UploadTransport;
  purpose: FilePurpose;
  folderId?: string | undefined;
  academicYearId?: string | undefined;
  /** Private / Public choice (spec §5). The server derives the Drive and the visibility from it. */
  sharing?: UploadSharing | undefined;
  subjectId?: string | undefined;
  onUploaded?: (record: FileRecord) => void;
  maxBytes?: number;
  sleep?: (ms: number) => Promise<void>;
  newId?: () => string;
  chunkBytes?: number;
}) {
  const [items, dispatch] = useReducer(reducer, [] as readonly UploadItem[]);
  const files = useRef(new Map<string, File>());
  const destinations = useRef(new Map<string, Destination>());
  /** Idempotency-Key per queued file, reused until the server has answered with a session. */
  const initKeys = useRef(new Map<string, string>());
  const controllers = useRef(new Map<string, AbortController>());
  const sessions = useRef(new Map<string, InitUploadResponse>());
  const queue = useRef<string[]>([]);
  const running = useRef(0);
  const live = useRef(true);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  useEffect(() => {
    live.current = true;
    const ctrls = controllers.current;
    return () => {
      live.current = false;
      for (const c of ctrls.values()) c.abort();
    };
  }, []);

  const patch = useCallback((id: string, p: Partial<UploadItem>) => {
    if (live.current) dispatch({ type: 'patch', id, patch: p });
  }, []);

  const runOne = useCallback(
    async (id: string): Promise<void> => {
      const o = optsRef.current;
      const file = files.current.get(id);
      const to = destinations.current.get(id);
      if (file === undefined || to === undefined) return;
      const ac = new AbortController();
      controllers.current.set(id, ac);
      const sleep = o.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
      const fail = (key: string): void => patch(id, { state: 'failed', errorKey: key });
      try {
        let session = sessions.current.get(id);
        if (session === undefined || new Date(session.expiresAt).getTime() <= Date.now()) {
          patch(id, { state: 'preparing', percent: 0, errorKey: null });
          const mime = mimeFromName(file.name) ?? file.type;
          const key = initKeys.current.get(id) ?? (o.newId ?? (() => crypto.randomUUID()))();
          initKeys.current.set(id, key);
          const init = await o.api.initUpload(
            {
              displayName: file.name,
              mimeType: mime,
              sizeBytes: file.size,
              purpose: to.purpose,
              ...(to.folderId === undefined ? {} : { folderId: to.folderId as never }),
              ...(to.academicYearId === undefined
                ? {}
                : { academicYearId: to.academicYearId as never }),
              // Private is the safe default when the form has not chosen yet.
              sharing: to.sharing ?? 'only_me',
              ...(to.sharing === 'subject' && to.subjectId !== undefined
                ? { subjectId: to.subjectId as never }
                : {}),
            },
            key,
          );
          if (!init.ok) return fail(init.code === 'NETWORK' ? 'network' : init.message);
          initKeys.current.delete(id);
          session = init.data;
          sessions.current.set(id, session);
        }
        patch(id, { state: 'uploading', errorKey: null });
        await resumableUpload({
          url: session.resumableUploadUrl,
          file,
          transport: o.transport,
          signal: ac.signal,
          ...(o.chunkBytes === undefined ? {} : { chunkBytes: o.chunkBytes }),
          ...(o.sleep === undefined ? {} : { sleep: o.sleep }),
          onProgress: (u, t) => patch(id, { percent: Math.floor((u / t) * 100) }),
        });
        patch(id, { state: 'verifying', percent: 100 });
        for (let attempt = 0; ; attempt += 1) {
          const done = await o.api.completeUpload(session.uploadId);
          if (done.ok) {
            patch(id, { state: 'done', percent: 100, errorKey: null });
            sessions.current.delete(id);
            files.current.delete(id);
            o.onUploaded?.(done.data);
            return;
          }
          // Drive can lag a moment behind the last byte: UPLOAD_NOT_VERIFIED is worth a few short retries.
          if (
            done.code === 'UPLOAD_NOT_VERIFIED' &&
            done.message === 'files.upload_incomplete' &&
            attempt < COMPLETE_RETRIES
          ) {
            await sleep(1500);
            if (ac.signal.aborted) return;
            continue;
          }
          sessions.current.delete(id); // the session is spent (failed/quarantined/expired): a retry starts fresh
          return fail(done.code === 'NETWORK' ? 'network' : done.message);
        }
      } catch (e) {
        if (e instanceof UploadError && e.kind === 'aborted') return;
        if (e instanceof UploadError && e.kind === 'session_rejected') sessions.current.delete(id);
        fail(e instanceof UploadError && e.kind === 'network' ? 'network' : 'generic');
      } finally {
        controllers.current.delete(id);
      }
    },
    [patch],
  );

  const pump = useCallback(() => {
    while (running.current < MAX_PARALLEL && queue.current.length > 0) {
      const id = queue.current.shift();
      if (id === undefined) break;
      running.current += 1;
      void runOne(id).finally(() => {
        running.current -= 1;
        pump();
      });
    }
  }, [runOne]);

  const add = useCallback(
    (list: readonly File[]) => {
      for (const file of list) {
        const id = (optsRef.current.newId ?? (() => crypto.randomUUID()))();
        const rejected = precheck(file, optsRef.current.maxBytes);
        dispatch({
          type: 'add',
          item: {
            id,
            name: file.name,
            size: file.size,
            state: rejected === null ? 'queued' : 'failed',
            percent: 0,
            errorKey: rejected,
          },
        });
        if (rejected === null) {
          const o = optsRef.current;
          files.current.set(id, file);
          destinations.current.set(id, {
            purpose: o.purpose,
            folderId: o.folderId,
            academicYearId: o.academicYearId,
            sharing: o.sharing,
            subjectId: o.subjectId,
          });
          queue.current.push(id);
        }
      }
      pump();
    },
    [pump],
  );

  const cancel = useCallback(
    (id: string) => {
      controllers.current.get(id)?.abort();
      queue.current = queue.current.filter((q) => q !== id);
      const session = sessions.current.get(id);
      patch(id, { state: 'cancelled', errorKey: null });
      if (session !== undefined) void optsRef.current.api.cancelUpload(session.uploadId);
      sessions.current.delete(id);
      files.current.delete(id);
    },
    [patch],
  );

  const retry = useCallback(
    (id: string) => {
      if (!files.current.has(id)) return;
      patch(id, { state: 'queued', errorKey: null, percent: 0 });
      queue.current.push(id);
      pump();
    },
    [patch, pump],
  );

  const dismiss = useCallback((id: string) => {
    files.current.delete(id);
    sessions.current.delete(id);
    dispatch({ type: 'remove', id });
  }, []);

  return { items, add, cancel, retry, dismiss };
}

export type { FilePurpose };
