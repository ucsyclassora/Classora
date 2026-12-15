import type { SniffKind } from './policy';

export type SniffResult = SniffKind | 'executable' | 'markup' | 'unknown';

const startsWith = (b: Uint8Array, sig: readonly number[], at = 0): boolean =>
  sig.every((v, i) => b[at + i] === v);
const ascii = (b: Uint8Array, from: number, to: number): string =>
  String.fromCharCode(...b.subarray(from, to));

/**
 * Strict UTF-8 check. The head window may cut a multibyte character in half, so a trailing INCOMPLETE
 * sequence (a lead byte followed only by continuation bytes, fewer than its length) is tolerated; any other
 * invalid byte makes the content non-text.
 */
function isValidUtf8(bytes: Uint8Array): boolean {
  const decode = (b: Uint8Array): boolean => {
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(b);
      return true;
    } catch {
      return false;
    }
  };
  if (decode(bytes)) return true;
  for (let cut = 1; cut <= 3 && cut < bytes.byteLength; cut += 1) {
    const start = bytes.byteLength - cut;
    const lead = bytes[start] ?? 0;
    const need = lead >= 0xf0 ? 4 : lead >= 0xe0 ? 3 : lead >= 0xc0 ? 2 : 0;
    if (need <= cut) continue; // not an incomplete sequence of that length
    const tailIsContinuation = Array.from(bytes.subarray(start + 1)).every(
      (b) => b >= 0x80 && b <= 0xbf,
    );
    if (tailIsContinuation && decode(bytes.subarray(0, start))) return true;
  }
  return false;
}

/**
 * Magic-byte classification of the first bytes of an object. Declared MIME types are never trusted alone.
 * `executable` and `markup` are always rejected (script-capable in a browser or runnable on a host).
 */
export function sniffContent(head: Uint8Array): SniffResult {
  if (head.byteLength === 0) return 'unknown';
  if (
    startsWith(head, [0x4d, 0x5a]) ||
    startsWith(head, [0x7f, 0x45, 0x4c, 0x46]) ||
    startsWith(head, [0x23, 0x21])
  )
    return 'executable';
  if (startsWith(head, [0xcf, 0xfa, 0xed, 0xfe]) || startsWith(head, [0xca, 0xfe, 0xba, 0xbe]))
    return 'executable';
  if (ascii(head, 0, 5) === '%PDF-') return 'pdf';
  if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'png';
  if (startsWith(head, [0xff, 0xd8, 0xff])) return 'jpeg';
  const sig6 = ascii(head, 0, 6);
  if (sig6 === 'GIF87a' || sig6 === 'GIF89a') return 'gif';
  if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WEBP') return 'webp';
  if (startsWith(head, [0x50, 0x4b, 0x03, 0x04]) || startsWith(head, [0x50, 0x4b, 0x05, 0x06]))
    return 'zip';
  if (head.includes(0)) return 'unknown';
  if (!isValidUtf8(head)) return 'unknown';
  const text = new TextDecoder().decode(head).trimStart().slice(0, 2048).toLowerCase();
  if (
    /^(<\?xml|<!doctype|<html|<svg|<script|<head|<body)/.test(text) ||
    /<script[\s>]/.test(text) ||
    /<svg[\s>]/.test(text)
  )
    return 'markup';
  return 'text';
}
