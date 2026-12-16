import type { ArchiveRetention } from '../types';

export interface RetentionPolicy {
  /** D-033 is Owner-pending: "2 calendar months UTC" is the recommended reading; 60 days is the alternative. */
  readonly months: number;
  /** D-010 proposal: how long a deletion approval stays executable. */
  readonly approvalValidDays: number;
  /** Minimum fresh-login age for approve/execute (REAUTH_MAX_AGE_SECONDS is the platform default). */
  readonly reauthMaxAgeSeconds: number;
}

export const DEFAULT_RETENTION_POLICY: RetentionPolicy = {
  months: 2,
  approvalValidDays: 7,
  reauthMaxAgeSeconds: 600,
};

/**
 * Add calendar months in UTC with end-of-month clamping (Dec 31 + 2 months = Feb 28/29), preserving the
 * time of day. Mirrors the SQL `timestamp AT TIME ZONE 'UTC' + interval 'N months'` behaviour.
 */
export function addCalendarMonthsUtc(from: Date, months: number): Date {
  const y = from.getUTCFullYear();
  const m = from.getUTCMonth() + months;
  const targetYear = y + Math.floor(m / 12);
  const targetMonth = ((m % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth + 1, 0)).getUTCDate();
  const day = Math.min(from.getUTCDate(), lastDay);
  return new Date(
    Date.UTC(
      targetYear,
      targetMonth,
      day,
      from.getUTCHours(),
      from.getUTCMinutes(),
      from.getUTCSeconds(),
      from.getUTCMilliseconds(),
    ),
  );
}

/** The clock starts when BOTH the verification and the restore test have passed (the later of the two). */
export function computeRetentionWindow(args: {
  verifiedAt: Date;
  testedAt: Date;
  months: number;
}): { startedAt: Date; expiresAt: Date } {
  const startedAt = new Date(Math.max(args.verifiedAt.getTime(), args.testedAt.getTime()));
  return { startedAt, expiresAt: addCalendarMonthsUtc(startedAt, args.months) };
}

/**
 * Eligibility is decided from the CLOCK, never from a stored label: a stale `running` label cannot hide an
 * expired window and a premature `expired` label cannot make a young archive deletable. Holds block it.
 */
export function isRetentionElapsed(
  retention: Pick<ArchiveRetention, 'expiresAt' | 'state'>,
  now: Date,
): boolean {
  if (retention.state === 'held' || retention.state === 'closed') return false;
  return now.getTime() >= new Date(retention.expiresAt).getTime();
}
