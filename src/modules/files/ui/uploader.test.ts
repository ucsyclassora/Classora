import { describe, expect, it } from 'vitest';
import {
  UploadError,
  nextOffsetFromRange,
  resumableUpload,
  type PutArgs,
  type PutResponse,
  type UploadTransport,
} from './uploader';

const blob = (n: number): Blob => new Blob([new Uint8Array(n)]);
const noSleep = (): Promise<void> => Promise.resolve();

/** Fake Drive session: tracks received bytes and answers like the resumable protocol. */
function fakeDrive(
  total: number,
  script: ((a: PutArgs, received: number) => PutResponse | 'throw' | undefined)[] = [],
) {
  let received = 0;
  const log: string[] = [];
  const transport: UploadTransport = {
    put: (a) =>
      Promise.resolve().then(() => {
        const cr = a.headers['Content-Range'] ?? '';
        log.push(cr);
        const scripted = script.shift()?.(a, received);
        if (scripted === 'throw') throw new Error('offline');
        if (scripted !== undefined) return scripted;
        if (a.body === null)
          return received >= total
            ? { status: 200, headers: {} }
            : {
                status: 308,
                headers: received === 0 ? {} : { range: `bytes=0-${String(received - 1)}` },
              };
        const m = /bytes (\d+)-(\d+)\/(\d+)/.exec(cr);
        const start = Number(m?.[1]);
        const end = Number(m?.[2]);
        if (start !== received) return { status: 400, headers: {} };
        received = end + 1;
        a.onProgress?.(a.body.size);
        return received >= total
          ? { status: 200, headers: {} }
          : { status: 308, headers: { range: `bytes=0-${String(received - 1)}` } };
      }),
  };
  return { transport, log, received: () => received };
}
const run = (
  d: ReturnType<typeof fakeDrive>,
  total: number,
  over: Partial<Parameters<typeof resumableUpload>[0]> = {},
) =>
  resumableUpload({
    url: 'https://www.googleapis.com/u',
    file: blob(total),
    transport: d.transport,
    signal: new AbortController().signal,
    chunkBytes: 4,
    sleep: noSleep,
    ...over,
  });

describe('resumableUpload', () => {
  it('uploads in chunks with correct Content-Range and reports monotonic progress', async () => {
    const d = fakeDrive(10);
    const seen: number[] = [];
    await run(d, 10, { onProgress: (u) => seen.push(u) });
    expect(d.log).toEqual(['bytes 0-3/10', 'bytes 4-7/10', 'bytes 8-9/10']);
    expect(seen.at(-1)).toBe(10);
    expect(seen).toEqual([...seen].sort((a, b) => a - b));
  });

  it('resumes from what Drive actually has after a network failure (probe), without re-sending received bytes', async () => {
    const d = fakeDrive(12, [() => undefined, () => 'throw']);
    await run(d, 12);
    expect(d.log).toEqual([
      'bytes 0-3/12',
      'bytes 4-7/12',
      'bytes */12',
      'bytes 4-7/12',
      'bytes 8-11/12',
    ]);
    expect(d.received()).toBe(12);
  });

  it('when the failed chunk actually landed, the probe skips it', async () => {
    // chunk 2 reaches Drive but the response is lost
    const d = fakeDrive(12, [() => undefined, (a, _r) => (void a, 'throw')]);
    const original = d.transport.put.bind(d.transport);
    let lost = 0;
    const transport: UploadTransport = {
      put: async (a) => {
        const r = await original(a);
        if (a.body !== null && a.headers['Content-Range'] === 'bytes 4-7/12' && lost === 0) {
          lost += 1;
          throw new Error('lost');
        }
        return r;
      },
    };
    await resumableUpload({
      url: 'u',
      file: blob(12),
      transport,
      signal: new AbortController().signal,
      chunkBytes: 4,
      sleep: noSleep,
    });
    expect(d.received()).toBe(12);
  });

  it('retries 5xx with backoff and gives up after the budget', async () => {
    const waits: number[] = [];
    const d = fakeDrive(
      8,
      Array.from({ length: 20 }, () => () => ({ status: 503, headers: {} })),
    );
    await expect(
      run(d, 8, {
        maxRetries: 3,
        sleep: (ms) => {
          waits.push(ms);
          return Promise.resolve();
        },
      }),
    ).rejects.toMatchObject({ kind: 'network' });
    expect(waits).toEqual([1000, 2000, 4000]);
  });

  it('a rejected session (4xx) fails immediately and is not retried', async () => {
    const d = fakeDrive(8, [() => ({ status: 403, headers: {} })]);
    await expect(run(d, 8)).rejects.toMatchObject({ kind: 'session_rejected' });
    expect(d.log).toHaveLength(1);
  });

  it('429 and 408 are retryable', async () => {
    const d = fakeDrive(4, [
      () => ({ status: 429, headers: {} }),
      () => ({ status: 408, headers: {} }),
    ]);
    await run(d, 4);
    expect(d.received()).toBe(4);
  });

  it('rejects an early "complete" answer before the last byte and empty files', async () => {
    const d = fakeDrive(8, [() => ({ status: 200, headers: {} })]);
    await expect(run(d, 8)).rejects.toMatchObject({ kind: 'unexpected' });
    await expect(run(fakeDrive(0), 0)).rejects.toBeInstanceOf(UploadError);
  });

  it('abort stops before the next request', async () => {
    const ac = new AbortController();
    const d = fakeDrive(12, [
      () => {
        ac.abort();
        return undefined;
      },
    ]);
    await expect(run(d, 12, { signal: ac.signal })).rejects.toMatchObject({ kind: 'aborted' });
    expect(d.log.length).toBeLessThanOrEqual(2);
  });

  it('parses Range headers', () => {
    expect(nextOffsetFromRange('bytes=0-262143')).toBe(262144);
    expect(nextOffsetFromRange(undefined)).toBe(0);
    expect(nextOffsetFromRange('garbage')).toBe(0);
  });
});
