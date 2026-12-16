/** Announcement times are typed in the classroom zone (Asia/Yangon, UTC+06:30, no DST) and sent as UTC. */
const OFFSET_MINUTES = 390;

export function yangonLocalToInstant(local: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null;
  const date = new Date(`${local}:00+06:30`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

export function instantToYangonLocal(instant: string): string {
  const date = new Date(instant);
  return Number.isNaN(date.getTime())
    ? ''
    : new Date(date.getTime() + OFFSET_MINUTES * 60_000).toISOString().slice(0, 16);
}
