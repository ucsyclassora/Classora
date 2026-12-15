import { describe, expect, it } from 'vitest';
import { FolderId } from '@/shared/contracts';
import { ancestorChain, validateFolderPlacement } from './folders';
import {
  DEFAULT_UPLOAD_POLICY,
  checkDeclaredSize,
  checkDeclaredType,
  extensionOf,
  isInlineAllowed,
  normalizeDisplayName,
  safeContentType,
} from './policy';
import { sniffContent } from './sniff';
import { canTransitionSession, canTransitionVersion } from './upload-state';

const bytes = (...n: number[]): Uint8Array => new Uint8Array(n);
const text = (s: string): Uint8Array => new TextEncoder().encode(s);

describe('display names', () => {
  it('NFC-normalizes and keeps Burmese text intact', () => {
    const r = normalizeDisplayName('  မြန်မာစာ သင်ခန်းစာ.pdf ');
    expect(r.ok && r.value).toBe('မြန်မာစာ သင်ခန်းစာ.pdf');
    const decomposed = normalizeDisplayName('e\u0301.pdf');
    expect(decomposed.ok && decomposed.value).toBe('\u00e9.pdf');
  });
  it('allows ZWSP/ZWNJ used in Burmese but rejects control chars, bidi overrides, separators and dot-only names', () => {
    expect(normalizeDisplayName('မြန်\u200Bမာ.pdf').ok).toBe(true);
    for (const bad of [
      'a\u0000b.pdf',
      'a\u202Eb.pdf',
      'a\u2066b.pdf',
      'a/b.pdf',
      'a\\b.pdf',
      '..',
      '   ',
      'x'.repeat(256),
    ]) {
      expect(normalizeDisplayName(bad).ok, JSON.stringify(bad)).toBe(false);
    }
  });
  it('extensionOf', () => {
    expect(extensionOf('a.tar.GZ')).toBe('gz');
    expect(extensionOf('.hidden')).toBe('');
    expect(extensionOf('noext')).toBe('');
  });
});

describe('declared type and size', () => {
  it('requires an allow-listed MIME type consistent with the extension', () => {
    expect(checkDeclaredType('a.pdf', 'application/pdf').ok).toBe(true);
    expect(checkDeclaredType('a.JPG', 'image/jpeg').ok).toBe(true);
    expect(checkDeclaredType('a.exe', 'application/pdf').ok).toBe(false);
    for (const [name, mime] of [
      ['a.html', 'text/html'],
      ['a.svg', 'image/svg+xml'],
      ['a.exe', 'application/x-msdownload'],
      ['a.js', 'text/javascript'],
      ['a.pdf', 'application/octet-stream'],
    ] as const) {
      const r = checkDeclaredType(name, mime);
      expect(!r.ok && r.error.code, `${name} ${mime}`).toBe('UNSUPPORTED_MEDIA_TYPE');
    }
  });
  it('rejects oversized declarations with PAYLOAD_TOO_LARGE', () => {
    expect(checkDeclaredSize(DEFAULT_UPLOAD_POLICY.maxFileBytes, DEFAULT_UPLOAD_POLICY).ok).toBe(
      true,
    );
    const r = checkDeclaredSize(DEFAULT_UPLOAD_POLICY.maxFileBytes + 1, DEFAULT_UPLOAD_POLICY);
    expect(!r.ok && r.error.code).toBe('PAYLOAD_TOO_LARGE');
  });
  it('serves only images inline (PDF only when opted in) and never echoes unknown content types', () => {
    expect(isInlineAllowed('image/png', DEFAULT_UPLOAD_POLICY)).toBe(true);
    expect(isInlineAllowed('application/pdf', DEFAULT_UPLOAD_POLICY)).toBe(false);
    expect(isInlineAllowed('application/pdf', { ...DEFAULT_UPLOAD_POLICY, inlinePdf: true })).toBe(
      true,
    );
    expect(isInlineAllowed('text/html', DEFAULT_UPLOAD_POLICY)).toBe(false);
    expect(safeContentType('text/html')).toBe('application/octet-stream');
    expect(safeContentType('image/png')).toBe('image/png');
  });
});

