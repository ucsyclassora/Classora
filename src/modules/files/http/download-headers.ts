import type { ByteRange } from '@/modules/drive';

/** RFC 6266 / 5987 `Content-Disposition` with an ASCII fallback and a UTF-8 `filename*` (Burmese-safe). */
export function contentDisposition(fileName: string, inline: boolean): string {
  const ascii =
    fileName
      .replace(/[^A-Za-z0-9._-]/g, '_')
      .replace(/^\.+/, '_')
      .slice(0, 100) || 'download';
  const encoded = encodeURIComponent(fileName).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${inline ? 'inline' : 'attachment'}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}

export type RangeParse =
  | { readonly kind: 'none' }
  | { readonly kind: 'range'; readonly range: ByteRange }
  | { readonly kind: 'unsatisfiable' };

/**
 * Parse a single `bytes=` range against a known size. Malformed or multi-range headers are ignored (the RFC
 * lets a server answer 200 with the full body); a well-formed range outside the file is unsatisfiable.
 */
export function parseRange(header: string | null, size: number): RangeParse {
  if (header === null) return { kind: 'none' };
  const m = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (m === null) return { kind: 'none' };
  const [, a = '', b = ''] = m;
  if (a === '' && b === '') return { kind: 'none' };
  if (a === '') {
    const n = Number(b);
    if (n === 0) return { kind: 'unsatisfiable' };
    return { kind: 'range', range: { start: Math.max(size - n, 0), end: size - 1 } };
  }
  const start = Number(a);
  const end = b === '' ? size - 1 : Math.min(Number(b), size - 1);
  if (start >= size || start > end) return { kind: 'unsatisfiable' };
  return { kind: 'range', range: { start, end } };
}

/** Hardened response headers for private file bytes (D-003 recommendation; Owner decision still open). */
export function downloadHeaders(args: {
  requestId: string;
  contentType: string;
  fileName: string;
  inline: boolean;
  etag: string;
  contentLength: number | null;
  contentRange: string | null;
}): Headers {
  const h = new Headers();
  h.set('Content-Type', args.contentType);
  h.set('Content-Disposition', contentDisposition(args.fileName, args.inline));
  h.set('X-Content-Type-Options', 'nosniff');
  h.set('Cache-Control', 'private, no-store');
  h.set('Content-Security-Policy', "default-src 'none'; sandbox");
  h.set('Referrer-Policy', 'no-referrer');
  h.set('Cross-Origin-Resource-Policy', 'same-origin');
  h.set('Accept-Ranges', 'bytes');
  h.set('ETag', args.etag);
  h.set('X-Request-Id', args.requestId);
  if (args.contentLength !== null) h.set('Content-Length', String(args.contentLength));
  if (args.contentRange !== null) h.set('Content-Range', args.contentRange);
  return h;
}
