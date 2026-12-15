/**
 * Browser-side resumable upload to a Google Drive session URI (chunked PUT with Content-Range, resume via a
 * status probe). The transport is injected so the protocol logic is testable without a network. The bytes go
 * browser -> Google directly; the server only issues the session and later verifies the result.
 */

export interface PutArgs {
  readonly url: string;
  readonly body: Blob | null;
  readonly headers: Readonly<Record<string, string>>;
  readonly signal: AbortSignal;
  readonly onProgress?: (loadedInThisRequest: number) => void;
}
export interface PutResponse {
  readonly status: number;
  /** Lower-cased header names. */
  readonly headers: Readonly<Record<string, string>>;
}
export interface UploadTransport {
  put(args: PutArgs): Promise<PutResponse>;
}

export type UploadFailure = 'aborted' | 'session_rejected' | 'network' | 'unexpected';
export class UploadError extends Error {
  constructor(readonly kind: UploadFailure) {
    super(kind);
    this.name = 'UploadError';
  }
}

/** Drive requires chunk sizes in multiples of 256 KiB (except the last chunk). */
export const DEFAULT_CHUNK_BYTES = 8 * 1024 * 1024;

/** `Range: bytes=0-N` => next offset N+1; absent => nothing received yet. */
export function nextOffsetFromRange(range: string | undefined): number {
  const m = /^bytes=0-(\d+)$/.exec(range ?? '');
  return m?.[1] === undefined ? 0 : Number(m[1]) + 1;
}

export async function resumableUpload(args: {
  url: string;
  file: Blob;
  transport: UploadTransport;
  signal: AbortSignal;
  onProgress?: (uploadedBytes: number, totalBytes: number) => void;
  chunkBytes?: number;
  maxRetries?: number;
  sleep?: (ms: number) => Promise<void>;
}): Promise<void> {
  const total = args.file.size;
  if (total <= 0) throw new UploadError('unexpected');
  const chunk = args.chunkBytes ?? DEFAULT_CHUNK_BYTES;
  const maxRetries = args.maxRetries ?? 5;
  const sleep = args.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  let offset = 0;
  let failures = 0;

  const guard = (): void => {
    if (args.signal.aborted) throw new UploadError('aborted');
  };

  /** Ask Drive how much it has; returns the next offset, or `total` when the upload is already complete. */
  async function probe(): Promise<number> {
    const r = await args.transport.put({
      url: args.url,
      body: null,
      headers: { 'Content-Range': `bytes */${String(total)}` },
      signal: args.signal,
    });
    if (r.status === 200 || r.status === 201) return total;
    if (r.status === 308) return nextOffsetFromRange(r.headers.range);
    const fatal = r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429;
    throw new UploadError(fatal ? 'session_rejected' : 'network');
  }

  while (offset < total) {
    guard();
    const end = Math.min(offset + chunk, total) - 1;
    try {
      const base = offset;
      const r = await args.transport.put({
        url: args.url,
        body: args.file.slice(offset, end + 1),
        headers: { 'Content-Range': `bytes ${String(offset)}-${String(end)}/${String(total)}` },
        signal: args.signal,
        onProgress: (loaded) => args.onProgress?.(Math.min(base + loaded, total), total),
      });
      if (r.status === 200 || r.status === 201) {
        if (end + 1 < total) throw new UploadError('unexpected'); // Drive claims completion before the last byte
        args.onProgress?.(total, total);
        return;
      }
      if (r.status === 308) {
        offset = nextOffsetFromRange(r.headers.range);
        failures = 0;
        args.onProgress?.(offset, total);
        continue;
      }
      if (r.status >= 400 && r.status < 500 && r.status !== 408 && r.status !== 429)
        throw new UploadError('session_rejected');
      throw new UploadError('network'); // 5xx / 408 / 429: retryable
    } catch (e) {
      guard();
      if (e instanceof UploadError && e.kind !== 'network') throw e;
      failures += 1;
      if (failures > maxRetries) throw new UploadError('network');
      await sleep(Math.min(1000 * 2 ** (failures - 1), 15_000));
      guard();
      try {
        offset = await probe();
      } catch (p) {
        if (p instanceof UploadError && p.kind === 'session_rejected') throw p;
        // probe itself failed (offline): loop again, the retry budget bounds this
      }
    }
  }
}

/** XMLHttpRequest transport (fetch cannot report upload progress). Browser only. */
export function createXhrTransport(): UploadTransport {
  return {
    put: ({ url, body, headers, signal, onProgress }) =>
      new Promise<PutResponse>((resolve, reject) => {
        const xhr = new XMLHttpRequest();
        xhr.open('PUT', url);
        for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
        xhr.upload.onprogress = (e): void => onProgress?.(e.loaded);
        xhr.onload = (): void => {
          const range = xhr.getResponseHeader('Range');
          resolve({ status: xhr.status, headers: range === null ? {} : { range } });
        };
        xhr.onerror = (): void => reject(new UploadError('network'));
        xhr.onabort = (): void => reject(new UploadError('aborted'));
        signal.addEventListener('abort', () => xhr.abort(), { once: true });
        xhr.send(body);
      }),
  };
}