describe('content sniffing', () => {
  it('recognizes allowed formats by magic bytes', () => {
    expect(sniffContent(text('%PDF-1.7\n'))).toBe('pdf');
    expect(sniffContent(bytes(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a))).toBe('png');
    expect(sniffContent(bytes(0xff, 0xd8, 0xff, 0xe0))).toBe('jpeg');
    expect(sniffContent(text('GIF89a'))).toBe('gif');
    expect(sniffContent(new Uint8Array([...text('RIFF'), 0, 0, 0, 0, ...text('WEBP')]))).toBe(
      'webp',
    );
    expect(sniffContent(bytes(0x50, 0x4b, 0x03, 0x04))).toBe('zip');
    expect(sniffContent(text('မြန်မာစာ plain text'))).toBe('text');
  });
  it('flags executables, scripts and markup regardless of declared type', () => {
    expect(sniffContent(bytes(0x4d, 0x5a, 0x90))).toBe('executable');
    expect(sniffContent(bytes(0x7f, 0x45, 0x4c, 0x46))).toBe('executable');
    expect(sniffContent(text('#!/bin/sh\necho hi'))).toBe('executable');
    expect(sniffContent(text('<!DOCTYPE html><html>'))).toBe('markup');
    expect(sniffContent(text('  <svg xmlns="http://www.w3.org/2000/svg"></svg>'))).toBe('markup');
    expect(sniffContent(text('hello <script>alert(1)</script>'))).toBe('markup');
  });
  it('tolerates a multibyte character cut at the window edge but not other invalid UTF-8', () => {
    const burmese = text('မြန်မာ');
    expect(sniffContent(burmese.subarray(0, burmese.length - 1))).toBe('text');
    expect(sniffContent(burmese.subarray(0, burmese.length - 2))).toBe('text');
    expect(sniffContent(bytes(0x61, 0xc3, 0x28))).toBe('unknown');
    expect(sniffContent(bytes(0xe1, 0x28, 0x80))).toBe('unknown');
  });
  it('treats binary garbage and empty input as unknown', () => {
    expect(sniffContent(bytes(1, 2, 0, 3))).toBe('unknown');
    expect(sniffContent(bytes(0xc3, 0x28))).toBe('unknown');
    expect(sniffContent(new Uint8Array())).toBe('unknown');
  });
});

describe('state machines', () => {
  it('terminal version states never change; verifying is the only way to complete', () => {
    expect(canTransitionVersion('pending', 'complete')).toBe(false);
    expect(canTransitionVersion('verifying', 'complete')).toBe(true);
    for (const s of ['complete', 'failed', 'quarantined'] as const)
      expect(canTransitionVersion(s, 'pending')).toBe(false);
    expect(canTransitionSession('open', 'completed')).toBe(true);
    expect(canTransitionSession('completed', 'open')).toBe(false);
  });
});

describe('folder hierarchy rules', () => {
  const id = (n: number): FolderId =>
    FolderId.parse(`20000000-0000-4000-8000-${n.toString().padStart(12, '0')}`);
  const parents = new Map<FolderId, FolderId | null>([
    [id(1), null],
    [id(2), id(1)],
    [id(3), id(2)],
  ]);
  const parentOf = (x: FolderId): FolderId | null => parents.get(x) ?? null;
  it('walks ancestors and stops on a cycle or depth overflow', () => {
    const chain = ancestorChain(id(3), parentOf, 10);
    expect(chain.ok && chain.value).toEqual([id(3), id(2), id(1)]);
    const cyclic = new Map<FolderId, FolderId | null>([
      [id(1), id(2)],
      [id(2), id(1)],
    ]);
    const c = ancestorChain(id(1), (x) => cyclic.get(x) ?? null, 10);
    expect(!c.ok && c.error.message).toBe('folders.cycle');
    const d = ancestorChain(id(3), parentOf, 2);
    expect(!d.ok && d.error.message).toBe('folders.too_deep');
  });
  it('rejects moving a folder under itself or its descendants and respects subtree height', () => {
    const into = (moving: FolderId, parent: FolderId | null, height = 0, max = 10) =>
      validateFolderPlacement({
        movingId: moving,
        newParentId: parent,
        parentOf,
        subtreeHeight: height,
        maxDepth: max,
      });
    expect(into(id(1), id(3)).ok).toBe(false);
    expect(into(id(1), id(1)).ok).toBe(false);
    expect(into(id(3), id(1)).ok).toBe(true);
    expect(into(id(2), id(3), 0, 10).ok).toBe(false);
    expect(into(id(3), id(2), 8, 5).ok).toBe(false);
  });
});
