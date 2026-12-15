/**
 * Pure model of the Home Page tags (schedule + admin announcements). No React, no I/O, so it is unit-testable.
 *
 * AUTHORIZATION: this module does NOT decide who may see what. It only shapes data that the server already
 * authorized (events via GET /api/v1/events; announcements via an endpoint that does not exist yet - see
 * docs/integration/MISSING_IMPLEMENTATIONS.md). Never feed it unauthorized data and filter afterwards.
 */
import type { CalendarEvent } from '@/shared/contracts';

export interface HomeAnnouncement {
  readonly id: string;
  readonly title: string;
  readonly body: string;
  readonly createdAt: string;
}

export interface ScheduleTag {
  readonly kind: 'schedule';
  readonly id: string;
  readonly title: string;
  readonly startsAt: string;
  readonly endsAt: string;
  readonly allDay: boolean;
  readonly visibility: CalendarEvent['visibility'];
  /** Short summary shown on the collapsed tag (null when the event has no description). */
  readonly summary: string | null;
  /** Full description shown when expanded. */
  readonly details: string | null;
}

export interface AnnouncementTag {
  readonly kind: 'announcement';
  readonly id: string;
  readonly title: string;
  readonly createdAt: string;
  readonly summary: string;
  readonly details: string;
}

export type HomeTag = ScheduleTag | AnnouncementTag;

const SUMMARY_MAX = 120;

/** Code-point safe truncation (Burmese text is multi-code-unit; never cut inside a character). */
export function summarize(text: string, max: number = SUMMARY_MAX): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  const chars = Array.from(flat);
  return chars.length <= max ? flat : `${chars.slice(0, max).join('').trimEnd()}…`;
}

export interface BuildHomeTagsInput {
  readonly events: readonly CalendarEvent[];
  readonly announcements: readonly HomeAnnouncement[];
  readonly now: Date;
  /** Upcoming window in days (default 30). */
  readonly horizonDays?: number;
  readonly scheduleLimit?: number;
  readonly announcementLimit?: number;
}

/**
 * Upcoming (or in-progress) non-cancelled events, soonest first, then announcements, newest first.
 * Order inside each kind is deterministic (ties broken by id).
 */
export function buildHomeTags(input: BuildHomeTagsInput): HomeTag[] {
  const nowMs = input.now.getTime();
  const horizonMs = nowMs + (input.horizonDays ?? 30) * 86_400_000;
  const schedule: ScheduleTag[] = input.events
    .filter(
      (e) =>
        e.cancelledAt === null &&
        new Date(e.endsAt).getTime() >= nowMs &&
        new Date(e.startsAt).getTime() <= horizonMs,
    )
    .sort(
      (a, b) =>
        new Date(a.startsAt).getTime() - new Date(b.startsAt).getTime() || a.id.localeCompare(b.id),
    )
    .slice(0, input.scheduleLimit ?? 5)
    .map((e) => ({
      kind: 'schedule' as const,
      id: e.id,
      title: e.title,
      startsAt: e.startsAt,
      endsAt: e.endsAt,
      allDay: e.allDay,
      visibility: e.visibility,
      summary: e.description === null ? null : summarize(e.description),
      details: e.description,
    }));
  const announcements: AnnouncementTag[] = [...input.announcements]
    .sort(
      (a, b) =>
        new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || a.id.localeCompare(b.id),
    )
    .slice(0, input.announcementLimit ?? 5)
    .map((a) => ({
      kind: 'announcement' as const,
      id: a.id,
      title: a.title,
      createdAt: a.createdAt,
      summary: summarize(a.body),
      details: a.body,
    }));
  return [...schedule, ...announcements];
}

/** Tag keys are unique across kinds (a schedule id and an announcement id could in theory collide). */
export const tagKey = (t: HomeTag): string => `${t.kind}:${t.id}`;
