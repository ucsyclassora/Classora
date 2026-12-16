import { describe, expect, it } from 'vitest';
import { decodeCursor, encodeCursor, paginateDescending } from './pagination';
import { assertScoreWithin, parseScoreValue, toHundredths } from './score';
import { hasForbiddenControlCharacters, normalizeText } from './text';
import { validateResourceUrl } from './url';
import { computeWindow } from './window';

describe('validateResourceUrl', () => {
  it('accepts a normal https URL and returns the host', () => {
    const r = validateResourceUrl('https://Example.org/path?q=1');
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.host).toBe('example.org');
  });

  it.each([
    ['http://example.org', 'url_scheme'],
    ['javascript:alert(1)', 'url_scheme'],
    ['data:text/html,hi', 'url_scheme'],
    ['file:///etc/passwd', 'url_scheme'],
    ['https://user:pw@example.org', 'url_credentials'],
    ['https://127.0.0.1/x', 'url_host'],
    ['https://0x7f.1/x', 'url_host'],
    ['https://[::1]/x', 'url_host'],
    ['https://localhost/x', 'url_host'],
    ['https://printer.local/x', 'url_host'],
    ['https://intranet/x', 'url_host'],
    ['https://example.org/a b', 'url_invalid'],
    ['not a url', 'url_invalid'],
  ])('rejects %s', (input, issue) => {
    const r = validateResourceUrl(input);
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.error.code).toBe('VALIDATION_FAILED');
      expect(r.error.details?.[0]?.issue).toBe(issue);
    }
  });

  it('rejects URLs longer than 2048 characters', () => {
    const r = validateResourceUrl(`https://example.org/${'a'.repeat(2100)}`);
    expect(r.ok).toBe(false);
  });
});

describe('score arithmetic', () => {
  it('compares exact hundredths, immune to float drift', () => {
    expect(toHundredths(0.1 + 0.2)).toBe(30);
    expect(assertScoreWithin(0.1 + 0.2, 0.3).ok).toBe(true);
    expect(assertScoreWithin(10, 10).ok).toBe(true);
    expect(assertScoreWithin(10.01, 10).ok).toBe(false);
    expect(assertScoreWithin(0, 10).ok).toBe(true);
  });
  it('rejects negatives, NaN, Infinity and more than two decimals', () => {
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY, 1.234]) {
      expect(parseScoreValue(bad, 'score').ok).toBe(false);
    }
  });
});

describe('computeWindow', () => {
  const due = '2026-12-20T00:00:00.000Z';
  const at = (iso: string) => new Date(iso);
  it('draft and closed never accept', () => {
    expect(
      computeWindow({ status: 'draft', dueAt: due, latePolicy: 'allow_flagged' }, at(due)),
    ).toEqual({ state: 'not_accepting', reason: 'draft' });
    expect(
      computeWindow({ status: 'closed', dueAt: null, latePolicy: 'allow_flagged' }, at(due)),
    ).toEqual({ state: 'not_accepting', reason: 'closed' });
  });
  it('is open up to and including the due instant, late afterwards when allowed', () => {
    const a = { status: 'published', dueAt: due, latePolicy: 'allow_flagged' } as const;
    expect(computeWindow(a, at('2026-12-19T23:59:59.999Z')).state).toBe('open');
    expect(computeWindow(a, at(due)).state).toBe('open');
    expect(computeWindow(a, at('2026-12-20T00:00:00.001Z')).state).toBe('open_late');
  });
  it('blocks after the due date when late submissions are not allowed', () => {
    const a = { status: 'published', dueAt: due, latePolicy: 'block' } as const;
    expect(computeWindow(a, at('2026-12-21T00:00:00.000Z'))).toEqual({
      state: 'not_accepting',
      reason: 'past_due',
    });
  });
  it('has no deadline when dueAt is null', () => {
    expect(
      computeWindow(
        { status: 'published', dueAt: null, latePolicy: 'block' },
        at('2099-01-01T00:00:00.000Z'),
      ).state,
    ).toBe('open');
  });
});

describe('text hygiene', () => {
  it('NFC-normalizes and flags control characters but allows newlines and tabs', () => {
    expect(normalizeText('e\u0301')).toBe('\u00e9');
    expect(hasForbiddenControlCharacters('a\u0000b')).toBe(true);
    expect(hasForbiddenControlCharacters('a\u0007b')).toBe(true);
    expect(hasForbiddenControlCharacters('line1\nline2\tx\r\n')).toBe(false);
    expect(hasForbiddenControlCharacters('မြန်မာစာ test')).toBe(false);
  });
});

describe('keyset pagination', () => {
  const items = Array.from({ length: 7 }, (_, i) => ({
    k: `2026-12-0${i + 1}T00:00:00.000Z`,
    i: `id-${i}`,
  }));
  it('pages in stable descending order with an opaque cursor and no overlap', () => {
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let guard = 0; guard < 10; guard += 1) {
      const res = paginateDescending(items, (x) => x, {
        limit: 3,
        ...(cursor === undefined ? {} : { cursor }),
      });
      expect(res.ok).toBe(true);
      if (!res.ok) return;
      seen.push(...res.value.items.map((x) => x.i));
      if (res.value.nextCursor === null) break;
      cursor = res.value.nextCursor;
    }
    expect(seen).toEqual(['id-6', 'id-5', 'id-4', 'id-3', 'id-2', 'id-1', 'id-0']);
  });
  it('round-trips cursors and rejects garbage with VALIDATION_FAILED', () => {
    const c = encodeCursor({ k: 'a', i: 'b' });
    const d = decodeCursor(c);
    expect(d.ok && d.value).toEqual({ k: 'a', i: 'b' });
    const bad = decodeCursor('%%%');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.error.code).toBe('VALIDATION_FAILED');
  });
});
