/** Shapes for catalog endpoints T-1 ... T-4 not present in `@/shared/contracts`. (Client-safe.) */
import { z } from 'zod';
import { NOTIFICATION_TYPES, NotificationId } from '@/shared/contracts';

export const ANNOUNCEMENT_TITLE_MAX = 120;
export const ANNOUNCEMENT_BODY_MAX = 1000;
/** notifications.payload CHECK in the Account-1 schema design: under 2048 bytes. */
export const PAYLOAD_MAX_BYTES = 2048;
export const CHANNELS = ['in_app', 'email', 'push'] as const;

export const MarkNotificationsReadRequest = z.union([
  z.object({ ids: z.array(NotificationId).min(1).max(100) }).strict(),
  z.object({ all: z.literal(true) }).strict(),
]);
export type MarkNotificationsReadRequest = z.infer<typeof MarkNotificationsReadRequest>;

export const Preference = z
  .object({
    category: z.enum(NOTIFICATION_TYPES),
    channel: z.enum(CHANNELS),
    enabled: z.boolean(),
  })
  .strict();
export type Preference = z.infer<typeof Preference>;

export const PutPreferencesRequest = z
  .object({ items: z.array(Preference).min(1).max(NOTIFICATION_TYPES.length) })
  .strict();

export const AnnouncementRequest = z
  .object({
    title: z.string().trim().min(1).max(ANNOUNCEMENT_TITLE_MAX),
    body: z.string().trim().min(1).max(ANNOUNCEMENT_BODY_MAX),
  })
  .strict();
export type AnnouncementRequest = z.infer<typeof AnnouncementRequest>;

export const payloadBytes = (payload: Record<string, unknown>): number =>
  new TextEncoder().encode(JSON.stringify(payload)).length;
