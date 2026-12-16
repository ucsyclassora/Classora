/**
 * The classroom runs on Asia/Yangon (D-025), a fixed UTC+06:30 zone with no daylight saving. Instants are stored in
 * UTC; forms use `datetime-local` values interpreted in the classroom zone regardless of the browser's zone.
 */
const OFFSET_MINUTES = 6 * 60 + 30;

/** 'YYYY-MM-DDTHH:mm' (classroom wall time) -> UTC instant (ISO, ms precision, Z). Returns null when invalid. */
export function classroomLocalToInstant(local: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
  const ms = Date.parse(`${local}:00+06:30`);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/** UTC instant -> 'YYYY-MM-DDTHH:mm' in classroom time (for `<input type="datetime-local">`). */
export function instantToClassroomLocal(instant: string): string {
  const shifted = new Date(Date.parse(instant) + OFFSET_MINUTES * 60_000);
  return shifted.toISOString().slice(0, 16);
}
