import { describe, expect, it } from 'vitest';
import { EMPTY_DRAFT, buildAnnouncement } from './announcementForm';
import { instantToYangonLocal, yangonLocalToInstant } from './time';

describe('announcement form', () => {
  it('reads and writes times in Yangon (UTC+06:30)', () => {
    expect(yangonLocalToInstant('2026-12-13T09:00')).toBe('2026-12-13T02:30:00.000Z');
    expect(instantToYangonLocal('2026-12-13T02:30:00.000Z')).toBe('2026-12-13T09:00');
    expect(yangonLocalToInstant('nonsense')).toBeNull();
  });
  it('splits tags on Latin and Burmese commas', () => {
    const r = buildAnnouncement({
      ...EMPTY_DRAFT,
      title: 't',
      body: 'b',
      tags: 'exam, lab၊ trip ',
    });
    expect(r.ok && r.value.tags).toEqual(['exam', 'lab', 'trip']);
  });
  it('requires a subject for a subject audience and an expiry after publishing', () => {
    const r = buildAnnouncement({
      ...EMPTY_DRAFT,
      title: 't',
      body: 'b',
      audience: 'subject',
      publishAt: '2027-01-02T10:00',
      expiresAt: '2027-01-01T10:00',
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.subject).toBe('announce.invalid.subject');
    expect(r.errors.expires).toBe('announce.invalid.expires');
  });
});
