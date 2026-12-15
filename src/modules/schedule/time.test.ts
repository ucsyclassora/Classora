import { describe, expect, it } from 'vitest';
import { addMonths, eventDates, isLocalMidnight, monthGrid, toInstant, toZoned } from './time';

describe('classroom time (Asia/Yangon, UTC+06:30)', () => {
  it('stores 09:00 local as 02:30 UTC and back', () => {
    expect(toInstant('2026-12-15', '09:00')).toBe('2026-12-15T02:30:00.000Z');
    expect(toZoned('2026-12-15T02:30:00.000Z')).toEqual({ date: '2026-12-15', time: '09:00' });
  });
  it('treats the older Asia/Rangoon name as the same zone', () => {
    expect(toInstant('2026-12-15', '09:00', 'Asia/Rangoon')).toBe('2026-12-15T02:30:00.000Z');
  });
  it('rejects malformed and non-existent local times', () => {
    expect(toInstant('2026-13-40', '09:00')).toBeNull();
    expect(toInstant('2026-03-08', '02:30', 'America/New_York')).toBeNull();
  });
  it('detects local midnight', () => {
    expect(isLocalMidnight('2026-12-14T17:30:00.000Z')).toBe(true);
    expect(isLocalMidnight('2026-12-15T00:00:00.000Z')).toBe(false);
  });
  it('builds a 42-day grid across a year boundary', () => {
    const grid = monthGrid('2026-12');
    expect(grid.days).toHaveLength(42);
    expect(grid.days[0]).toBe('2026-11-29');
    expect(grid.from).toBe('2026-11-28T17:30:00.000Z');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
  });
  it('lists the local dates an event touches', () => {
    expect(
      eventDates({
        startsAt: '2026-12-14T17:30:00.000Z',
        endsAt: '2026-12-15T17:30:00.000Z',
        allDay: true,
      }),
    ).toEqual(['2026-12-15']);
    expect(
      eventDates({
        startsAt: '2026-12-15T16:00:00.000Z',
        endsAt: '2026-12-15T19:00:00.000Z',
        allDay: false,
      }),
    ).toEqual(['2026-12-15', '2026-12-16']);
  });
});
