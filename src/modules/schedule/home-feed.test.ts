import { describe, expect, it } from 'vitest';
import type { CalendarEvent } from '@/shared/contracts';
import { HOME_EN, HOME_MY, makeHomeText } from './home-catalog';
import { buildHomeTags, summarize, tagKey } from './home-feed';

const ev = (id: string, startsAt: string, over: Partial<CalendarEvent> = {}): CalendarEvent =>
  ({
    id,
    academicYearId: 'y',
    subjectId: null,
    title: `Event ${id}`,
    description: null,
    startsAt,
    endsAt: new Date(new Date(startsAt).getTime() + 3600_000).toISOString(),
    allDay: false,
    visibility: 'class',
    cancelledAt: null,
    ...over,
  }) as unknown as CalendarEvent;

const now = new Date('2026-09-10T00:00:00.000Z');

describe('buildHomeTags', () => {
  it('lists upcoming events soonest first, then announcements newest first, from data (not hard-coded)', () => {
    const tags = buildHomeTags({
      now,
      events: [ev('b', '2026-09-12T08:00:00.000Z'), ev('a', '2026-09-11T08:00:00.000Z')],
      announcements: [
        { id: 'n1', title: 'Old', body: 'x', createdAt: '2026-09-01T00:00:00.000Z' },
        { id: 'n2', title: 'New', body: 'y', createdAt: '2026-09-09T00:00:00.000Z' },
      ],
    });
    expect(tags.map(tagKey)).toEqual(['schedule:a', 'schedule:b', 'announcement:n2', 'announcement:n1']);
  });

  it('drops cancelled, finished and beyond-horizon events', () => {
    const tags = buildHomeTags({
      now,
      announcements: [],
      events: [
        ev('cancel', '2026-09-11T08:00:00.000Z', { cancelledAt: '2026-09-09T00:00:00.000Z' }),
        ev('past', '2026-09-01T08:00:00.000Z'),
        ev('far', '2026-12-01T08:00:00.000Z'),
        ev('inprogress', '2026-09-09T23:30:00.000Z'),
      ],
    });
    expect(tags.map((t) => t.id)).toEqual(['inprogress']);
  });

  it('respects per-kind limits and is deterministic for equal times', () => {
    const events = ['c', 'a', 'b'].map((id) => ev(id, '2026-09-11T08:00:00.000Z'));
    const tags = buildHomeTags({ now, events, announcements: [], scheduleLimit: 2 });
    expect(tags.map((t) => t.id)).toEqual(['a', 'b']);
  });

  it('a schedule id and an announcement id never share a React key', () => {
    const tags = buildHomeTags({
      now,
      events: [ev('same', '2026-09-11T08:00:00.000Z')],
      announcements: [{ id: 'same', title: 't', body: 'b', createdAt: '2026-09-09T00:00:00.000Z' }],
    });
    expect(new Set(tags.map(tagKey)).size).toBe(2);
  });

  it('carries full details for expansion and a short summary for the collapsed tag', () => {
    const long = 'word '.repeat(100);
    const [t] = buildHomeTags({
      now,
      events: [],
      announcements: [{ id: 'n', title: 'T', body: long, createdAt: '2026-09-09T00:00:00.000Z' }],
    });
    expect(t?.details).toBe(long);
    expect(Array.from(t?.summary ?? '').length).toBeLessThanOrEqual(121);
  });
});

describe('summarize', () => {
  it('never cuts inside a Burmese character sequence and collapses whitespace', () => {
    const my = 'မြန်မာစာ '.repeat(40);
    const s = summarize(my, 20);
    expect(Array.from(s).length).toBeLessThanOrEqual(21);
    expect(s.endsWith('…')).toBe(true);
    expect(summarize('a \n  b')).toBe('a b');
  });
});

describe('home catalog', () => {
  it('English and Burmese define exactly the same keys', () => {
    expect(Object.keys(HOME_MY).sort()).toEqual(Object.keys(HOME_EN).sort());
  });
  it('interpolates variables', () => {
    expect(makeHomeText('en')('home.posted', { when: 'today' })).toBe('Posted today');
  });
});
