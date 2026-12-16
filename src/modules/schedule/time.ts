/** Pure time-zone helpers (client-safe). Instants are UTC; the classroom zone is Asia/Yangon (D-025). */
import { CLASSROOM_TIMEZONE } from '@/shared/contracts';

export interface ZonedParts {
  /** YYYY-MM-DD in the zone */
  date: string;
  /** HH:mm in the zone */
  time: string;
}

export function toZoned(instant: string | Date, timeZone: string = CLASSROOM_TIMEZONE): ZonedParts {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(typeof instant === 'string' ? new Date(instant) : instant);
  const get = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '';
  return {
    date: `${get('year')}-${get('month')}-${get('day')}`,
    time: `${get('hour')}:${get('minute')}`,
  };
}

const asUtcMs = ({ date, time }: ZonedParts): number => Date.parse(`${date}T${time}:00.000Z`);

/** Wall-clock time in `timeZone` to a UTC instant. Null for malformed or non-existent local times. */
export function toInstant(
  date: string,
  time: string,
  timeZone: string = CLASSROOM_TIMEZONE,
): string | null {
  const wanted = asUtcMs({ date, time });
  if (Number.isNaN(wanted)) return null;
  let guess = wanted;
  for (let i = 0; i < 2; i += 1) guess += wanted - asUtcMs(toZoned(new Date(guess), timeZone));
  const result = new Date(guess);
  const back = toZoned(result, timeZone);
  return back.date === date && back.time === time ? result.toISOString() : null;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00.000Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export const isLocalMidnight = (instant: string, timeZone: string = CLASSROOM_TIMEZONE): boolean =>
  toZoned(instant, timeZone).time === '00:00' && Date.parse(instant) % 60_000 === 0;

export function addMonths(month: string, delta: number): string {
  const d = new Date(`${month}-01T00:00:00.000Z`);
  d.setUTCMonth(d.getUTCMonth() + delta);
  return d.toISOString().slice(0, 7);
}

/** Six Sunday-first weeks covering `month` (YYYY-MM), plus the UTC query range for them. */
export function monthGrid(month: string, timeZone: string = CLASSROOM_TIMEZONE) {
  const first = `${month}-01`;
  const start = addDays(first, -new Date(`${first}T00:00:00.000Z`).getUTCDay());
  const days = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const from = toInstant(start, '00:00', timeZone);
  const to = toInstant(addDays(start, 42), '00:00', timeZone);
  if (from === null || to === null) throw new Error('invalid month');
  return { days, from, to };
}

/** Every classroom-zone date an event touches. All-day events use an exclusive end. */
export function eventDates(
  event: { startsAt: string; endsAt: string; allDay: boolean },
  timeZone: string = CLASSROOM_TIMEZONE,
): string[] {
  const first = toZoned(event.startsAt, timeZone).date;
  const endMs = Date.parse(event.endsAt) - (event.endsAt > event.startsAt ? 1 : 0);
  const last = toZoned(new Date(endMs), timeZone).date;
  const out = [first];
  for (let d = addDays(first, 1); d <= last && out.length < 62; d = addDays(d, 1)) out.push(d);
  return out;
}
